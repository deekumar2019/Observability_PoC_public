import {
  supportFiltersSchema,
  transactionsRequestSchema,
  traceRequestSchema,
  type SupportFilters,
  type SupportFilterOptions,
  type SupportOverview,
  type PeriodKpis,
  type TransactionPage,
  type Trace,
} from './contracts.js';
import { SUPPORT_KQL, TABLE_PLACEHOLDER } from './support_kql.generated.js';
import { avgPerTransaction, errorCode, type Result } from './operations.js';
import * as q from './kql.js';
import type { KustoConfig, Query, Row } from './kusto.js';

/** Mirrors service/app/support_service.py; the KQL text is generated from the Python source. */

export type Pricing = { inputPerMillion: number; outputPerMillion: number };
export const pricing = (env: Record<string, string | undefined> = process.env): Pricing => ({
  inputPerMillion: Number(env['PRICE_INPUT_PER_MILLION'] ?? 2.0),
  outputPerMillion: Number(env['PRICE_OUTPUT_PER_MILLION'] ?? 8.0),
});

const BASELINE_MIN_TRANSACTIONS = 20;
const MAX_TRACE_SPANS = 2000;
const HOUR = 3_600_000;
const DAY = 86_400_000;

const sql = (kql: string, cfg: KustoConfig): string => kql.replaceAll(TABLE_PLACEHOLDER, cfg.table);

const i = (v: unknown): number => (v === null || v === undefined ? 0 : Math.trunc(Number(v)));
const f3 = (v: unknown): number | null => {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isNaN(n) ? null : Math.round(n * 1000) / 1000;
};
const s = (v: unknown): string => (v === null || v === undefined ? '' : String(v));

export function bucketSeconds(fromUtc: string, toUtc: string): number {
  const span = Date.parse(toUtc) - Date.parse(fromUtc);
  if (span <= 6 * HOUR) return 300;
  if (span <= 14 * DAY) return 3600;
  return 86400;
}

export function timespan(seconds: number): string {
  const days = Math.floor(seconds / 86400);
  let rem = seconds % 86400;
  const h = Math.floor(rem / 3600);
  rem %= 3600;
  const m = Math.floor(rem / 60);
  const sec = rem % 60;
  const p = (n: number) => String(n).padStart(2, '0');
  const base = `${p(h)}:${p(m)}:${p(sec)}`;
  return days ? `${days}.${base}` : base;
}

const iso = (ms: number): string => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
export const previousFromUtc = (fromUtc: string, toUtc: string): string => iso(Date.parse(fromUtc) - (Date.parse(toUtc) - Date.parse(fromUtc)));

export function toParams(f: SupportFilters, binSeconds?: number): Record<string, string> {
  return {
    p_from: f.fromUtc,
    p_to: f.toUtc,
    p_prev_from: previousFromUtc(f.fromUtc, f.toUtc),
    p_env: f.environment ?? '',
    p_app: f.application ?? '',
    p_client: f.client ?? '',
    p_use_case: f.useCase ?? '',
    p_agent: f.agent ?? '',
    p_model: f.model ?? '',
    p_failure_type: f.failureType ?? '',
    p_weekdays_only: f.excludeWeekends ? 'true' : 'false',
    p_bin: timespan(binSeconds ?? bucketSeconds(f.fromUtc, f.toUtc)),
  };
}

export const estCost = (input: number, output: number, p: Pricing): number => Math.round(((input * p.inputPerMillion + output * p.outputPerMillion) / 1_000_000) * 100) / 100;

const kpis = (r: Row | undefined): PeriodKpis => ({
  transactions: i(r?.['transactions']),
  agentCalls: i(r?.['agent_calls']),
  inputTokens: i(r?.['input_tokens']),
  outputTokens: i(r?.['output_tokens']),
  totalTokens: i(r?.['total_tokens']),
  failures: i(r?.['failures']),
  avgHandlingSeconds: f3(r?.['avg_handling_s']),
  p95HandlingSeconds: f3(r?.['p95_handling_s']),
});

