import { describe, expect, it } from 'vitest';
import { CONTRACT_KEYS, contractSchemas, filtersSchema, transactionQuerySchema, transactionIdSchema } from './contracts.js';
import { checkAgainstKpis, checkKpis, checkTrace, checkTransactions } from './consistency.js';
import { contractHeader, contractKql, contractQuestion, traceKql, transactionsKql } from './kql.js';
import { askContract, extractJson } from './agent.js';
import { clearSnapshots, getSnapshot, cacheKey } from './cache.js';
import { askObservabilityOp, getDashboardSnapshotOp, getTraceOp, getTransactionsOp, refreshDashboardSnapshotsOp } from './operations.js';

const F = { fromUtc: '2026-11-20T00:00:00Z', toUtc: '2026-12-01T00:00:00Z' };
const env = <T>(key: string, data: T) => ({ key, fromUtc: F.fromUtc, toUtc: F.toUtc, data });
const ID = '3f6c2a10-8b4d-4e57-9a31-7c5d2e8f4b60';

const kpiData = {
  totalTransactions: 100, transactionsWithAgentCalls: 40, agentCalls: 60, llmCalls: 50, inputTokens: 900, outputTokens: 100, totalTokens: 1000,
  businessFailureTransactions: 5, technicalFailureTransactions: 10, failedSpans: 20, automationSuccessRate: 0.95, technicalErrorRate: 0.1,
  avgHandlingMs: 1000, p50HandlingMs: 500, p95HandlingMs: 2000, p99HandlingMs: 3000,
};
const kpis = env('kpis', kpiData);
const volume = env('volumeDaily', [
  { date: '2026-11-20', transactions: 60, businessFailures: 3, technicalFailures: 6, agentCalls: 40 },
  { date: '2026-11-21', transactions: 40, businessFailures: 2, technicalFailures: 4, agentCalls: 20 },
]);

describe('contract schemas', () => {
  it('accept valid payloads and reject extra-typed values', () => {
    expect(contractSchemas.kpis.safeParse(kpis).success).toBe(true);
    expect(contractSchemas.kpis.safeParse(env('kpis', { ...kpiData, totalTransactions: '100' })).success).toBe(false);
    expect(contractSchemas.kpis.safeParse(env('volumeDaily', kpiData)).success).toBe(false);
    expect(contractSchemas.volumeDaily.safeParse(volume).success).toBe(true);
  });
  it('covers every contract key with a schema', () => {
    expect(CONTRACT_KEYS.every((k) => k in contractSchemas)).toBe(true);
  });
});

describe('input validation (prompt and KQL injection guards)', () => {
  it('rejects bad ranges and unsafe agent names', () => {
    expect(filtersSchema.safeParse(F).success).toBe(true);
    expect(filtersSchema.safeParse({ ...F, agent: 'Summary Agent' }).success).toBe(true);
    expect(filtersSchema.safeParse({ ...F, agent: 'x"; .drop table sample_obs_data //' }).success).toBe(false);
    expect(filtersSchema.safeParse({ ...F, agent: 'a\nb' }).success).toBe(false);
    expect(filtersSchema.safeParse({ fromUtc: F.toUtc, toUtc: F.fromUtc }).success).toBe(false);
    expect(filtersSchema.safeParse({ fromUtc: '2020-01-01T00:00:00Z', toUtc: '2026-01-01T00:00:00Z' }).success).toBe(false);
    expect(filtersSchema.safeParse({ fromUtc: 'not a date', toUtc: F.toUtc }).success).toBe(false);
  });
  it('validates transaction ids, search prefixes and offsets', () => {
    expect(transactionIdSchema.safeParse(ID).success).toBe(true);
    expect(transactionIdSchema.safeParse(`${ID}" or 1==1`).success).toBe(false);
    expect(transactionQuerySchema.safeParse({ offset: 0, search: 'abc-123' }).success).toBe(true);
    expect(transactionQuerySchema.safeParse({ offset: 0, search: 'x" | take 1' }).success).toBe(false);
    expect(transactionQuerySchema.safeParse({ offset: -1 }).success).toBe(false);
  });
  it('operations refuse invalid input without calling the agent', async () => {
    const ask = async () => {
      throw new Error('must not be called');
    };
    expect((await refreshDashboardSnapshotsOp(ask, { ...F, agent: '";drop' }, ['kpis']))[0]).toMatchObject({ status: 'error', errorCode: 'invalid_input' });
    expect(await getTransactionsOp(ask, F, { offset: 0, search: '"' })).toMatchObject({ errorCode: 'invalid_input' });
    expect(await getTraceOp(ask, 'not-a-guid', 0, F)).toMatchObject({ errorCode: 'invalid_input' });
    expect(await askObservabilityOp(ask, 'x'.repeat(601), F)).toMatchObject({ errorCode: 'invalid_input' });
    expect(getDashboardSnapshotOp('nope', F)).toMatchObject({ status: 'error', errorCode: 'invalid_input' });
  });
});

