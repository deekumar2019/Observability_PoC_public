import {
  AudienceType,
  UserDataFunctions,
  type RayfinContext,
} from '@microsoft/fabric-user-data-functions';
import { makeAsk } from './agent.js';
import {
  askObservabilityOp,
  getDashboardSnapshotOp,
  getTraceOp,
  getTransactionsOp,
  refreshDashboardSnapshotsOp,
  type ChatResult,
  type SnapshotResult,
} from './operations.js';

const udf = new UserDataFunctions();

type FiltersInput = { fromUtc: string; toUtc: string; agent?: string };
type TransactionQueryInput = { offset: number; search?: string; status?: 'all' | 'ok' | 'technical' | 'business' | 'both' };

const unauthenticated = (key: string): SnapshotResult => ({ key, status: 'error', asOfUtc: null, payloadJson: null, errorCode: 'unauthenticated' });

// Every function requires a signed-in Rayfin user; the Fabric token never leaves the server.
udf.func(
  'refreshDashboardSnapshots',
  async (
    ctx: RayfinContext<Record<string, any>, AudienceType.Fabric>,
    filters: FiltersInput,
    keys: string[]
  ): Promise<SnapshotResult[]> => {
    if (!ctx.user?.id) return [unauthenticated('refresh')];
    return refreshDashboardSnapshotsOp(makeAsk(ctx.Tokens.Fabric), filters, keys);
  },
  []
);

udf.func(
  'getDashboardSnapshot',
  (ctx: RayfinContext<Record<string, any>>, key: string, filters: FiltersInput): SnapshotResult => {
    if (!ctx.user?.id) return unauthenticated(key);
    return getDashboardSnapshotOp(key, filters);
  },
  []
);

udf.func(
  'getTransactions',
  async (
    ctx: RayfinContext<Record<string, any>, AudienceType.Fabric>,
    filters: FiltersInput,
    query: TransactionQueryInput
  ): Promise<SnapshotResult> => {
    if (!ctx.user?.id) return unauthenticated('transactions');
    return getTransactionsOp(makeAsk(ctx.Tokens.Fabric), filters, query);
  },
  []
);

udf.func(
  'getTrace',
  async (
    ctx: RayfinContext<Record<string, any>, AudienceType.Fabric>,
    transactionId: string,
    offset: number,
    filters: FiltersInput
  ): Promise<SnapshotResult> => {
    if (!ctx.user?.id) return unauthenticated('trace');
    return getTraceOp(makeAsk(ctx.Tokens.Fabric), transactionId, offset, filters);
  },
  []
);

udf.func(
  'askObservability',
  async (
    ctx: RayfinContext<Record<string, any>, AudienceType.Fabric>,
    question: string,
    filters: FiltersInput
  ): Promise<ChatResult> => {
    if (!ctx.user?.id) return { answer: '', asOfUtc: new Date().toISOString(), errorCode: 'unauthenticated' };
    return askObservabilityOp(makeAsk(ctx.Tokens.Fabric), question, filters);
  },
  []
);