export async function buildSupportOverview(query: Query, cfg: KustoConfig, input: unknown, p: Pricing, now = new Date()): Promise<Result<SupportOverview>> {
  const parsed = supportFiltersSchema.safeParse(input);
  if (!parsed.success) return { ok: false, code: 'invalid_input' };
  const f = parsed.data;
  const seconds = bucketSeconds(f.fromUtc, f.toUtc);
  const params = toParams(f, seconds);
  const dim = f.viewBy === 'global' ? 'app' : f.viewBy;
  try {
    const [kp, groups, timeStats, series, failureTypes] = await Promise.all([
      query(sql(SUPPORT_KQL.kpis, cfg), params),
      query(sql(SUPPORT_KQL.groups, cfg), params),
      query(sql(SUPPORT_KQL.timeStats, cfg), params),
      query(sql(SUPPORT_KQL.series[dim as keyof typeof SUPPORT_KQL.series], cfg), params),
      query(sql(SUPPORT_KQL.failureTypes, cfg), params),
    ]);
    const byPeriod = new Map(kp.map((r) => [s(r['period']), r]));
    return {
      ok: true,
      data: {
        filters: {
          fromUtc: f.fromUtc,
          toUtc: f.toUtc,
          environment: f.environment ?? null,
          application: f.application ?? null,
          client: f.client ?? null,
          useCase: f.useCase ?? null,
          agent: f.agent ?? null,
          model: f.model ?? null,
          failureType: f.failureType ?? null,
          excludeWeekends: f.excludeWeekends,
          viewBy: f.viewBy,
        },
        asOfUtc: iso(now.getTime()),
        previousFromUtc: previousFromUtc(f.fromUtc, f.toUtc),
        bucketSeconds: seconds,
        current: kpis(byPeriod.get('cur')),
        previous: kpis(byPeriod.get('prev')),
        series: series.map((r) => ({
          name: s(r['name']),
          bucket: s(r['bucket']),
          transactions: i(r['transactions']),
          agentCalls: i(r['agent_calls']),
          inputTokens: i(r['input_tokens']),
          outputTokens: i(r['output_tokens']),
          totalTokens: i(r['total_tokens']),
          failures: i(r['failures']),
          avgTokensPerTransaction: avgPerTransaction(i(r['total_tokens']), i(r['transactions'])),
          p95HandlingSeconds: f3(r['p95_handling_s']),
        })),
        groups: groups.map((r) => ({
          dim: s(r['dim']),
          name: s(r['name']),
          period: s(r['period']),
          transactions: i(r['transactions']),
          agentCalls: i(r['agent_calls']),
          inputTokens: i(r['input_tokens']),
          outputTokens: i(r['output_tokens']),
          totalTokens: i(r['total_tokens']),
          failures: i(r['failures']),
          failuresFirstHalf: i(r['failures_first_half']),
          failuresSecondHalf: i(r['failures_second_half']),
          avgHandlingSeconds: f3(r['avg_handling_s']),
          p95HandlingSeconds: f3(r['p95_handling_s']),
          topReason: s(r['top_reason']),
          estCostUsd: estCost(i(r['input_tokens']), i(r['output_tokens']), p),
        })),
        timeStats: timeStats.map((r) => ({ grain: s(r['grain']), key: s(r['key']), transactions: i(r['transactions']), failures: i(r['failures']), p95HandlingSeconds: f3(r['p95_handling_s']) })),
        failureTypes: failureTypes.map((r) => ({ name: s(r['failure_type']), count: i(r['count']) })),
        cost: { inputUsdPerMillion: p.inputPerMillion, outputUsdPerMillion: p.outputPerMillion },
      },
    };
  } catch (e) {
    return { ok: false, code: errorCode(e) };
  }
}

