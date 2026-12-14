import { describe, expect, it, vi } from 'vitest';
import { dashboardSchema, filtersSchema } from './contracts.js';
import * as q from './kql.js';
import { kustoConfig, makeQuery, parseRows, SourceError, type Query, type Row } from './kusto.js';
import { avgPerTransaction, buildDashboard, buildFilterOptions, fillDays } from './operations.js';

const CFG = kustoConfig({});
const F = { fromUtc: '2026-11-16T00:00:00Z', toUtc: '2026-11-30T00:00:00Z', environment: 'Prod' };
const T = CFG.table;

/** Fake Eventhouse: canned rows per query text; records calls. */
function fake(over: Partial<Record<string, Row[]>> = {}, fail?: SourceError) {
  const calls: { kql: string; params?: Record<string, string> | undefined }[] = [];
  const rows: Record<string, Row[]> = {
    [q.summary(T)]: [{ transactions: 1000, business_failures: 1, input_tokens: 600, output_tokens: 400, total_tokens: 1000 }],
    [q.entities(T)]: [
      { dim: 'application', total: 3, active: 3, new_in_period: 0 },
      { dim: 'agent', total: 36, active: 36, new_in_period: 1 },
      { dim: 'client', total: 74, active: 67, new_in_period: 1 },
      { dim: 'use_case', total: 7, active: 4, new_in_period: 0 },
    ],
    [q.daily(T)]: [
      { day: '2026-11-16', transactions: 100, business_failures: 1, input_tokens: 10, output_tokens: 5 },
      { day: '2026-11-18', transactions: 200, business_failures: 0, input_tokens: 20, output_tokens: 10 },
    ],
    [q.byApplication(T)]: [{ application: 'IntakeApp', transactions: 700 }, { application: 'AppHelpDesk', transactions: 300 }],
    [q.topClients(T)]: [{ client: 'Northwind', transactions: 3, input_tokens: 2, output_tokens: 2, total_tokens: 4 }],
    [q.activeClientsByApplication(T)]: [{ application: 'IntakeApp', active_clients: 19, active_agents: 10, transactions: 3, input_tokens: 2, output_tokens: 2, total_tokens: 5 }],
    [q.filterOptions(T)]: [{ dim: 'environment', value: 'Prod' }, { dim: 'client', value: 'Northwind' }, { dim: 'client', value: 'Fabrikam' }, { dim: 'application', value: 'IntakeApp' }],
    [q.dataRange(T)]: [{ min_time: '2026-11-20T00:42:48', max_time: '2026-11-30T23:59:56' }],
    ...(over as Record<string, Row[]>),
  };
  const query: Query = async (kql, params) => {
    calls.push({ kql, params });
    if (fail) throw fail;
    return rows[kql] ?? [];
  };
  return { query, calls };
}

describe('KQL safety and definitions', () => {
  it('declares typed parameters in every dashboard query and never inlines filter values', async () => {
    const { query, calls } = fake();
    await buildDashboard(query, CFG, { ...F, environment: 'x" | drop', client: "a'; b" });
    expect(calls).toHaveLength(6);
    for (const c of calls) {
      expect(c.kql.startsWith('declare query_parameters(p_from:datetime, p_to:datetime, p_env:string, p_client:string, p_app:string);')).toBe(true);
      expect(c.kql).not.toContain('drop');
      expect(c.params).toMatchObject({ p_env: 'x" | drop', p_client: "a'; b", p_app: '' });
    }
  });
  it('counts tokens on LLM spans only and orders clients with a valid sort', () => {
    expect(q.summary('t')).toContain('sumif(total_tokens, gen_ai_operation_name == "chat.completions")');
    expect(q.topClients('t', 10)).toContain('| order by total_tokens desc, client asc\n| take 10');
  });
  it('rejects unsafe configuration', () => {
    expect(() => kustoConfig({ EVENTHOUSE_TABLE: "t'] | drop" })).toThrow();
    expect(() => kustoConfig({ EVENTHOUSE_QUERY_URI: 'http://insecure' })).toThrow();
    expect(kustoConfig({}).table).toBe('sample_obs_data');
  });
});

