import type { z } from 'zod';
import {
  contractSchemas,
  traceSchema,
  transactionsSchema,
  type ContractKey,
} from '@rayfin-app/functions/contracts';
import type { AppFunctionsSchema } from '@rayfin-app/functions/types';
import { getRayfinClient } from '@/lib/rayfin-client';

export type Filters = { fromUtc: string; toUtc: string; agent?: string };
export type SnapshotResult = AppFunctionsSchema['getDashboardSnapshot']['output'];
export type ChatResult = AppFunctionsSchema['askObservability']['output'];
export type TransactionQuery = AppFunctionsSchema['getTransactions']['input']['query'];

export interface Backend {
  refresh(filters: Filters, keys: ContractKey[]): Promise<SnapshotResult[]>;
  transactions(filters: Filters, query: TransactionQuery): Promise<SnapshotResult>;
  trace(transactionId: string, offset: number, filters: Filters): Promise<SnapshotResult>;
  ask(question: string, filters: Filters): Promise<ChatResult>;
}

// The Data Agent can take minutes; the Fabric UDF host aborts at 250 s, so every call uses that ceiling.
const OPTIONS = { timeoutMs: 250_000 } as const;

export const liveBackend: Backend = {
  async refresh(filters, keys) {
    const c = await getRayfinClient();
    return c.functions.refreshDashboardSnapshots.invoke({ filters, keys }, OPTIONS);
  },
  async transactions(filters, query) {
    const c = await getRayfinClient();
    return c.functions.getTransactions.invoke({ filters, query }, OPTIONS);
  },
  async trace(transactionId, offset, filters) {
    const c = await getRayfinClient();
    return c.functions.getTrace.invoke({ transactionId, offset, filters }, OPTIONS);
  },
  async ask(question, filters) {
    const c = await getRayfinClient();
    return c.functions.askObservability.invoke({ question, filters }, OPTIONS);
  },
};

export type Parsed<T> =
  | { ok: true; data: T; asOfUtc: string; stale: boolean; code: string | null }
  | { ok: false; code: string };

/** Only schema-validated structured payloads reach charts and tables. */
export function parseSnapshot<S extends z.ZodType>(schema: S, r: SnapshotResult): Parsed<z.infer<S>> {
  if (!r.payloadJson || !r.asOfUtc) return { ok: false, code: r.errorCode ?? 'internal' };
  try {
    const parsed = schema.safeParse(JSON.parse(r.payloadJson));
    if (!parsed.success) return { ok: false, code: 'invalid_payload' };
    return { ok: true, data: parsed.data, asOfUtc: r.asOfUtc, stale: r.status === 'stale', code: r.errorCode };
  } catch {
    return { ok: false, code: 'invalid_payload' };
  }
}

function unwrap<T extends { data: unknown }>(p: Parsed<T>): Parsed<T['data']> {
  return p.ok ? { ...p, data: p.data.data } : p;
}

export const parseContract = <K extends ContractKey>(key: K, r: SnapshotResult): Parsed<{ data: unknown }> => parseSnapshot(contractSchemas[key] as z.ZodType<{ data: unknown }>, r);
export const parseTransactions = (r: SnapshotResult) => unwrap(parseSnapshot(transactionsSchema, r));
export const parseTrace = (r: SnapshotResult) => unwrap(parseSnapshot(traceSchema, r));

export function codeFromThrown(e: unknown): string {
  const status = (e as { status?: number } | null)?.status;
  return status === 401 || status === 403 ? 'unauthenticated' : 'unavailable';
}
