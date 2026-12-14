export const PAGES = ['executive', 'transactions', 'tokens', 'failures', 'latency', 'explorer', 'trace'] as const;
export type Page = (typeof PAGES)[number];

export const PAGE_LABELS: Record<Page, string> = {
  executive: 'Executive',
  transactions: 'Transactions',
  tokens: 'Tokens',
  failures: 'Failures',
  latency: 'Latency',
  explorer: 'Transaction Explorer',
  trace: 'Trace / DAG',
};

export type StatusFilter = 'all' | 'ok' | 'technical' | 'business' | 'both';

export type RouteState = {
  page: Page;
  fromUtc: string;
  toUtc: string;
  agent: string | undefined;
  tx: string | undefined;
  search: string;
  status: StatusFilter;
  offset: number;
  traceOffset: number;
  ask: boolean;
};

/** Default window: the full period covered by the source table (UTC). */
export const DEFAULT_RANGE = { fromUtc: '2026-11-20T00:00:00Z', toUtc: '2026-12-01T00:00:00Z' } as const;

const STATUSES: readonly StatusFilter[] = ['all', 'ok', 'technical', 'business', 'both'];

export function defaultRoute(): RouteState {
  return { page: 'executive', ...DEFAULT_RANGE, agent: undefined, tx: undefined, search: '', status: 'all', offset: 0, traceOffset: 0, ask: false };
}

const int = (v: string | null): number => {
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 && n <= 100_000 ? n : 0;
};

const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const AGENT = /^[A-Za-z0-9][A-Za-z0-9 _.\-]{0,79}$/;

export function parseHash(hash: string): RouteState {
  const base = defaultRoute();
  const body = hash.replace(/^#\/?/, '');
  const [pathPart = '', query = ''] = body.split('?');
  const params = new URLSearchParams(query);
  const page = PAGES.find((p) => p === pathPart) ?? base.page;
  // Each field is validated on its own so a reversed range keeps the user's input (the filter bar flags it and
  // the server rejects it) instead of silently resetting everything.
  const from = params.get('from');
  const to = params.get('to');
  const agent = params.get('agent');
  const txRaw = params.get('tx');
  const status = params.get('status');
  const search = params.get('q') ?? '';
  return {
    page,
    fromUtc: from && ISO_UTC.test(from) ? from : base.fromUtc,
    toUtc: to && ISO_UTC.test(to) ? to : base.toUtc,
    agent: agent && AGENT.test(agent) ? agent : undefined,
    tx: txRaw && /^[0-9a-fA-F-]{36}$/.test(txRaw) ? txRaw.toLowerCase() : undefined,
    search: /^[0-9a-fA-F-]{0,36}$/.test(search) ? search : '',
    status: STATUSES.find((s) => s === status) ?? 'all',
    offset: int(params.get('offset')),
    traceOffset: int(params.get('span')),
    ask: params.get('ask') === '1',
  };
}

export function buildHash(r: RouteState): string {
  const p = new URLSearchParams();
  p.set('from', r.fromUtc);
  p.set('to', r.toUtc);
  if (r.agent) p.set('agent', r.agent);
  if (r.tx) p.set('tx', r.tx);
  if (r.search) p.set('q', r.search);
  if (r.status !== 'all') p.set('status', r.status);
  if (r.offset) p.set('offset', String(r.offset));
  if (r.traceOffset) p.set('span', String(r.traceOffset));
  if (r.ask) p.set('ask', '1');
  return `#/${r.page}?${p.toString()}`;
}

export const toDateInput = (iso: string): string => iso.slice(0, 10);

/** Start of the picked UTC day. */
export const dayStart = (date: string): string | null => (/^\d{4}-\d{2}-\d{2}$/.test(date) ? `${date}T00:00:00Z` : null);

/** Exclusive upper bound for an inclusive end date: the start of the following UTC day. */
export function dayAfter(date: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const next = new Date(`${date}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return `${next.toISOString().slice(0, 10)}T00:00:00Z`;
}

/** Inclusive end date shown in the picker for an exclusive upper bound. */
export function inclusiveEndDate(toUtc: string): string {
  const d = new Date(toUtc);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}
