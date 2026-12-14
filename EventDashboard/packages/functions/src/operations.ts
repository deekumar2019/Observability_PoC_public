import { filtersSchema, type Dashboard, type Filters, type FilterOptions } from './contracts.js';
import * as q from './kql.js';
import { SourceError, type KustoConfig, type Query, type Row } from './kusto.js';

export type Result<T> = { ok: true; data: T } | { ok: false; code: string };

const n = (v: unknown): number => Number(v ?? 0);
const ratio = (num: number, den: number): number | null => (den ? num / den : null);
/** Whole tokens per transaction, rounded half up (same rule as the Python service). */
export const avgPerTransaction = (total: number, transactions: number): number => (transactions ? Math.floor(total / transactions + 0.5) : 0);

const toParams = (f: Filters): Record<string, string> => ({
  p_from: f.fromUtc,
  p_to: f.toUtc,
  p_env: f.environment ?? '',
  p_client: f.client ?? '',
  p_app: f.application ?? '',
});

const entity = (rows: Row[], dim: string) => {
  const r = rows.find((x) => x['dim'] === dim);
  const total = n(r?.['total']);
  const active = n(r?.['active']);
  return { total, active, inactive: total - active, newInPeriod: n(r?.['new_in_period']) };
};

const DAY = 86_400_000;

/** One point per day between the first and last day that has data; gaps inside the range become zero days. */
export function fillDays(rows: Row[]): Dashboard['daily'] {
  const byDay = new Map(rows.map((r) => [String(r['day']), r]));
  if (!byDay.size) return [];
  const days = [...byDay.keys()].sort();
  const out: Dashboard['daily'] = [];
  for (let t = Date.parse(`${days[0]}T00:00:00Z`); t <= Date.parse(`${days.at(-1)}T00:00:00Z`); t += DAY) {
    const date = new Date(t).toISOString().slice(0, 10);
    const r = byDay.get(date);
    const tx = n(r?.['transactions']);
    const bf = n(r?.['business_failures']);
    out.push({ date, transactions: tx, businessFailures: bf, inputTokens: n(r?.['input_tokens']), outputTokens: n(r?.['output_tokens']), automationSuccessRate: tx ? 1 - bf / tx : null });
  }
  return out;
}

export const errorCode = (e: unknown): string => (e instanceof SourceError ? (e.detail ? `${e.code}:${e.detail}` : e.code) : 'internal');

export async function buildDashboard(query: Query, cfg: KustoConfig, input: unknown, now = new Date()): Promise<Result<Dashboard>> {
  const parsed = filtersSchema.safeParse(input);
  if (!parsed.success) return { ok: false, code: 'invalid_input' };
  const f = parsed.data;
  const p = toParams(f);
  const t = cfg.table;
  try {
    const [sum, ent, daily, byApp, clients, apps] = await Promise.all([
      query(q.summary(t), p),
      query(q.entities(t), p),
      query(q.daily(t), p),
      query(q.byApplication(t), p),
      query(q.topClients(t), p),
      query(q.activeClientsByApplication(t), p),
    ]);
    const s = sum[0] ?? {};
    const tx = n(s['transactions']);
    const failures = n(s['business_failures']);
    const tot = n(s['total_tokens']);
    const out = n(s['output_tokens']);
    return {
      ok: true,
      data: {
        filters: { fromUtc: f.fromUtc, toUtc: f.toUtc, environment: f.environment ?? null, client: f.client ?? null, application: f.application ?? null },
        asOfUtc: now.toISOString().replace(/\.\d{3}Z$/, 'Z'),
        kpis: {
          applications: entity(ent, 'application'),
          agents: entity(ent, 'agent'),
          clients: entity(ent, 'client'),
          useCases: entity(ent, 'use_case'),
          automationSuccessRate: tx ? 1 - failures / tx : null,
          transactionVolume: tx,
          totalTokens: tot,
          inputTokens: n(s['input_tokens']),
          outputTokens: out,
          tokenOutputRatio: ratio(out, tot),
        },
        daily: fillDays(daily),
        byApplication: byApp.map((r) => ({ application: String(r['application']), transactions: n(r['transactions']) })),
        topClients: clients.map((r) => ({
          client: String(r['client']),
          totalTokens: n(r['total_tokens']),
          inputTokens: n(r['input_tokens']),
          outputTokens: n(r['output_tokens']),
          transactionVolume: n(r['transactions']),
          avgTokensPerTransaction: avgPerTransaction(n(r['total_tokens']), n(r['transactions'])),
        })),
        activeClientsByApplication: apps.map((r) => ({
          application: String(r['application']),
          activeClients: n(r['active_clients']),
          activeAgents: n(r['active_agents']),
          transactionVolume: n(r['transactions']),
          totalTokens: n(r['total_tokens']),
          inputTokens: n(r['input_tokens']),
          outputTokens: n(r['output_tokens']),
          avgTokensPerTransaction: avgPerTransaction(n(r['total_tokens']), n(r['transactions'])),
        })),
      },
    };
  } catch (e) {
    return { ok: false, code: errorCode(e) };
  }
}

export async function buildFilterOptions(query: Query, cfg: KustoConfig): Promise<Result<FilterOptions>> {
  try {
    const [rows, rng] = await Promise.all([query(q.filterOptions(cfg.table)), query(q.dataRange(cfg.table))]);
    const values = (dim: string) => rows.filter((r) => r['dim'] === dim).map((r) => String(r['value']));
    const lo = rng[0]?.['min_time'];
    const hi = rng[0]?.['max_time'];
    return { ok: true, data: { environments: values('environment'), clients: values('client'), applications: values('application'), dataMinUtc: lo ? `${String(lo)}Z` : null, dataMaxUtc: hi ? `${String(hi)}Z` : null } };
  } catch (e) {
    return { ok: false, code: errorCode(e) };
  }
}
