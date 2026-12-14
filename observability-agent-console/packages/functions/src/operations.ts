import { z } from 'zod';
import {
  CONTRACT_KEYS,
  MAX_QUESTION_CHARS,
  PAGE_SIZE,
  TRACE_PAGE_SIZE,
  contractSchemas,
  filtersSchema,
  traceSchema,
  transactionIdSchema,
  transactionQuerySchema,
  transactionsSchema,
  type ContractKey,
  type ContractPayload,
  type Filters,
} from './contracts.js';
import { AgentError } from './mcp.js';
import { askContract, type Ask } from './agent.js';
import { cacheKey, getSnapshot, mapLimit, putSnapshot } from './cache.js';
import { checkAgainstKpis, checkKpis, checkTrace, checkTransactions } from './consistency.js';
import { contractHeader, contractKql, traceHeader, traceKql, transactionsHeader, transactionsKql } from './kql.js';

type Kpis = ContractPayload<'kpis'>['data'];

export type SnapshotStatus = 'fresh' | 'cached' | 'stale' | 'missing' | 'error';
export type SnapshotResult = {
  key: string;
  status: SnapshotStatus;
  asOfUtc: string | null;
  payloadJson: string | null;
  errorCode: string | null;
};
export type ChatResult = { answer: string; asOfUtc: string; errorCode: string | null };

const MAX_REFRESH_CONCURRENCY = 3;
const MAX_ANSWER_CHARS = 4000;
const keySchema = z.enum(CONTRACT_KEYS);

export function errorCodeOf(e: unknown): string {
  if (e instanceof AgentError) return e.code;
  if (e instanceof z.ZodError) return 'invalid_input';
  return 'internal';
}

const result = (key: string, status: SnapshotStatus, snap?: { asOfUtc: string; payloadJson: string }, errorCode: string | null = null): SnapshotResult => ({
  key,
  status,
  asOfUtc: snap?.asOfUtc ?? null,
  payloadJson: snap?.payloadJson ?? null,
  errorCode,
});

export function getDashboardSnapshotOp(keyIn: string, filtersIn: unknown): SnapshotResult {
  const key = keySchema.safeParse(keyIn);
  const filters = filtersSchema.safeParse(filtersIn);
  if (!key.success || !filters.success) return result(keyIn, 'error', undefined, 'invalid_input');
  const snap = getSnapshot(cacheKey(key.data, filters.data));
  return snap ? result(key.data, 'cached', snap) : result(key.data, 'missing');
}

async function refreshOne(ask: Ask, key: ContractKey, filters: Filters, kpis: Kpis | null): Promise<SnapshotResult> {
  const ck = cacheKey(key, filters);
  try {
    const schema: z.ZodType<unknown> = contractSchemas[key];
    const check = (d: unknown): string | null => (key === 'kpis' ? checkKpis((d as ContractPayload<'kpis'>).data) : kpis ? checkAgainstKpis(key, d, kpis) : null);
    const data = await askContract(ask, contractKql(key, filters), schema, contractHeader(key, filters), check);
    return result(key, 'fresh', putSnapshot(ck, JSON.stringify(data)));
  } catch (e) {
    const last = getSnapshot(ck);
    return last ? result(key, 'stale', last, errorCodeOf(e)) : result(key, 'error', undefined, errorCodeOf(e));
  }
}

const kpisOf = (r: SnapshotResult): Kpis | null => {
  if (!r.payloadJson) return null;
  const p = contractSchemas.kpis.safeParse(JSON.parse(r.payloadJson));
  return p.success ? p.data.data : null;
};

/**
 * Refreshes the requested contracts with bounded concurrency; a failed refresh keeps the last good snapshot.
 * The KPI contract is the integrity reference: every other contract must agree with it (totals, sums, emptiness)
 * or it is retried once and then rejected, so an inconsistent Data Agent answer is never displayed.
 */