export async function buildSupportFilterOptions(query: Query, cfg: KustoConfig): Promise<Result<SupportFilterOptions>> {
  try {
    const [rows, rng] = await Promise.all([query(sql(SUPPORT_KQL.filterOptions, cfg)), query(q.dataRange(cfg.table))]);
    const values = (dim: string) => rows.filter((r) => r['dim'] === dim).map((r) => String(r['value']));
    const lo = rng[0]?.['min_time'];
    const hi = rng[0]?.['max_time'];
    return {
      ok: true,
      data: {
        environments: values('environment'),
        applications: values('application'),
        clients: values('client'),
        useCases: values('use_case'),
        agents: values('agent'),
        models: values('model'),
        failureTypes: values('failure_type'),
        dataMinUtc: lo ? `${String(lo)}Z` : null,
        dataMaxUtc: hi ? `${String(hi)}Z` : null,
      },
    };
  } catch (e) {
    return { ok: false, code: errorCode(e) };
  }
}

export async function buildTransactions(query: Query, cfg: KustoConfig, input: unknown): Promise<Result<TransactionPage>> {
  const parsed = transactionsRequestSchema.safeParse(input);
  if (!parsed.success) return { ok: false, code: 'invalid_input' };
  const r = parsed.data;
  const params = {
    ...toParams(r.filters),
    p_search: r.search.trim(),
    p_status: r.status,
    p_drill_dim: r.drillDim,
    p_drill_name: r.drillName,
    p_offset: String((r.page - 1) * r.pageSize),
    p_size: String(r.pageSize),
  };
  try {
    const [rows, counts] = await Promise.all([
      query(sql(SUPPORT_KQL.explorerRows[`${r.sort}:${r.direction}` as keyof typeof SUPPORT_KQL.explorerRows], cfg), params),
      query(sql(SUPPORT_KQL.explorerCount, cfg), params),
    ]);
    const c = counts[0];
    return {
      ok: true,
      data: {
        total: i(c?.['total']),
        failed: i(c?.['failed']),
        page: r.page,
        pageSize: r.pageSize,
        rows: rows.map((x) => ({
          transactionId: s(x['transaction_id']),
          appUniqueId: s(x['app_unique_id']),
          startedAt: s(x['started_at']),
          app: s(x['app']),
          client: s(x['client']),
          useCase: s(x['use_case']),
          agent: s(x['agent']),
          model: s(x['model']),
          agentCalls: i(x['agent_calls']),
          status: s(x['status']),
          failureType: s(x['failure_type']),
          totalTokens: i(x['total_tokens']),
          durationSeconds: Number(x['duration_s'] ?? 0),
          spansError: i(x['spans_error']),
          spansTotal: i(x['spans_total']),
        })),
      },
    };
  } catch (e) {
    return { ok: false, code: errorCode(e) };
  }
}

export function duration(seconds: number): string {
  if (seconds >= 3600) return `${(seconds / 3600).toFixed(2)} hr`;
  if (seconds >= 60) return `${(seconds / 60).toFixed(2)} min`;
  return `${seconds.toFixed(2)} s`;
}
const grouped = (n: number): string => Math.round(n).toLocaleString('en-US');
const signed = (n: number, text: string): string => `${n >= 0 ? '+' : '-'}${text}`;