describe('input validation', () => {
  it('accepts valid filters and rejects reversed, oversized, malformed and control-character input', () => {
    expect(filtersSchema.safeParse(F).success).toBe(true);
    expect(filtersSchema.safeParse({ ...F, client: null, application: null }).success).toBe(true);
    expect(filtersSchema.safeParse({ fromUtc: F.toUtc, toUtc: F.fromUtc }).success).toBe(false);
    expect(filtersSchema.safeParse({ fromUtc: '2024-01-01T00:00:00Z', toUtc: '2026-01-01T00:00:00Z' }).success).toBe(false);
    expect(filtersSchema.safeParse({ ...F, fromUtc: 'yesterday' }).success).toBe(false);
    expect(filtersSchema.safeParse({ ...F, client: 'bad\nvalue' }).success).toBe(false);
    expect(filtersSchema.safeParse({ ...F, application: 'x'.repeat(101) }).success).toBe(false);
  });
  it('returns invalid_input without querying', async () => {
    const { query, calls } = fake();
    expect(await buildDashboard(query, CFG, { fromUtc: 'x', toUtc: 'y' })).toEqual({ ok: false, code: 'invalid_input' });
    expect(calls).toEqual([]);
  });
});

describe('dashboard assembly', () => {
  it('derives every KPI from query rows and matches the response schema', async () => {
    const { query } = fake();
    const r = await buildDashboard(query, CFG, F, new Date('2026-12-07T15:30:12.345Z'));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(dashboardSchema.safeParse(r.data).success).toBe(true);
    const k = r.data.kpis;
    expect([k.transactionVolume, k.totalTokens, k.inputTokens, k.outputTokens]).toEqual([1000, 1000, 600, 400]);
    expect(k.automationSuccessRate).toBeCloseTo(0.999);
    expect(k.tokenOutputRatio).toBeCloseTo(0.4);
    expect(k.clients).toEqual({ total: 74, active: 67, inactive: 7, newInPeriod: 1 });
    expect(k.useCases.inactive).toBe(3);
    expect(r.data.asOfUtc).toBe('2026-12-07T15:30:12Z');
    expect(r.data.topClients[0]).toMatchObject({ client: 'Northwind', totalTokens: 4, avgTokensPerTransaction: 1 });
    expect(r.data.activeClientsByApplication[0]).toMatchObject({ activeClients: 19, activeAgents: 10, avgTokensPerTransaction: 2 });
    expect(r.data.byApplication.map((a) => a.transactions)).toEqual([700, 300]);
  });
  it('yields nulls (not NaN/Infinity) for an empty window', async () => {
    const { query } = fake({ [q.summary(T)]: [{ transactions: 0, business_failures: 0, input_tokens: 0, output_tokens: 0, total_tokens: 0 }], [q.entities(T)]: [], [q.daily(T)]: [] });
    const r = await buildDashboard(query, CFG, F);
    expect(r.ok && r.data.kpis.automationSuccessRate).toBeNull();
    expect(r.ok && r.data.kpis.tokenOutputRatio).toBeNull();
    expect(r.ok && r.data.daily).toEqual([]);
  });
  it('fills gaps inside the observed range only, and rounds averages half up', () => {
    const days = fillDays([{ day: '2026-11-16', transactions: 100, business_failures: 1, input_tokens: 10, output_tokens: 5 }, { day: '2026-11-18', transactions: 200, business_failures: 0, input_tokens: 20, output_tokens: 10 }]);
    expect(days.map((d) => d.date)).toEqual(['2026-11-16', '2026-11-17', '2026-11-18']);
    expect(days[1]).toMatchObject({ transactions: 0, inputTokens: 0, automationSuccessRate: null });
    expect(days[0]?.automationSuccessRate).toBeCloseTo(0.99);
    expect(avgPerTransaction(5, 2)).toBe(3);
    expect(avgPerTransaction(10, 0)).toBe(0);
  });
  it('builds filter options and the data range', async () => {
    const r = await buildFilterOptions(fake().query, CFG);
    expect(r).toEqual({ ok: true, data: { environments: ['Prod'], clients: ['Northwind', 'Fabrikam'], applications: ['IntakeApp'], dataMinUtc: '2026-11-20T00:42:48Z', dataMaxUtc: '2026-11-30T23:59:56Z' } });
  });
  it('maps source failures to safe codes and never leaks provider text', async () => {
    const r = await buildDashboard(fake({}, new SourceError('forbidden')).query, CFG, F);
    expect(r).toEqual({ ok: false, code: 'forbidden' });
    const boom: Query = async () => { throw new Error('secret provider text'); };
    const r2 = await buildDashboard(boom, CFG, F);
    expect(JSON.stringify(r2)).not.toContain('secret');
    expect(r2).toEqual({ ok: false, code: 'internal' });
  });
});

