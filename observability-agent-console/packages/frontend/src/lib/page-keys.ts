import type { ContractKey } from '@rayfin-app/functions/contracts';
import type { Page } from '@/lib/route';

/** Contracts each view renders; used by the pages to request data and by Refresh to re-request only the current view. */
export const PAGE_KEYS: Record<Exclude<Page, 'explorer' | 'trace'>, readonly ContractKey[]> = {
  executive: ['kpis', 'volumeDaily', 'tokensDaily', 'agents', 'appSummary'],
  transactions: ['kpis', 'volumeDaily', 'agents', 'telemetryGaps', 'failureDetails'],
  tokens: ['kpis', 'tokensDaily', 'tokensByModel', 'tokenHeavy'],
  failures: ['kpis', 'volumeDaily', 'failureTypes', 'failureDetails', 'appSummary'],
  latency: ['kpis', 'latencyDaily', 'latencyOperations'],
};
