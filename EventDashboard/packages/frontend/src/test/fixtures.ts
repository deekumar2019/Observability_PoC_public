import type { Dashboard, FilterOptions, SupportFilterOptions, SupportOverview, Trace, TransactionPage } from '@rayfin-app/functions/contracts';
import type { Backend, Payload } from '@/lib/api';

const ok = (data: unknown): Payload => ({ ok: true, payloadJson: JSON.stringify(data), errorCode: null });
const fail = (code: string): Payload => ({ ok: false, payloadJson: null, errorCode: code });
export { ok, fail };

const entity = (total: number, active: number, newInPeriod = 0) => ({ total, active, inactive: total - active, newInPeriod });

export const dashboard: Dashboard = {
  filters: { fromUtc: '2026-11-24T00:00:00Z', toUtc: '2026-12-08T00:00:00Z', environment: 'Prod', client: null, application: null },
  asOfUtc: '2026-12-07T15:30:12Z',
  kpis: {
    applications: entity(3, 3),
    agents: entity(36, 36, 1),
    clients: entity(74, 67, 1),
    useCases: entity(7, 4),
    automationSuccessRate: 0.9991,
    transactionVolume: 616_110,
    totalTokens: 17_520_000_000,
    inputTokens: 11_590_000_000,
    outputTokens: 5_930_000_000,
    tokenOutputRatio: 0.3384,
  },
  daily: [
    { date: '2026-11-24', transactions: 600, businessFailures: 1, inputTokens: 100, outputTokens: 50, automationSuccessRate: 0.998 },
    { date: '2026-11-25', transactions: 0, businessFailures: 0, inputTokens: 0, outputTokens: 0, automationSuccessRate: null },
    { date: '2026-11-26', transactions: 500, businessFailures: 0, inputTokens: 80, outputTokens: 40, automationSuccessRate: 1 },
  ],
  byApplication: [{ application: 'IntakeApp', transactions: 430_000 }, { application: 'AppHelpDesk', transactions: 170_000 }],
  topClients: [
    { client: 'Northwind', totalTokens: 4_998_035_050, inputTokens: 2_745_541_815, outputTokens: 2_252_493_431, transactionVolume: 136_801, avgTokensPerTransaction: 36_535 },
    { client: 'Fabrikam', totalTokens: 2_642_187_680, inputTokens: 1_788_153_566, outputTokens: 854_034_123, transactionVolume: 60_184, avgTokensPerTransaction: 47_225 },
  ],
  activeClientsByApplication: [{ application: 'IntakeApp', activeClients: 19, activeAgents: 10, transactionVolume: 427_214, totalTokens: 14_174_109_860, inputTokens: 8_378_684_682, outputTokens: 5_795_425_178, avgTokensPerTransaction: 33_178 }],
};

export const options: FilterOptions = { environments: ['Prod', 'Dev'], clients: ['Northwind', 'Fabrikam'], applications: ['IntakeApp', 'AppHelpDesk'], dataMinUtc: '2026-11-20T00:42:48Z', dataMaxUtc: '2026-11-30T23:59:56Z' };

export const supportOptions: SupportFilterOptions = {
  environments: ['Prod'],
  applications: ['ExceptionTriage'],
  clients: ['Contoso Ltd'],
  useCases: ['ExceptionTriageLogger'],
  agents: ['Review Agent', 'Summary Agent'],
  models: ['gpt-4.1'],
  failureTypes: ['BusinessFailure', 'ConnectionError'],
  dataMinUtc: '2026-11-20T00:42:48Z',
  dataMaxUtc: '2026-11-30T23:59:56Z',
};

const kpi = (tx: number, failures: number) => ({ transactions: tx, agentCalls: tx * 2, inputTokens: tx * 100, outputTokens: tx * 10, totalTokens: tx * 110, failures, avgHandlingSeconds: 120.5, p95HandlingSeconds: 270.7 });
const group = (dim: string, name: string, period: string, tx: number, failures: number) => ({
  dim,
  name,
  period,
  transactions: tx,
  agentCalls: tx * 2,
  inputTokens: tx * 100,
  outputTokens: tx * 10,
  totalTokens: tx * 110,
  failures,
  failuresFirstHalf: failures,
  failuresSecondHalf: 0,
  avgHandlingSeconds: 100,
  p95HandlingSeconds: 250,
  topReason: failures ? 'BusinessFailure' : '',
  estCostUsd: 1.5,
});