export async function refreshDashboardSnapshotsOp(ask: Ask, filtersIn: unknown, keysIn: unknown): Promise<SnapshotResult[]> {
  const filters = filtersSchema.safeParse(filtersIn);
  const keys = z.array(keySchema).min(1).max(CONTRACT_KEYS.length).safeParse(keysIn);
  if (!filters.success || !keys.success) return [result('invalid', 'error', undefined, 'invalid_input')];
  const unique = [...new Set(keys.data)];
  const f = filters.data;

  const kck = cacheKey('kpis', f);
  let kpisResult: SnapshotResult | null = null;
  if (unique.includes('kpis') || !getSnapshot(kck)) kpisResult = await refreshOne(ask, 'kpis', f, null);
  const ref: SnapshotResult | null = kpisResult ?? getDashboardSnapshotOp('kpis', f);
  const kpis = ref && ref.status !== 'error' && ref.status !== 'missing' ? kpisOf(ref) : null;

  const others = unique.filter((k) => k !== 'kpis');
  const refreshed = kpis ? await mapLimit(others, MAX_REFRESH_CONCURRENCY, (k) => refreshOne(ask, k, f, kpis)) : others.map((k) => result(k, 'error', undefined, kpisResult?.errorCode ?? 'bad_output'));
  const out: SnapshotResult[] = [];
  for (const k of unique) {
    if (k === 'kpis') out.push(kpisResult ?? (ref as SnapshotResult));
    else out.push(refreshed[others.indexOf(k)] as SnapshotResult);
  }
  return out;
}

export async function getTransactionsOp(ask: Ask, filtersIn: unknown, queryIn: unknown): Promise<SnapshotResult> {
  const filters = filtersSchema.safeParse(filtersIn);
  const query = transactionQuerySchema.safeParse(queryIn);
  if (!filters.success || !query.success) return result('transactions', 'error', undefined, 'invalid_input');
  try {
    const data = await askContract(ask, transactionsKql(filters.data, query.data), transactionsSchema, transactionsHeader(filters.data, query.data), (d) => checkTransactions(d, query.data.offset, PAGE_SIZE));
    return result('transactions', 'fresh', { asOfUtc: new Date().toISOString(), payloadJson: JSON.stringify(data) });
  } catch (e) {
    return result('transactions', 'error', undefined, errorCodeOf(e));
  }
}

export async function getTraceOp(ask: Ask, transactionIdIn: string, offsetIn: number, filtersIn: unknown): Promise<SnapshotResult> {
  const id = transactionIdSchema.safeParse(transactionIdIn);
  const offset = z.number().int().min(0).max(100_000).safeParse(offsetIn);
  const filters = filtersSchema.safeParse(filtersIn);
  if (!id.success || !offset.success || !filters.success) return result('trace', 'error', undefined, 'invalid_input');
  try {
    const tid = id.data.toLowerCase();
    const data = await askContract(ask, traceKql(tid, filters.data, offset.data), traceSchema, traceHeader(tid, offset.data), (d) => checkTrace(d, tid, offset.data, TRACE_PAGE_SIZE));
    return result('trace', 'fresh', { asOfUtc: new Date().toISOString(), payloadJson: JSON.stringify(data) });
  } catch (e) {
    return result('trace', 'error', undefined, errorCodeOf(e));
  }
}

export async function askObservabilityOp(ask: Ask, questionIn: string, filtersIn: unknown): Promise<ChatResult> {
  const now = new Date().toISOString();
  const question = z.string().trim().min(1).max(MAX_QUESTION_CHARS).safeParse(questionIn);
  const filters = filtersSchema.safeParse(filtersIn);
  if (!question.success || !filters.success) return { answer: '', asOfUtc: now, errorCode: 'invalid_input' };
  const scope = `Scope: UTC time range ${filters.data.fromUtc} to ${filters.data.toUtc}${filters.data.agent ? `, only transactions that invoked agent "${filters.data.agent}"` : ''}. Read-only. State the applied time range and filters. Do not guess causes.`;
  try {
    const answer = await ask(`${question.data}\n\n${scope}`);
    return { answer: answer.slice(0, MAX_ANSWER_CHARS), asOfUtc: now, errorCode: null };
  } catch (e) {
    return { answer: '', asOfUtc: now, errorCode: errorCodeOf(e) };
  }
}