describe('Kusto REST client', () => {
  const ok = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  it('parses v2 and v1 responses', () => {
    expect(parseRows([{ FrameType: 'DataSetHeader' }, { FrameType: 'DataTable', TableKind: 'PrimaryResult', Columns: [{ ColumnName: 'a' }, { ColumnName: 'b' }], Rows: [[1, 'x']] }])).toEqual([{ a: 1, b: 'x' }]);
    expect(parseRows({ Tables: [{ Columns: [{ ColumnName: 'a' }], Rows: [[2]] }] })).toEqual([{ a: 2 }]);
    expect(parseRows([])).toEqual([]);
  });
  it('sends parameters as properties, the token only in the Authorization header', async () => {
    const f = vi.fn(async () => ok([{ FrameType: 'DataTable', TableKind: 'PrimaryResult', Columns: [{ ColumnName: 'a' }], Rows: [[1]] }]));
    const rows = await makeQuery(CFG, 'SECRET-TOKEN', f as unknown as typeof fetch)('print 1', { p_env: 'Prod' });
    expect(rows).toEqual([{ a: 1 }]);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toMatch(/\/v2\/rest\/query$/);
    expect(JSON.parse(String(init.body)).properties.Parameters).toEqual({ p_env: 'Prod' });
    expect(String(init.body)).not.toContain('SECRET-TOKEN');
    expect((init.headers as Record<string, string>)['Authorization']).toBe('Bearer SECRET-TOKEN');
  });
  it.each([[401, 'unauthorized'], [403, 'forbidden'], [429, 'throttled'], [500, 'unavailable']])('maps HTTP %i to %s', async (status, code) => {
    const f = (async () => new Response('x', { status })) as unknown as typeof fetch;
    await expect(makeQuery(CFG, 't', f)('print 1')).rejects.toMatchObject({ code });
  });
  it('maps aborts to timeout and network errors to unavailable', async () => {
    const abort = (async () => { throw Object.assign(new Error('x'), { name: 'TimeoutError' }); }) as unknown as typeof fetch;
    await expect(makeQuery(CFG, 't', abort)('q')).rejects.toMatchObject({ code: 'timeout' });
    const net = (async () => { throw new TypeError('fetch failed'); }) as unknown as typeof fetch;
    await expect(makeQuery(CFG, 't', net)('q')).rejects.toMatchObject({ code: 'unavailable' });
  });
  it('never logs', async () => {
    const spies = (['log', 'info', 'warn', 'error'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
    await makeQuery(CFG, 'SECRET', (async () => ok({ Tables: [] })) as unknown as typeof fetch)('q').catch(() => {});
    expect(spies.every((s) => s.mock.calls.length === 0)).toBe(true);
    spies.forEach((s) => s.mockRestore());
  });
});
