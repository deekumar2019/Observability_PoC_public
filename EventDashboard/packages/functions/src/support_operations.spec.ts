import { describe, expect, it } from 'vitest';
import { supportOverviewSchema, traceSchema, transactionPageSchema, supportFilterOptionsSchema } from './contracts.js';
import { kustoConfig, type Query, type Row } from './kusto.js';
import * as q from './kql.js';
import { SUPPORT_KQL, TABLE_PLACEHOLDER } from './support_kql.generated.js';
import { buildChecks, buildSupportFilterOptions, buildSupportOverview, buildTrace, buildTransactions, bucketSeconds, duration, estCost, pricing, timespan, toParams } from './support_operations.js';

const CFG = kustoConfig({});
const T = CFG.table;
const TX = '9d2e41b7-6c35-4f08-a1d9-5b7e3c80f2a4';
const F = { fromUtc: '2026-11-23T00:00:00Z', toUtc: '2026-11-30T00:00:00Z', environment: 'Prod' };
const P = { inputPerMillion: 2, outputPerMillion: 8 };
const sql = (kql: string) => kql.replaceAll(TABLE_PLACEHOLDER, T);

const group = (dim: string, name: string, period: string, tx: number, failures: number): Row => ({
  period, dim, name, transactions: tx, agent_calls: tx * 2, input_tokens: 1_000_000, output_tokens: 500_000, total_tokens: 1_500_000, failures,
  failures_first_half: failures, failures_second_half: 0, avg_handling_s: 100, p95_handling_s: Number.NaN, top_reason: failures ? 'BusinessFailure' : '',
});
const BASE: Row = { transactions: 500, p95_s: 60, avg_s: 20, max_s: 900, p95_tokens: 2000, avg_tokens: 1000, max_tokens: 9000, p95_repeat: 1 };
const SUMMARY: Row = {
  transaction_id: TX, app_unique_id: '1000000001', start_time: '2026-11-30T23:17:27Z', day_utc: '2026-11-30', duration_s: 120, spans: 13, failed_spans: 2, failed: 1, failure_type: 'BusinessFailure',
  app: 'ExceptionTriage', client: 'Contoso Ltd', use_case: 'Logger', environment: 'Prod', agent_calls: 7, agents: 4, models: 1, input_tokens: 3000, output_tokens: 500, total_tokens: 3500, max_repeat: 3,
};
const SPAN: Row = { span_order: 1, span_id: 's1', parent_span_id: null, depth: 0, name: 'Root', span_kind: 'Root', clock: '23:17:27.883', success: true, error_type: '', error_message: '', duration_ms: 1000, dep_type: 'InProc', agent: '', model: '', input_tokens: 0, output_tokens: 0, total_tokens: 0, raw: '{}' };
const TX_ROW: Row = { transaction_id: TX, app_unique_id: '1000000001', started_at: '2026-11-30T23:17:27Z', app: 'A', client: 'C', use_case: 'U', agent: 'X Agent', model: '', agent_calls: 4, status: 'FAILED', failure_type: 'BusinessFailure', total_tokens: 10, duration_s: 20.65, spans_error: 3, spans_total: 29 };

function fake(over: { spans?: Row[]; baseline?: Row[]; fail?: Error } = {}) {
  const calls: { kql: string; params?: Record<string, string> | undefined }[] = [];
  const rows = new Map<string, Row[]>([
    [sql(SUPPORT_KQL.kpis), [
      { period: 'cur', transactions: 1380, agent_calls: 2760, input_tokens: 1000, output_tokens: 100, total_tokens: 1100, failures: 12, avg_handling_s: 120.5, p95_handling_s: 270.7 },
      { period: 'prev', transactions: 1420, agent_calls: 2840, input_tokens: 900, output_tokens: 90, total_tokens: 990, failures: 10, avg_handling_s: 110, p95_handling_s: 250 },
    ]],
    [sql(SUPPORT_KQL.groups), [group('app', 'ExceptionTriage', 'cur', 1380, 12)]],
    [sql(SUPPORT_KQL.timeStats), [{ grain: 'day', key: '2026-11-24', transactions: 700, failures: 7, p95_handling_s: 280 }]],
    [sql(SUPPORT_KQL.failureTypes), [{ failure_type: 'BusinessFailure', count: 11 }]],
    [sql(SUPPORT_KQL.filterOptions), [{ dim: 'environment', value: 'Prod' }, { dim: 'agent', value: 'Review Agent' }, { dim: 'failure_type', value: 'BusinessFailure' }, { dim: 'use_case', value: 'Logger' }]],
    [q.dataRange(T), [{ min_time: '2026-11-20T00:42:48', max_time: '2026-11-30T23:59:56' }]],
    [sql(SUPPORT_KQL.explorerRows['time:desc']), [TX_ROW]],
    [sql(SUPPORT_KQL.explorerCount), [{ total: 89, failed: 89 }]],
    [sql(SUPPORT_KQL.traceSpans), over.spans ?? [SPAN]],
    [sql(SUPPORT_KQL.traceSummary), [SUMMARY]],
    [sql(SUPPORT_KQL.traceBaseline), over.baseline ?? [BASE]],
  ]);
  for (const dim of Object.keys(SUPPORT_KQL.series) as (keyof typeof SUPPORT_KQL.series)[]) {
    rows.set(sql(SUPPORT_KQL.series[dim]), [{ name: 'X', bucket: '2026-11-24T00:00:00Z', transactions: 3, agent_calls: 6, input_tokens: 100, output_tokens: 10, total_tokens: 110, failures: 1, p95_handling_s: 12.3456 }]);
  }
  const query: Query = async (kql, params) => {
    calls.push({ kql, params });
    if (over.fail) throw over.fail;
    return rows.get(kql) ?? [];
  };
  return { query, calls };
}