/** Anomaly checks against a 28-day baseline of the same application (the dataset's own history, not an external SLA). */
export function buildChecks(summary: Trace['summary'], base: Row | undefined, maxRepeat: number): Trace['checks'] {
  const have = base !== undefined && i(base['transactions']) >= BASELINE_MIN_TRANSACTIONS;
  const none = (check: string, details: string) => ({ check, severity: 'No baseline', actual: '-', expected: '-', variance: '-', details });
  const checks: Trace['checks'] = [{ ...none('Path', `${summary.agents} agents · ${summary.agentCalls} calls`) }];
  if (!have || !base) {
    for (const name of ['Latency', 'Tokens', 'Loop / Repeat']) checks.push(none(name, `Fewer than ${BASELINE_MIN_TRANSACTIONS} prior transactions for this application`));
    return checks;
  }
  const p95 = Number(base['p95_s']);
  const diff = summary.durationSeconds - p95;
  checks.push({
    check: 'Latency',
    severity: diff > 0 ? 'Anomaly' : 'Normal',
    actual: duration(summary.durationSeconds),
    expected: `P95 ${duration(p95)} · Avg ${duration(Number(base['avg_s']))} · Max ${duration(Number(base['max_s']))}`,
    variance: signed(diff, duration(Math.abs(diff))),
    details: 'Handling time vs the 28-day P95 of the same application',
  });
  const tp95 = Number(base['p95_tokens']);
  const tdiff = summary.totalTokens - tp95;
  checks.push({
    check: 'Tokens',
    severity: tdiff > 0 ? 'Anomaly' : 'Normal',
    actual: summary.totalTokens.toLocaleString('en-US'),
    expected: `P95 ${grouped(tp95)} · Avg ${grouped(Number(base['avg_tokens']))} · Max ${grouped(Number(base['max_tokens']))}`,
    variance: signed(tdiff, grouped(Math.abs(tdiff))),
    details: 'LLM tokens vs the 28-day P95 of the same application',
  });
  const rep95 = Number(base['p95_repeat']);
  checks.push({
    check: 'Loop / Repeat',
    severity: maxRepeat > rep95 ? 'Anomaly' : 'Normal',
    actual: String(maxRepeat),
    expected: `P95 ${Math.round(rep95)}`,
    variance: signed(maxRepeat - rep95, String(Math.abs(Math.round(maxRepeat - rep95)))),
    details: 'Most calls to a single agent vs the 28-day P95',
  });
  return checks;
}

export async function buildTrace(query: Query, cfg: KustoConfig, input: unknown): Promise<Result<Trace>> {
  const parsed = traceRequestSchema.safeParse(input);
  if (!parsed.success) return { ok: false, code: 'invalid_input' };
  const params = { p_tx: parsed.data.transactionId.toLowerCase() };
  try {
    const [spans, summaryRows, baseRows] = await Promise.all([
      query(sql(SUPPORT_KQL.traceSpans, cfg), params),
      query(sql(SUPPORT_KQL.traceSummary, cfg), params),
      query(sql(SUPPORT_KQL.traceBaseline, cfg), params),
    ]);
    const x = summaryRows[0];
    if (!spans.length || !x || i(x['spans']) === 0) return { ok: false, code: 'not_found' };
    const summary: Trace['summary'] = {
      transactionId: s(x['transaction_id']),
      appUniqueId: s(x['app_unique_id']),
      startedAt: s(x['start_time']),
      day: s(x['day_utc']),
      durationSeconds: Number(x['duration_s'] ?? 0),
      spans: i(x['spans']),
      failedSpans: i(x['failed_spans']),
      failed: Boolean(i(x['failed'])),
      failureType: s(x['failure_type']),
      app: s(x['app']),
      client: s(x['client']),
      useCase: s(x['use_case']),
      environment: s(x['environment']),
      agentCalls: i(x['agent_calls']),
      agents: i(x['agents']),
      models: i(x['models']),
      inputTokens: i(x['input_tokens']),
      outputTokens: i(x['output_tokens']),
      totalTokens: i(x['total_tokens']),
    };
    return {
      ok: true,
      data: {
        summary,
        checks: buildChecks(summary, baseRows[0], i(x['max_repeat'])),
        spans: spans.map((r) => ({
          spanOrder: i(r['span_order']),
          spanId: s(r['span_id']),
          parentSpanId: s(r['parent_span_id']),
          depth: i(r['depth']),
          name: s(r['name']),
          spanKind: s(r['span_kind']),
          clock: s(r['clock']),
          success: Boolean(r['success']),
          errorType: s(r['error_type']),
          errorMessage: s(r['error_message']),
          durationMs: i(r['duration_ms']),
          depType: s(r['dep_type']),
          agent: s(r['agent']),
          model: s(r['model']),
          inputTokens: i(r['input_tokens']),
          outputTokens: i(r['output_tokens']),
          totalTokens: i(r['total_tokens']),
          raw: s(r['raw']),
        })),
        truncated: summary.spans > MAX_TRACE_SPANS,
      },
    };
  } catch (e) {
    return { ok: false, code: errorCode(e) };
  }
}
