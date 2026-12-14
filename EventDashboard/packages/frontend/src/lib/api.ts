import {
  dashboardSchema,
  filterOptionsSchema,
  supportFilterOptionsSchema,
  supportOverviewSchema,
  traceSchema,
  transactionPageSchema,
  type Dashboard,
  type FilterOptions,
  type SupportFilterOptions,
  type SupportOverview,
  type Trace,
  type TransactionPage,
} from '@rayfin-app/functions/contracts';
import type { AppFunctionsSchema } from '@rayfin-app/functions/types';
import { getRayfinClient } from '@/lib/rayfin-client';

export type Filters = { fromUtc: string; toUtc: string; environment?: string | null; client?: string | null; application?: string | null };
export type Payload = AppFunctionsSchema['getDashboard']['output'];
export type SupportFiltersInput = AppFunctionsSchema['getSupportOverview']['input']['filters'];
export type TransactionsInput = AppFunctionsSchema['getSupportTransactions']['input']['request'];

export interface Backend {
  dashboard(filters: Filters): Promise<Payload>;
  filterOptions(): Promise<Payload>;
  supportFilterOptions(): Promise<Payload>;
  supportOverview(filters: SupportFiltersInput): Promise<Payload>;
  supportTransactions(request: TransactionsInput): Promise<Payload>;
  supportTrace(transactionId: string): Promise<Payload>;
}

// The Data function can run a while on a cold start; the Fabric UDF host aborts at 250 s.
const OPTIONS = { timeoutMs: 250_000 } as const;

/** Deployed path: Rayfin function -> Eventhouse. No Fabric/Kusto token ever reaches the browser. */
export const fabricBackend: Backend = {
  async dashboard(filters) {
    const c = await getRayfinClient();
    return c.functions.getDashboard.invoke({ filters }, OPTIONS);
  },
  async filterOptions() {
    const c = await getRayfinClient();
    return c.functions.getFilterOptions.invoke(undefined, OPTIONS);
  },
  async supportFilterOptions() {
    const c = await getRayfinClient();
    return c.functions.getSupportFilterOptions.invoke(undefined, OPTIONS);
  },
  async supportOverview(filters) {
    const c = await getRayfinClient();
    return c.functions.getSupportOverview.invoke({ filters }, OPTIONS);
  },
  async supportTransactions(request) {
    const c = await getRayfinClient();
    return c.functions.getSupportTransactions.invoke({ request }, OPTIONS);
  },
  async supportTrace(transactionId) {
    const c = await getRayfinClient();
    return c.functions.getSupportTrace.invoke({ transactionId }, OPTIONS);
  },
};

const fromHttp = async (res: Response): Promise<Payload> => {
  if (res.ok) return { ok: true, payloadJson: JSON.stringify(await res.json()), errorCode: null };
  const body = (await res.json().catch(() => null)) as { detail?: { code?: string } } | null;
  return { ok: false, payloadJson: null, errorCode: body?.detail?.code ?? (res.status === 503 ? 'unavailable' : 'invalid_input') };
};

/** Local development path (VITE_BACKEND=python): the Python service on 127.0.0.1:8000 via the Vite proxy. */
function supportQuery(f: SupportFiltersInput): URLSearchParams {
  const p = new URLSearchParams({ from: f.fromUtc, to: f.toUtc });
  const set = (k: string, v: string | null | undefined) => v && p.set(k, v);
  set('environment', f.environment);
  set('application', f.application);
  set('client', f.client);
  set('use_case', f.useCase);
  set('agent', f.agent);
  set('model', f.model);
  set('failure_type', f.failureType);
  if (f.excludeWeekends) p.set('exclude_weekends', 'true');
  if (f.viewBy) p.set('view_by', f.viewBy);
  return p;
}

