import type { ContractKey, ContractPayload, TracePayload, TransactionsPayload } from './contracts.js';

type Kpis = ContractPayload<'kpis'>['data'];
const sum = <T>(rows: readonly T[], f: (r: T) => number): number => rows.reduce((a, r) => a + f(r), 0);
const mismatch = (what: string, got: number, want: number): string | null => (got === want ? null : `${what} is ${got} but the kpis contract says ${want}`);
const first = (...checks: (string | null)[]): string | null => checks.find((c) => c !== null) ?? null;

/** The KPI contract must agree with itself before it can serve as the reference for the others. */
export function checkKpis(k: Kpis): string | null {
  const rate = (n: number, d: number) => (d === 0 ? 0 : n / d);
  return first(
    k.inputTokens + k.outputTokens === k.totalTokens ? null : 'inputTokens + outputTokens must equal totalTokens',
    k.businessFailureTransactions <= k.totalTransactions ? null : 'businessFailureTransactions exceeds totalTransactions',
    k.technicalFailureTransactions <= k.totalTransactions ? null : 'technicalFailureTransactions exceeds totalTransactions',
    k.transactionsWithAgentCalls <= k.totalTransactions ? null : 'transactionsWithAgentCalls exceeds totalTransactions',
    k.technicalFailureTransactions <= k.failedSpans ? null : 'technicalFailureTransactions exceeds failedSpans',
    Math.abs(k.automationSuccessRate - (1 - rate(k.businessFailureTransactions, k.totalTransactions))) <= 0.0006 ? null : 'automationSuccessRate does not match 1 - businessFailureTransactions / totalTransactions',
    Math.abs(k.technicalErrorRate - rate(k.technicalFailureTransactions, k.totalTransactions)) <= 0.0006 ? null : 'technicalErrorRate does not match technicalFailureTransactions / totalTransactions',
    k.p50HandlingMs <= k.p95HandlingMs && k.p95HandlingMs <= k.p99HandlingMs ? null : 'handling percentiles must satisfy P50 <= P95 <= P99'
  );
}