describe('generated queries', () => {
  it('use the table placeholder only through bracketed identifiers and declare every parameter they use', () => {
    const all: string[] = [SUPPORT_KQL.kpis, SUPPORT_KQL.groups, SUPPORT_KQL.timeStats, SUPPORT_KQL.failureTypes, SUPPORT_KQL.explorerCount, SUPPORT_KQL.traceSpans, SUPPORT_KQL.traceSummary, SUPPORT_KQL.traceBaseline, ...Object.values(SUPPORT_KQL.series), ...Object.values(SUPPORT_KQL.explorerRows)];
    expect(all.length).toBe(8 + 5 + 10);
    for (const kql of all) {
      const [head = '', ...rest] = kql.split(';');
      const declared = new Set([...head.matchAll(/(p_\w+):/g)].map((m) => m[1]));
      const used = new Set(rest.join(';').match(/\bp_\w+\b/g) ?? []);
      expect([...used].every((u) => declared.has(u))).toBe(true);
      expect(kql).toContain(`['${TABLE_PLACEHOLDER}']`);
    }
  });

  it('expands agent and model sets only for those views', () => {
    expect(SUPPORT_KQL.series.agent).toContain('mv-expand name = agents');
    expect(SUPPORT_KQL.series.model).toContain('mv-expand name = models');
    expect(SUPPORT_KQL.series.app).not.toContain('mv-expand');
  });
});

describe('request helpers (same rules as the Python service)', () => {
  it('sizes buckets by range and renders timespan literals', () => {
    expect(bucketSeconds('2026-11-23T00:00:00Z', '2026-11-23T02:00:00Z')).toBe(300);
    expect(bucketSeconds('2026-11-23T00:00:00Z', '2026-11-30T00:00:00Z')).toBe(3600);
    expect(bucketSeconds('2026-11-01T00:00:00Z', '2026-12-01T00:00:00Z')).toBe(86400);
    expect([300, 3600, 86400].map(timespan)).toEqual(['00:05:00', '01:00:00', '1.00:00:00']);
  });

  it('puts the previous period immediately before and sends every filter as a parameter', () => {
    const f = supportOverviewParams();
    expect(f.p_prev_from).toBe('2026-11-16T00:00:00Z');
    expect(f).toMatchObject({ p_env: 'Prod', p_app: 'A', p_client: 'C', p_use_case: 'U', p_agent: 'G', p_model: 'M', p_failure_type: 'F', p_weekdays_only: 'true', p_bin: '01:00:00' });
  });

  it('estimates cost from assumed prices and reads overrides from the environment', () => {
    expect(estCost(1_000_000, 500_000, P)).toBe(6);
    expect(pricing({})).toEqual(P);
    expect(pricing({ PRICE_INPUT_PER_MILLION: '1.25', PRICE_OUTPUT_PER_MILLION: '10' })).toEqual({ inputPerMillion: 1.25, outputPerMillion: 10 });
  });

  it('formats durations like the Python service', () => {
    expect([20.65, 60, 119.999, 3600, 11052].map(duration)).toEqual(['20.65 s', '1.00 min', '2.00 min', '1.00 hr', '3.07 hr']);
  });
});

function supportOverviewParams() {
  return toParams({ ...F, application: 'A', client: 'C', useCase: 'U', agent: 'G', model: 'M', failureType: 'F', excludeWeekends: true, viewBy: 'global' });
}