export const pythonBackend: Backend = {
  async dashboard(f) {
    const p = new URLSearchParams({ from: f.fromUtc, to: f.toUtc });
    if (f.environment) p.set('environment', f.environment);
    if (f.client) p.set('client', f.client);
    if (f.application) p.set('application', f.application);
    return fromHttp(await fetch(`/api/dashboard?${p}`));
  },
  async filterOptions() {
    return fromHttp(await fetch('/api/filters'));
  },
  async supportFilterOptions() {
    return fromHttp(await fetch('/api/support/filters'));
  },
  async supportOverview(f) {
    return fromHttp(await fetch(`/api/support/overview?${supportQuery(f)}`));
  },
  async supportTransactions(r) {
    const p = supportQuery(r.filters);
    p.set('page', String(r.page ?? 1));
    p.set('page_size', String(r.pageSize ?? 25));
    if (r.search) p.set('search', r.search);
    if (r.status) p.set('status', r.status);
    if (r.drillDim) p.set('drill_dim', r.drillDim);
    if (r.drillName) p.set('drill_name', r.drillName);
    p.set('sort', r.sort ?? 'time');
    p.set('direction', r.direction ?? 'desc');
    return fromHttp(await fetch(`/api/support/transactions?${p}`));
  },
  async supportTrace(transactionId) {
    return fromHttp(await fetch(`/api/support/trace?${new URLSearchParams({ transaction_id: transactionId })}`));
  },
};

export const defaultBackend: Backend = import.meta.env.VITE_BACKEND === 'python' ? pythonBackend : fabricBackend;

export type Parsed<T> = { ok: true; data: T } | { ok: false; code: string };

function parse<T>(schema: { safeParse: (v: unknown) => { success: boolean; data?: T } }, p: Payload): Parsed<T> {
  if (!p.ok || !p.payloadJson) return { ok: false, code: p.errorCode ?? 'internal' };
  try {
    const r = schema.safeParse(JSON.parse(p.payloadJson));
    return r.success ? { ok: true, data: r.data as T } : { ok: false, code: 'invalid_payload' };
  } catch {
    return { ok: false, code: 'invalid_payload' };
  }
}

/** Only schema-validated payloads reach charts and tables. */
export const parseDashboard = (p: Payload): Parsed<Dashboard> => parse<Dashboard>(dashboardSchema, p);
export const parseFilterOptions = (p: Payload): Parsed<FilterOptions> => parse<FilterOptions>(filterOptionsSchema, p);
export const parseSupportFilterOptions = (p: Payload): Parsed<SupportFilterOptions> => parse<SupportFilterOptions>(supportFilterOptionsSchema, p);
export const parseSupportOverview = (p: Payload): Parsed<SupportOverview> => parse<SupportOverview>(supportOverviewSchema, p);
export const parseTransactions = (p: Payload): Parsed<TransactionPage> => parse<TransactionPage>(transactionPageSchema, p);
export const parseTrace = (p: Payload): Parsed<Trace> => parse<Trace>(traceSchema, p);

const MESSAGES: Record<string, string> = {
  unauthenticated: 'Please sign in again to continue.',
  unauthorized: 'The Eventhouse rejected the app identity. Check that the app owner can query the KQL database.',
  forbidden: 'The app identity does not have permission to read the Eventhouse.',
  throttled: 'The Eventhouse is busy. Try again shortly.',
  timeout: 'The Eventhouse query timed out.',
  unavailable: 'The Eventhouse is temporarily unavailable.',
  not_found: 'No transaction with that ID was found in the selected data.',
  invalid_transaction_id: 'Enter a valid transaction ID (a GUID).',
  invalid_view_by: 'That View By option is not supported.',
  token_unavailable: 'The platform did not issue an Eventhouse token to the function.',
  not_signed_in: 'The local service is not signed in to Azure (run az login).',
  invalid_input: 'The selected filters were rejected as invalid.',
  invalid_range: 'The start date must be before the end date.',
  range_too_large: 'Choose a range of at most 366 days.',
  invalid_filter: 'A filter value was rejected as invalid.',
  invalid_payload: 'The response failed validation, so it was not shown.',
  internal: 'Unexpected error.',
};
export const errorText = (code: string | null | undefined): string => {
  if (!code) return '';
  const [base = '', ...rest] = code.split(':');
  const text = MESSAGES[base] ?? MESSAGES['internal']!;
  return rest.length ? `${text} (diagnostic: ${rest.join(':')})` : text;
};
