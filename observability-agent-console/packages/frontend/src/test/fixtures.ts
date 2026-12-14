import type { ContractKey } from '@rayfin-app/functions/contracts';
import type { Backend, SnapshotResult } from '@/lib/api';

export const RANGE = { fromUtc: '2026-11-20T00:00:00Z', toUtc: '2026-12-01T00:00:00Z' };
export const TX = '3f6c2a10-8b4d-4e57-9a31-7c5d2e8f4b60';
const env = (key: string, data: unknown) => ({ key, ...RANGE, data });

export const contractData: Record<ContractKey, unknown> = {
  kpis: env('kpis', { totalTransactions: 100, transactionsWithAgentCalls: 40, agentCalls: 60, llmCalls: 50, inputTokens: 900, outputTokens: 100, totalTokens: 1000, businessFailureTransactions: 5, technicalFailureTransactions: 10, failedSpans: 20, automationSuccessRate: 0.95, technicalErrorRate: 0.1, avgHandlingMs: 54175, p50HandlingMs: 500, p95HandlingMs: 2000, p99HandlingMs: 3000 }),
  volumeDaily: env('volumeDaily', [{ date: '2026-11-20', transactions: 60, businessFailures: 3, technicalFailures: 6, agentCalls: 40 }, { date: '2026-11-21', transactions: 40, businessFailures: 2, technicalFailures: 4, agentCalls: 20 }]),
  tokensDaily: env('tokensDaily', [{ date: '2026-11-20', inputTokens: 500, outputTokens: 50, totalTokens: 550, llmCalls: 25 }, { date: '2026-11-21', inputTokens: 400, outputTokens: 50, totalTokens: 450, llmCalls: 25 }]),
  tokensByModel: env('tokensByModel', [{ model: 'gpt-4.1', inputTokens: 900, outputTokens: 100, totalTokens: 1000, llmCalls: 50, transactions: 30 }]),
  agents: env('agents', [{ agent: 'Summary Agent', transactions: 30, agentCalls: 40, rollupTokens: 700 }, { agent: 'Review Agent', transactions: 20, agentCalls: 20, rollupTokens: 300 }]),
  failureTypes: env('failureTypes', [{ errorType: 'BusinessFailure', message: 'PO missing', failedTransactions: 5 }]),
  failureDetails: env('failureDetails', [{ transactionId: TX, startTime: '2026-11-20T01:02:03Z', kind: 'both', errorType: 'BusinessFailure', message: 'PO missing', failedSpans: 2 }]),
  latencyDaily: env('latencyDaily', [{ date: '2026-11-20', transactions: 60, p50Ms: 1000, p95Ms: 5000, p99Ms: 9000 }]),
  latencyOperations: env('latencyOperations', [{ name: 'GET /api/x', dependencyType: 'HTTP', calls: 30, p50Ms: 100, p95Ms: 900, maxMs: 2000 }]),
  tokenHeavy: env('tokenHeavy', [{ transactionId: TX, inputTokens: 900, outputTokens: 100, totalTokens: 1000, llmCalls: 50 }]),
  telemetryGaps: env('telemetryGaps', { llmSpans: 50, llmSpansWithoutTokens: 2, agentSpans: 60, agentSpansWithoutName: 0, failedSpansWithoutMessage: 20, transactionsWithoutAgentCall: 60 }),
  appSummary: env('appSummary', [{ application: 'ExceptionTriage', client: 'Contoso Ltd', useCase: 'ExceptionTriageLogger', environment: 'Prod', transactions: 100, businessFailures: 5, technicalFailures: 10, totalTokens: 1000 }]),
};

export const snap = (key: string, payload: unknown, over: Partial<SnapshotResult> = {}): SnapshotResult => ({ key, status: 'fresh', asOfUtc: '2026-12-06T00:00:00.000Z', payloadJson: JSON.stringify(payload), errorCode: null, ...over });

export const tracePayload = env('trace', {
  transactionId: TX, totalSpans: 3, offset: 0,
  summary: { startTime: '2026-11-20T01:02:03Z', handlingMs: 2500, agentCalls: 1, llmCalls: 1, totalTokens: 1000, errorSpans: 1, maxDepth: 2 },
  spans: [
    { order: 1, depth: 0, spanId: 'a', parentSpanId: 'p0', parentPresent: false, name: 'root op', operation: 'null', agent: 'null', dependencyType: 'InProc', target: 't', startTime: '2026-11-20T01:02:03Z', durationMs: 2500, success: true, resultCode: 0, tokens: 0, message: 'null' },
    { order: 2, depth: 1, spanId: 'b', parentSpanId: 'a', parentPresent: true, name: 'agent', operation: 'invoke_agent Summary Agent', agent: 'Summary Agent', dependencyType: 'InProc', target: 't', startTime: '2026-11-20T01:02:04Z', durationMs: 1000, success: true, resultCode: 0, tokens: 1000, message: 'null' },
    { order: 3, depth: 2, spanId: 'c', parentSpanId: 'b', parentPresent: true, name: 'GET /x', operation: 'null', agent: 'null', dependencyType: 'HTTP', target: 'svc', startTime: '2026-11-20T01:02:05Z', durationMs: 300, success: false, resultCode: 500, tokens: 0, message: 'boom' },
  ],
});

export const transactionsPayload = env('transactions', {
  totalMatching: 1, offset: 0,
  rows: [{ transactionId: TX, startTime: '2026-11-20T01:02:03Z', agentCalls: 1, llmCalls: 1, model: 'gpt-4.1', totalTokens: 1000, handlingMs: 2500, errorSpans: 1, status: 'technical' }],
});

/** A backend that answers from fixtures; override per test to simulate failures. */
export function fakeBackend(over: Partial<Backend> = {}): Backend {
  return {
    refresh: async (_f, keys) => keys.map((k) => snap(k, contractData[k])),
    transactions: async () => snap('transactions', transactionsPayload),
    trace: async () => snap('trace', tracePayload),
    ask: async () => ({ answer: 'There are 100 transactions.', asOfUtc: '2026-12-06T00:00:00.000Z', errorCode: null }),
    ...over,
  };
}