export const supportOverview: SupportOverview = {
  filters: { fromUtc: '2026-11-24T00:00:00Z', toUtc: '2026-11-26T00:00:00Z', environment: 'Prod', application: null, client: null, useCase: null, agent: null, model: null, failureType: null, excludeWeekends: false, viewBy: 'global' },
  asOfUtc: '2026-12-07T15:30:12Z',
  previousFromUtc: '2026-11-22T00:00:00Z',
  bucketSeconds: 3600,
  current: kpi(1380, 12),
  previous: kpi(1420, 10),
  series: [
    { name: 'ExceptionTriage', bucket: '2026-11-24T00:00:00Z', transactions: 30, agentCalls: 60, inputTokens: 3000, outputTokens: 300, totalTokens: 3300, failures: 1, avgTokensPerTransaction: 110, p95HandlingSeconds: 250 },
    { name: 'ExceptionTriage', bucket: '2026-11-24T02:00:00Z', transactions: 10, agentCalls: 20, inputTokens: 1000, outputTokens: 100, totalTokens: 1100, failures: 0, avgTokensPerTransaction: 110, p95HandlingSeconds: 90 },
  ],
  groups: [
    group('app', 'ExceptionTriage', 'cur', 1380, 12),
    group('app', 'ExceptionTriage', 'prev', 1420, 10),
    group('client', 'Contoso Ltd', 'cur', 1380, 12),
    group('use_case', 'ExceptionTriageLogger', 'cur', 1380, 12),
    group('agent', 'Review Agent', 'cur', 300, 4),
    group('agent', 'Summary Agent', 'cur', 200, 0),
    group('model', 'gpt-4.1', 'cur', 400, 2),
  ],
  timeStats: [
    { grain: 'day', key: '2026-11-24', transactions: 700, failures: 7, p95HandlingSeconds: 280 },
    { grain: 'day', key: '2026-11-25', transactions: 680, failures: 5, p95HandlingSeconds: 260 },
    { grain: 'hour', key: '3', transactions: 90, failures: 1, p95HandlingSeconds: 200 },
  ],
  failureTypes: [{ name: 'BusinessFailure', count: 11 }, { name: 'ConnectionError', count: 1 }],
  cost: { inputUsdPerMillion: 2, outputUsdPerMillion: 8 },
};

export const transactionPage: TransactionPage = {
  total: 2,
  failed: 1,
  page: 1,
  pageSize: 25,
  rows: [
    { transactionId: '9d2e41b7-6c35-4f08-a1d9-5b7e3c80f2a4', appUniqueId: '1000000001', startedAt: '2026-11-30T23:17:27Z', app: 'ExceptionTriage', client: 'Contoso Ltd', useCase: 'ExceptionTriageLogger', agent: 'Review Agent', model: 'gpt-4.1', agentCalls: 4, status: 'FAILED', failureType: 'BusinessFailure', totalTokens: 1842, durationSeconds: 20.65, spansError: 3, spansTotal: 29 },
    { transactionId: 'c8a05f3e-2d71-4b96-8e14-6f9a0d3b7c52', appUniqueId: '', startedAt: '2026-11-30T23:56:51Z', app: 'ExceptionTriage', client: 'Contoso Ltd', useCase: 'ExceptionTriageLogger', agent: '', model: '', agentCalls: 0, status: 'SUCCESS', failureType: '', totalTokens: 0, durationSeconds: 43.21, spansError: 0, spansTotal: 4 },
  ],
};

export const trace: Trace = {
  summary: { transactionId: '9d2e41b7-6c35-4f08-a1d9-5b7e3c80f2a4', appUniqueId: '1000000001', startedAt: '2026-11-30T23:17:27Z', day: '2026-11-30', durationSeconds: 20.65, spans: 3, failedSpans: 1, failed: true, failureType: 'BusinessFailure', app: 'ExceptionTriage', client: 'Contoso Ltd', useCase: 'ExceptionTriageLogger', environment: 'Prod', agentCalls: 4, agents: 2, models: 1, inputTokens: 1500, outputTokens: 342, totalTokens: 1842 },
  checks: [
    { check: 'Path', severity: 'No baseline', actual: '-', expected: '-', variance: '-', details: '2 agents · 4 calls' },
    { check: 'Latency', severity: 'Normal', actual: '20.65 s', expected: 'P95 4.51 min · Avg 2.06 min · Max 3.07 hr', variance: '-4.00 min', details: 'Handling time vs the 28-day P95 of the same application' },
  ],
  spans: [
    { spanOrder: 1, spanId: 's1', parentSpanId: '', depth: 0, name: 'ExceptionDetectionProcess', spanKind: 'Root', clock: '21:15:59.331', success: true, errorType: '', errorMessage: '', durationMs: 20647, depType: 'InProc', agent: '', model: '', inputTokens: 0, outputTokens: 0, totalTokens: 0, raw: '{"span_id":"s1"}' },
    { spanOrder: 2, spanId: 's2', parentSpanId: 's1', depth: 1, name: 'ReviewStep', spanKind: 'Agent', clock: '21:16:01.335', success: false, errorType: 'BusinessFailure', errorMessage: 'Failed review check for URN 1000000001. Error: \'user_action\'', durationMs: 678, depType: 'InProc', agent: 'Review Agent', model: '', inputTokens: 0, outputTokens: 0, totalTokens: 0, raw: '{"span_id":"s2","agent_request_id":"1000000001","success":false,"nested":{"transaction_status":"error","items":[1,true,null]}}' },
    { spanOrder: 3, spanId: 's3', parentSpanId: 's2', depth: 2, name: 'chat gpt-4.1', spanKind: 'LLM', clock: '21:16:01.400', success: true, errorType: '', errorMessage: '', durationMs: 253, depType: 'GenAI | openai', agent: '', model: 'gpt-4.1', inputTokens: 1500, outputTokens: 342, totalTokens: 1842, raw: '{"span_id":"s3"}' },
  ],
  truncated: false,
};

export function fakeBackend(over: Partial<Backend> = {}): Backend {
  return {
    dashboard: async () => ok(dashboard),
    filterOptions: async () => ok(options),
    supportFilterOptions: async () => ok(supportOptions),
    supportOverview: async () => ok(supportOverview),
    supportTransactions: async () => ok(transactionPage),
    supportTrace: async () => ok(trace),
    ...over,
  };
}
