import type { SupportFiltersInput } from '@/lib/api';

export const TABS = ['transactions', 'tokens', 'latency', 'failures', 'explorer', 'deepdive'] as const;
export type Tab = (typeof TABS)[number];
export const TAB_LABELS: Record<Tab, string> = { transactions: 'Transactions', tokens: 'Tokens', latency: 'Latency', failures: 'Failures', explorer: 'Explorer', deepdive: 'Deep Dive' };

export const RANGES = ['last2h', 'last24h', 'last7d', 'last14d', 'last30d', 'full', 'custom'] as const;
export type RangePreset = (typeof RANGES)[number];
export const RANGE_LABELS: Record<RangePreset, string> = {
  last2h: 'Last 2 hours',
  last24h: 'Last 24 hours',
  last7d: 'Last 7 days',
  last14d: 'Last 14 days',
  last30d: 'Last 30 days',
  full: 'Full data range',
  custom: 'Custom range',
};
const RANGE_MS: Partial<Record<RangePreset, number>> = { last2h: 2 * 3_600_000, last24h: 24 * 3_600_000, last7d: 7 * 86_400_000, last14d: 14 * 86_400_000, last30d: 30 * 86_400_000 };

export const VIEW_BYS = ['global', 'app', 'client', 'use_case', 'agent', 'model'] as const;
export type ViewBy = (typeof VIEW_BYS)[number];
export const VIEW_LABELS: Record<ViewBy, string> = { global: 'Global', app: 'App', client: 'Client', use_case: 'Use Case', agent: 'Agent', model: 'Model' };
export type DrillDim = '' | Exclude<ViewBy, 'global'>;

export const SORTS = ['time', 'duration', 'tokens', 'calls', 'spans'] as const;
export type Sort = (typeof SORTS)[number];

export type SupportState = {
  tab: Tab;
  range: RangePreset;
  from: string; // yyyy-MM-ddTHH:mm (UTC), used for the custom range
  to: string; // yyyy-MM-ddTHH:mm (UTC), inclusive minute, used for the custom range
  environment: string | null;
  application: string | null;
  client: string | null;
  useCase: string | null;
  agent: string | null;
  model: string | null;
  failureType: string | null;
  excludeWeekends: boolean;
  viewBy: ViewBy;
  drillDim: DrillDim;
  drillName: string;
  status: '' | 'FAILED' | 'SUCCESS';
  tx: string;
  search: string;
  page: number;
  sort: Sort;
  dir: 'asc' | 'desc';
};

export const DEFAULT_ENVIRONMENT = 'Prod';
export const defaultState = (): SupportState => ({
  tab: 'transactions',
  range: 'last7d',
  from: '',
  to: '',
  environment: DEFAULT_ENVIRONMENT,
  application: null,
  client: null,
  useCase: null,
  agent: null,
  model: null,
  failureType: null,
  excludeWeekends: false,
  viewBy: 'global',
  drillDim: '',
  drillName: '',
  status: '',
  tx: '',
  search: '',
  page: 1,
  sort: 'time',
  dir: 'desc',
});

const TEXT = /^\P{Cc}{1,100}$/u;
const DATETIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const GUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

const isoSeconds = (ms: number): string => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');

/** Resolves the state to an exclusive UTC window. Relative ranges end at the latest data (or now, when data is live). */
export function resolveRange(s: SupportState, now: Date, dataMinUtc: string | null, dataMaxUtc: string | null): { fromUtc: string; toUtc: string } | null {
  const dataEnd = dataMaxUtc ? Date.parse(dataMaxUtc) + 1000 : null;
  const end = Math.floor((dataEnd === null ? now.getTime() : Math.min(now.getTime(), dataEnd)) / 1000) * 1000;
  if (s.range === 'custom') {
    if (!DATETIME.test(s.from) || !DATETIME.test(s.to)) return null;
    return { fromUtc: isoSeconds(Date.parse(`${s.from}:00Z`)), toUtc: isoSeconds(Date.parse(`${s.to}:00Z`) + 60_000) };
  }
  if (s.range === 'full') return dataMinUtc && dataMaxUtc ? { fromUtc: isoSeconds(Date.parse(dataMinUtc)), toUtc: isoSeconds(Date.parse(dataMaxUtc) + 1000) } : null;
  return { fromUtc: isoSeconds(end - RANGE_MS[s.range]!), toUtc: isoSeconds(end) };
}