/** Cross-checks one contract against the KPI contract for the same filters. Returns a problem description or null. */
export function checkAgainstKpis(key: ContractKey, data: unknown, k: Kpis): string | null {
  switch (key) {
    case 'kpis':
      return checkKpis(k);
    case 'volumeDaily': {
      const r = (data as ContractPayload<'volumeDaily'>).data;
      return first(
        mismatch('sum of transactions', sum(r, (x) => x.transactions), k.totalTransactions),
        mismatch('sum of businessFailures', sum(r, (x) => x.businessFailures), k.businessFailureTransactions),
        mismatch('sum of technicalFailures', sum(r, (x) => x.technicalFailures), k.technicalFailureTransactions),
        mismatch('sum of agentCalls', sum(r, (x) => x.agentCalls), k.agentCalls)
      );
    }
    case 'tokensDaily': {
      const r = (data as ContractPayload<'tokensDaily'>).data;
      return first(
        mismatch('sum of totalTokens', sum(r, (x) => x.totalTokens), k.totalTokens),
        mismatch('sum of inputTokens', sum(r, (x) => x.inputTokens), k.inputTokens),
        mismatch('sum of outputTokens', sum(r, (x) => x.outputTokens), k.outputTokens),
        mismatch('sum of llmCalls', sum(r, (x) => x.llmCalls), k.llmCalls)
      );
    }
    case 'tokensByModel': {
      const r = (data as ContractPayload<'tokensByModel'>).data;
      return first(mismatch('sum of totalTokens', sum(r, (x) => x.totalTokens), k.totalTokens), mismatch('sum of llmCalls', sum(r, (x) => x.llmCalls), k.llmCalls));
    }
    case 'agents': {
      const r = (data as ContractPayload<'agents'>).data;
      if (k.agentCalls > 0 && r.length === 0) return 'agents is empty although the kpis contract reports agent calls';
      if (r.some((x) => x.transactions > k.transactionsWithAgentCalls)) return 'an agent has more transactions than transactionsWithAgentCalls';
      return sum(r, (x) => x.agentCalls) <= k.agentCalls ? null : 'sum of agentCalls exceeds kpis agentCalls';
    }
    case 'failureTypes': {
      const r = (data as ContractPayload<'failureTypes'>).data;
      if (k.businessFailureTransactions > 0 && r.length === 0) return 'failureTypes is empty although the kpis contract reports business failures';
      if (r.some((x) => x.failedTransactions > k.totalTransactions)) return 'a failure category exceeds totalTransactions';
      const business = r.filter((x) => x.errorType === 'BusinessFailure');
      if (business.some((x) => x.failedTransactions > k.businessFailureTransactions)) return 'a BusinessFailure row exceeds businessFailureTransactions';
      // Every business-failed transaction carries at least one message, so when the list is not truncated the rows must cover them all.
      if (r.length < 10 && sum(business, (x) => x.failedTransactions) < k.businessFailureTransactions) return 'BusinessFailure rows cover fewer transactions than businessFailureTransactions';
      return null;
    }
    case 'failureDetails': {
      const r = (data as ContractPayload<'failureDetails'>).data;
      const failing = k.businessFailureTransactions + k.technicalFailureTransactions;
      if (failing > 0 && r.length === 0) return 'failureDetails is empty although the kpis contract reports failures';
      if (failing === 0 && r.length > 0) return 'failureDetails has rows although the kpis contract reports no failures';
      return r.length <= Math.min(25, failing) ? null : 'failureDetails has more rows than failed transactions';
    }
    case 'latencyDaily': {
      const r = (data as ContractPayload<'latencyDaily'>).data;
      return first(mismatch('sum of transactions', sum(r, (x) => x.transactions), k.totalTransactions), r.some((x) => !(x.p50Ms <= x.p95Ms && x.p95Ms <= x.p99Ms)) ? 'daily percentiles must satisfy P50 <= P95 <= P99' : null);
    }
    case 'latencyOperations': {
      const r = (data as ContractPayload<'latencyOperations'>).data;
      return r.some((x) => !(x.p50Ms <= x.p95Ms && x.p95Ms <= x.maxMs)) ? 'operation latencies must satisfy P50 <= P95 <= max' : null;
    }
    case 'tokenHeavy': {
      const r = (data as ContractPayload<'tokenHeavy'>).data;
      if (k.llmCalls > 0 && r.length === 0) return 'tokenHeavy is empty although the kpis contract reports LLM calls';
      if (r.some((x) => x.totalTokens > k.totalTokens)) return 'a transaction has more tokens than the total';
      return r.every((x, i) => i === 0 || (r[i - 1] as { totalTokens: number }).totalTokens >= x.totalTokens) ? null : 'tokenHeavy must be sorted by totalTokens descending';
    }
    case 'telemetryGaps': {
      const g = (data as ContractPayload<'telemetryGaps'>).data;
      return first(
        mismatch('llmSpans', g.llmSpans, k.llmCalls),
        mismatch('agentSpans', g.agentSpans, k.agentCalls),
        mismatch('transactionsWithoutAgentCall', g.transactionsWithoutAgentCall, k.totalTransactions - k.transactionsWithAgentCalls),
        g.llmSpansWithoutTokens <= g.llmSpans ? null : 'llmSpansWithoutTokens exceeds llmSpans'
      );
    }
    case 'appSummary': {
      const r = (data as ContractPayload<'appSummary'>).data;
      return first(
        mismatch('sum of transactions', sum(r, (x) => x.transactions), k.totalTransactions),
        mismatch('sum of businessFailures', sum(r, (x) => x.businessFailures), k.businessFailureTransactions),
        mismatch('sum of technicalFailures', sum(r, (x) => x.technicalFailures), k.technicalFailureTransactions),
        mismatch('sum of totalTokens', sum(r, (x) => x.totalTokens), k.totalTokens)
      );
    }
  }
}

export function checkTransactions(d: TransactionsPayload, offset: number, pageSize: number): string | null {
  return first(
    d.data.offset === offset ? null : 'offset does not match the request',
    d.data.rows.length <= pageSize ? null : 'too many rows',
    d.data.rows.length <= d.data.totalMatching ? null : 'rows exceed totalMatching',
    offset >= d.data.totalMatching && d.data.rows.length > 0 ? 'rows returned beyond totalMatching' : null,
    d.data.rows.every((x, i, a) => i === 0 || (a[i - 1] as { startTime: string }).startTime >= x.startTime) ? null : 'rows must be ordered by startTime descending'
  );
}

export function checkTrace(d: TracePayload, transactionId: string, offset: number, pageSize: number): string | null {
  const s = d.data.spans;
  const expected = Math.max(0, Math.min(pageSize, d.data.totalSpans - offset));
  return first(
    d.data.transactionId.toLowerCase() === transactionId.toLowerCase() ? null : 'transactionId does not match the request',
    d.data.offset === offset ? null : 'offset does not match the request',
    s.length === expected ? null : `expected ${expected} spans on this page but got ${s.length}`,
    s.every((x, i) => i === 0 || (s[i - 1] as { order: number }).order < x.order) ? null : 'spans must be ordered by span order ascending',
    d.data.summary.errorSpans >= s.filter((x) => !x.success).length ? null : 'errorSpans is smaller than the failed spans listed'
  );
}