describe('KQL and prompt construction', () => {
  it('shapes every contract with the key and range and scopes by agent when asked', () => {
    for (const k of CONTRACT_KEYS) {
      const q = contractKql(k, F);
      expect(q).toContain(`"${k}"`);
      expect(q).toContain('datetime(2026-11-20T00:00:00Z)');
      expect(q).not.toContain('invoke_agent Check');
    }
    expect(contractKql('kpis', { ...F, agent: 'Review Agent' })).toContain('"invoke_agent Review Agent"');
  });
  it('counts tokens on LLM spans only (agent rollups would double count)', () => {
    expect(contractKql('kpis', F)).toContain('sumif(total_tokens, gen_ai_operation_name == "chat.completions")');
  });
  it('paginates transactions and traces with bounded windows', () => {
    expect(transactionsKql(F, { offset: 25, status: 'business' })).toContain('rn > 25 and rn <= 50');
    expect(traceKql(ID, F, 40)).toContain('rn > 40 and rn <= 80');
  });
  it('puts the same header in the question that the few-shot examples use', () => {
    const q = contractQuestion(contractKql('kpis', F), contractHeader('kpis', F));
    expect(q.startsWith('Dashboard contract "kpis" for UTC range 2026-11-20T00:00:00Z to 2026-12-01T00:00:00Z (all agents).')).toBe(true);
    expect(q).toContain('VERBATIM');
  });
});