export const rangeError = (s: SupportState): string | null => (s.range === 'custom' && DATETIME.test(s.from) && DATETIME.test(s.to) && s.from > s.to ? 'Start must be on or before the end.' : null);

export function toSupportFilters(s: SupportState, range: { fromUtc: string; toUtc: string }): SupportFiltersInput {
  return {
    fromUtc: range.fromUtc,
    toUtc: range.toUtc,
    environment: s.environment,
    application: s.application,
    client: s.client,
    useCase: s.useCase,
    agent: s.agent,
    model: s.model,
    failureType: s.failureType,
    excludeWeekends: s.excludeWeekends,
    viewBy: s.viewBy,
  };
}

export const isSupportHash = (hash: string): boolean => /^#\/support(\/|\?|$)/.test(hash);

export function parseHash(hash: string): SupportState {
  const [path = '', query = ''] = hash.replace(/^#/, '').split('?');
  const p = new URLSearchParams(query);
  const base = defaultState();
  const tab = TABS.find((t) => path === `/support/${t}`) ?? base.tab;
  const pick = <T extends string>(k: string, all: readonly T[], fallback: T): T => all.find((x) => x === p.get(k)) ?? fallback;
  const text = (k: string, fallback: string | null) => (p.has(k) ? (p.get(k) && TEXT.test(p.get(k)!) ? p.get(k)! : null) : fallback);
  const dt = (k: string) => (DATETIME.test(p.get(k) ?? '') ? p.get(k)! : '');
  const page = Number(p.get('page'));
  return {
    tab,
    range: pick('range', RANGES, base.range),
    from: dt('from'),
    to: dt('to'),
    environment: text('env', base.environment),
    application: text('app', null),
    client: text('client', null),
    useCase: text('usecase', null),
    agent: text('agent', null),
    model: text('model', null),
    failureType: text('ftype', null),
    excludeWeekends: p.get('weekends') === 'exclude',
    viewBy: pick('view', VIEW_BYS, base.viewBy),
    drillDim: pick('ddim', ['', 'app', 'client', 'use_case', 'agent', 'model'] as const, ''),
    drillName: text('dname', '') ?? '',
    status: pick('status', ['', 'FAILED', 'SUCCESS'] as const, ''),
    tx: GUID.test(p.get('tx') ?? '') ? p.get('tx')! : '',
    search: (p.get('q') ?? '').slice(0, 100).replace(/\p{Cc}/gu, ''),
    page: Number.isInteger(page) && page >= 1 ? page : 1,
    sort: pick('sort', SORTS, base.sort),
    dir: p.get('dir') === 'asc' ? 'asc' : 'desc',
  };
}

export function buildHash(s: SupportState): string {
  const p = new URLSearchParams({ range: s.range });
  if (s.range === 'custom') {
    if (s.from) p.set('from', s.from);
    if (s.to) p.set('to', s.to);
  }
  p.set('env', s.environment ?? '');
  const opt = (k: string, v: string | null | undefined) => v && p.set(k, v);
  opt('app', s.application);
  opt('client', s.client);
  opt('usecase', s.useCase);
  opt('agent', s.agent);
  opt('model', s.model);
  opt('ftype', s.failureType);
  if (s.excludeWeekends) p.set('weekends', 'exclude');
  if (s.viewBy !== 'global') p.set('view', s.viewBy);
  if (s.drillDim && s.drillName) {
    p.set('ddim', s.drillDim);
    p.set('dname', s.drillName);
  }
  opt('status', s.status);
  opt('tx', s.tx);
  opt('q', s.search);
  if (s.page > 1) p.set('page', String(s.page));
  if (s.sort !== 'time') p.set('sort', s.sort);
  if (s.dir === 'asc') p.set('dir', 'asc');
  return `#/support/${s.tab}?${p}`;
}