describe('buildSupportOverview', () => {
  it('maps every section and validates against the contract', async () => {
    const r = await buildSupportOverview(fake().query, CFG, { ...F, viewBy: 'agent' }, P, new Date('2026-12-07T15:30:12Z'));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(supportOverviewSchema.safeParse(r.data).success).toBe(true);
    expect(r.data.current.transactions).toBe(1380);
    expect(r.data.previous.transactions).toBe(1420);
    expect(r.data.series[0]).toMatchObject({ avgTokensPerTransaction: 37, p95HandlingSeconds: 12.346 });
    expect(r.data.groups[0]).toMatchObject({ estCostUsd: 6, p95HandlingSeconds: null });
    expect(r.data.asOfUtc).toBe('2026-12-07T15:30:12Z');
  });

  it('runs the series query of the chosen dimension, with global meaning app', async () => {
    const a = fake();
    await buildSupportOverview(a.query, CFG, { ...F, viewBy: 'global' }, P);
    expect(a.calls.map((c) => c.kql)).toContain(sql(SUPPORT_KQL.series.app));
    const b = fake();
    await buildSupportOverview(b.query, CFG, { ...F, viewBy: 'model' }, P);
    expect(b.calls.map((c) => c.kql)).toContain(sql(SUPPORT_KQL.series.model));
  });

  it('rejects invalid input and maps source failures to safe codes', async () => {
    expect(await buildSupportOverview(fake().query, CFG, { fromUtc: 'x', toUtc: 'y' }, P)).toEqual({ ok: false, code: 'invalid_input' });
    expect(await buildSupportOverview(fake().query, CFG, { ...F, viewBy: 'nope' }, P)).toEqual({ ok: false, code: 'invalid_input' });
    const { SourceError } = await import('./kusto.js');
    expect(await buildSupportOverview(fake({ fail: new SourceError('forbidden', 'http_403') }).query, CFG, F, P)).toEqual({ ok: false, code: 'forbidden:http_403' });
  });
});

describe('buildSupportFilterOptions', () => {
  it('returns every filter list and the data range', async () => {
    const r = await buildSupportFilterOptions(fake().query, CFG);
    expect(r.ok && supportFilterOptionsSchema.safeParse(r.data).success).toBe(true);
    if (r.ok) expect(r.data).toMatchObject({ environments: ['Prod'], agents: ['Review Agent'], useCases: ['Logger'], failureTypes: ['BusinessFailure'], dataMaxUtc: '2026-11-30T23:59:56Z' });
  });
});

describe('buildTransactions', () => {
  it('offsets by page, trims search and picks the sort variant', async () => {
    const f = fake();
    const r = await buildTransactions(f.query, CFG, { filters: F, page: 3, pageSize: 25, search: ' x ', status: 'FAILED', drillDim: 'agent', drillName: 'X Agent' });
    expect(r.ok && transactionPageSchema.safeParse(r.data).success).toBe(true);
    const params = f.calls.find((c) => c.kql === sql(SUPPORT_KQL.explorerRows['time:desc']))!.params!;
    expect(params).toMatchObject({ p_offset: '50', p_size: '25', p_search: 'x', p_status: 'FAILED', p_drill_dim: 'agent', p_drill_name: 'X Agent' });
    if (r.ok) expect(r.data).toMatchObject({ total: 89, failed: 89, rows: [{ appUniqueId: '1000000001', durationSeconds: 20.65, spansError: 3 }] });
  });

  it.each([{ page: 0 }, { pageSize: 101 }, { status: 'x' }, { drillDim: 'x' }, { sort: 'x' }, { direction: 'x' }])('rejects %j', async (bad) => {
    expect(await buildTransactions(fake().query, CFG, { filters: F, ...bad })).toEqual({ ok: false, code: 'invalid_input' });
  });
});

describe('buildTrace', () => {
  it('validates the id and reports an unknown transaction', async () => {
    expect(await buildTrace(fake().query, CFG, { transactionId: 'nope' })).toEqual({ ok: false, code: 'invalid_input' });
    expect(await buildTrace(fake({ spans: [] }).query, CFG, { transactionId: TX })).toEqual({ ok: false, code: 'not_found' });
  });

  it('maps the summary, spans and anomaly checks (same results as the Python service)', async () => {
    const r = await buildTrace(fake().query, CFG, { transactionId: TX.toUpperCase() });
    expect(r.ok && traceSchema.safeParse(r.data).success).toBe(true);
    if (!r.ok) return;
    expect(r.data.summary).toMatchObject({ failed: true, failureType: 'BusinessFailure', agents: 4, agentCalls: 7, appUniqueId: '1000000001' });
    expect(r.data.spans[0]).toMatchObject({ parentSpanId: '', spanKind: 'Root' });
    const by = Object.fromEntries(r.data.checks.map((c) => [c.check, c]));
    expect(by['Path']).toMatchObject({ severity: 'No baseline', details: '4 agents · 7 calls' });
    expect(by['Latency']).toMatchObject({ severity: 'Anomaly', variance: '+1.00 min', expected: 'P95 1.00 min · Avg 20.00 s · Max 15.00 min' });
    expect(by['Tokens']).toMatchObject({ severity: 'Anomaly', variance: '+1,500' });
    expect(by['Loop / Repeat']).toMatchObject({ severity: 'Anomaly', variance: '+2' });
  });

  it('is normal under the P95 and has no baseline with too little history', () => {
    const s = { durationSeconds: 20, totalTokens: 100, agents: 1, agentCalls: 1 } as Parameters<typeof buildChecks>[0];
    expect(buildChecks(s, BASE, 1).map((c) => c.severity)).toEqual(['No baseline', 'Normal', 'Normal', 'Normal']);
    expect(buildChecks(s, { ...BASE, transactions: 5 }, 1).every((c) => c.severity === 'No baseline')).toBe(true);
    expect(buildChecks(s, undefined, 1).every((c) => c.severity === 'No baseline')).toBe(true);
  });
});