describe('extractJson', () => {
  it('handles plain, fenced and prose-wrapped JSON and rejects the rest', () => {
    expect(extractJson('{"a":1}')).toEqual({ a: 1 });
    expect(extractJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(extractJson('Here you go: {"a":1} done')).toEqual({ a: 1 });
    expect(() => extractJson('I could not run it')).toThrow();
    expect(() => extractJson('{"a":')).toThrow();
  });
});

describe('askContract', () => {
  it('retries once with a validation summary, then returns valid data', async () => {
    const asks: string[] = [];
    const ask = async (q: string) => {
      asks.push(q);
      return asks.length === 1 ? '{"key":"kpis"}' : JSON.stringify(kpis);
    };
    const out = await askContract(ask, 'kql', contractSchemas.kpis);
    expect(out.data.totalTransactions).toBe(100);
    expect(asks[1]).toContain('previous reply was rejected');
    expect(asks[1]).not.toContain('"key":"kpis"');
  });
  it('fails with bad_output after two malformed answers', async () => {
    await expect(askContract(async () => 'nope', 'kql', contractSchemas.kpis)).rejects.toMatchObject({ code: 'bad_output' });
  });
  it('retries when the consistency check rejects an answer and never returns inconsistent data', async () => {
    let n = 0;
    const ask = async () => JSON.stringify(n++ === 0 ? env('volumeDaily', []) : volume);
    const check = (d: { data: unknown[] }) => (d.data.length === 0 ? 'empty' : null);
    await expect(askContract(ask, 'k', contractSchemas.volumeDaily, '', check)).resolves.toMatchObject({ key: 'volumeDaily' });
    await expect(askContract(async () => JSON.stringify(env('volumeDaily', [])), 'k', contractSchemas.volumeDaily, '', check)).rejects.toMatchObject({ code: 'bad_output' });
  });
});

describe('consistency checks against the KPI contract', () => {
  it('accepts agreeing contracts', () => {
    expect(checkKpis(kpiData)).toBeNull();
    expect(checkAgainstKpis('volumeDaily', volume, kpiData)).toBeNull();
  });
  it('rejects a self-inconsistent KPI payload', () => {
    expect(checkKpis({ ...kpiData, totalTokens: 999 })).toMatch(/totalTokens/);
    expect(checkKpis({ ...kpiData, automationSuccessRate: 0.5 })).toMatch(/automationSuccessRate/);
    expect(checkKpis({ ...kpiData, p50HandlingMs: 9000 })).toMatch(/P50/);
  });
  it('rejects totals that do not add up and empty results where data must exist', () => {
    const short = env('volumeDaily', [{ date: '2026-11-20', transactions: 1, businessFailures: 0, technicalFailures: 0, agentCalls: 0 }]);
    expect(checkAgainstKpis('volumeDaily', short, kpiData)).toMatch(/sum of transactions/);
    expect(checkAgainstKpis('tokenHeavy', env('tokenHeavy', []), kpiData)).toMatch(/empty/);
    expect(checkAgainstKpis('failureDetails', env('failureDetails', []), kpiData)).toMatch(/empty/);
    expect(checkAgainstKpis('failureTypes', env('failureTypes', []), kpiData)).toMatch(/empty/);
    const types = (n: number) => env('failureTypes', [{ errorType: 'BusinessFailure', message: 'm', failedTransactions: n }]);
    expect(checkAgainstKpis('failureTypes', types(5), kpiData)).toBeNull();
    expect(checkAgainstKpis('failureTypes', types(6), kpiData)).toMatch(/exceeds businessFailureTransactions/);
    expect(checkAgainstKpis('failureTypes', types(4), kpiData)).toMatch(/cover fewer/);
    expect(checkAgainstKpis('failureDetails', env('failureDetails', []), { ...kpiData, businessFailureTransactions: 0, technicalFailureTransactions: 0 })).toBeNull();
  });
  it('validates transaction pages and traces', () => {
    const row = { transactionId: ID, startTime: '2026-11-20T00:00:00Z', agentCalls: 1, llmCalls: 1, model: 'gpt-4.1', totalTokens: 1, handlingMs: 1, errorSpans: 0, status: 'ok' as const };
    const page = env('transactions', { totalMatching: 1, offset: 0, rows: [row] });
    expect(checkTransactions(page as never, 0, 25)).toBeNull();
    expect(checkTransactions({ ...page, data: { ...page.data, offset: 25 } } as never, 0, 25)).toMatch(/offset/);
    expect(checkTransactions({ ...page, data: { ...page.data, totalMatching: 0 } } as never, 0, 25)).toMatch(/exceed/);
    const span = { order: 1, depth: 0, spanId: 'a', parentSpanId: 'p', parentPresent: false, name: 'n', operation: 'null', agent: 'null', dependencyType: 'HTTP', target: 't', startTime: '2026-11-20T00:00:00Z', durationMs: 1, success: true, resultCode: 200, tokens: 0, message: 'null' };
    const trace = env('trace', { transactionId: ID, totalSpans: 1, offset: 0, summary: { startTime: '2026-11-20T00:00:00Z', handlingMs: 1, agentCalls: 0, llmCalls: 0, totalTokens: 0, errorSpans: 0, maxDepth: 0 }, spans: [span] });
    expect(checkTrace(trace as never, ID, 0, 40)).toBeNull();
    expect(checkTrace(trace as never, '00000000-0000-0000-0000-000000000000', 0, 40)).toMatch(/transactionId/);
    expect(checkTrace({ ...trace, data: { ...trace.data, totalSpans: 5 } } as never, ID, 0, 40)).toMatch(/expected 5 spans/);
  });
});

describe('refreshDashboardSnapshots', () => {
  const answers = (over: Record<string, unknown> = {}) => async (q: string) => {
    const key = /Dashboard contract "(\w+)"/.exec(q)?.[1] ?? '';
    const map: Record<string, unknown> = { kpis, volumeDaily: volume, ...over };
    if (!(key in map)) throw new Error('unexpected');
    const v = map[key];
    if (v instanceof Error) throw v;
    return JSON.stringify(v);
  };

  it('uses the KPI contract as the reference and caches validated snapshots', async () => {
    clearSnapshots();
    const out = await refreshDashboardSnapshotsOp(answers(), F, ['volumeDaily', 'kpis']);
    expect(out.map((r) => [r.key, r.status])).toEqual([['volumeDaily', 'fresh'], ['kpis', 'fresh']]);
    expect(getSnapshot(cacheKey('volumeDaily', F))).toBeDefined();
    expect(getDashboardSnapshotOp('kpis', F)).toMatchObject({ status: 'cached' });
  });

  it('rejects an inconsistent answer instead of showing it, and keeps the last good snapshot when refresh fails', async () => {
    clearSnapshots();
    await refreshDashboardSnapshotsOp(answers(), F, ['kpis', 'volumeDaily']);
    const bad = env('volumeDaily', [{ date: '2026-11-20', transactions: 1, businessFailures: 0, technicalFailures: 0, agentCalls: 0 }]);
    const [r] = await refreshDashboardSnapshotsOp(answers({ volumeDaily: bad }), F, ['volumeDaily']);
    expect(r).toMatchObject({ key: 'volumeDaily', status: 'stale', errorCode: 'bad_output' });
    expect(JSON.parse(r!.payloadJson!).data[0].transactions).toBe(60);
    clearSnapshots();
    const [fresh] = await refreshDashboardSnapshotsOp(answers({ volumeDaily: bad }), F, ['volumeDaily']);
    expect(fresh).toMatchObject({ status: 'error', errorCode: 'bad_output', payloadJson: null });
  });

  it('returns safe error codes (never raw errors) when the agent fails', async () => {
    clearSnapshots();
    const out = await refreshDashboardSnapshotsOp(async () => {
      throw new Error('boom with SECRET details');
    }, F, ['kpis']);
    expect(out[0]).toMatchObject({ status: 'error', errorCode: 'internal', payloadJson: null });
    expect(JSON.stringify(out)).not.toContain('SECRET');
  });
});
