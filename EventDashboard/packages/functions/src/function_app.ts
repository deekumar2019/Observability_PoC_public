import { UserDataFunctions, AudienceType, type RayfinContext } from '@microsoft/fabric-user-data-functions';
import { buildDashboard, buildFilterOptions } from './operations.js';
import { buildSupportFilterOptions, buildSupportOverview, buildTransactions, buildTrace, pricing } from './support_operations.js';
import { kustoConfig, makeQuery, type Query, type KustoConfig } from './kusto.js';

const udf = new UserDataFunctions();

type FiltersInput = { fromUtc: string; toUtc: string; environment?: string | null; client?: string | null; application?: string | null };
type SupportFiltersInput = {
  fromUtc: string;
  toUtc: string;
  environment?: string | null;
  application?: string | null;
  client?: string | null;
  useCase?: string | null;
  agent?: string | null;
  model?: string | null;
  failureType?: string | null;
  excludeWeekends?: boolean;
  viewBy?: string;
};
type TransactionsInput = {
  filters: SupportFiltersInput;
  page?: number;
  pageSize?: number;
  search?: string;
  status?: string;
  drillDim?: string;
  drillName?: string;
  sort?: string;
  direction?: string;
};
type Payload = { ok: boolean; payloadJson: string | null; errorCode: string | null };

const fail = (code: string): Payload => ({ ok: false, payloadJson: null, errorCode: code });
const pack = (r: { ok: true; data: unknown } | { ok: false; code: string }): Payload => (r.ok ? { ok: true, payloadJson: JSON.stringify(r.data), errorCode: null } : fail(r.code));

/**
 * Runs `work` with an Eventhouse query bound to the function's token. Every function requires a signed-in Rayfin user.
 * The Eventhouse accepts the app identity's built-in Sql-audience token (https://database.windows.net); a custom Kusto
 * audience is rejected by the platform (GenericConnectionCustomAudienceRequiresItemIdentity). The token never leaves the function.
 */
async function withQuery(userId: string | undefined, readToken: () => string, work: (query: Query, cfg: KustoConfig) => Promise<Payload>): Promise<Payload> {
  if (!userId) return fail('unauthenticated');
  let token: string;
  try {
    token = readToken();
  } catch {
    return fail('token_unavailable');
  }
  if (!token) return fail('token_unavailable');
  try {
    const cfg = kustoConfig();
    return await work(makeQuery(cfg, token), cfg);
  } catch (e) {
    return fail(`internal:${e instanceof Error ? e.name : 'unknown'}`.slice(0, 60));
  }
}

udf.func(
  'getDashboard',
  async (ctx: RayfinContext<Record<string, any>, AudienceType.Sql>, filters: FiltersInput): Promise<Payload> =>
    withQuery(ctx.user?.id, () => ctx.Tokens.Sql, async (query, cfg) => pack(await buildDashboard(query, cfg, filters))),
  []
);

udf.func(
  'getFilterOptions',
  async (ctx: RayfinContext<Record<string, any>, AudienceType.Sql>): Promise<Payload> =>
    withQuery(ctx.user?.id, () => ctx.Tokens.Sql, async (query, cfg) => pack(await buildFilterOptions(query, cfg))),
  []
);

udf.func(
  'getSupportFilterOptions',
  async (ctx: RayfinContext<Record<string, any>, AudienceType.Sql>): Promise<Payload> =>
    withQuery(ctx.user?.id, () => ctx.Tokens.Sql, async (query, cfg) => pack(await buildSupportFilterOptions(query, cfg))),
  []
);

udf.func(
  'getSupportOverview',
  async (ctx: RayfinContext<Record<string, any>, AudienceType.Sql>, filters: SupportFiltersInput): Promise<Payload> =>
    withQuery(ctx.user?.id, () => ctx.Tokens.Sql, async (query, cfg) => pack(await buildSupportOverview(query, cfg, filters, pricing()))),
  []
);

udf.func(
  'getSupportTransactions',
  async (ctx: RayfinContext<Record<string, any>, AudienceType.Sql>, request: TransactionsInput): Promise<Payload> =>
    withQuery(ctx.user?.id, () => ctx.Tokens.Sql, async (query, cfg) => pack(await buildTransactions(query, cfg, request))),
  []
);

udf.func(
  'getSupportTrace',
  async (ctx: RayfinContext<Record<string, any>, AudienceType.Sql>, transactionId: string): Promise<Payload> =>
    withQuery(ctx.user?.id, () => ctx.Tokens.Sql, async (query, cfg) => pack(await buildTrace(query, cfg, { transactionId }))),
  []
);
