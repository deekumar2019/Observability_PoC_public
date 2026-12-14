import type { Filters } from '@/lib/api';

export type Preset = 'last7' | 'last14' | 'last30' | 'full' | 'custom';
export const PRESET_LABELS: Record<Preset, string> = { last7: 'Last 7 days', last14: 'Last 14 days', last30: 'Last 30 days', full: 'Full data range', custom: 'Custom range' };

export type FilterState = {
  preset: Preset;
  from: string; // yyyy-MM-dd (UTC), used when preset is custom
  to: string; // yyyy-MM-dd (UTC), inclusive, used when preset is custom
  environment: string | null;
  client: string | null;
  application: string | null;
};

export const DEFAULT_ENVIRONMENT = 'Prod';
export const defaultState = (): FilterState => ({ preset: 'last14', from: '', to: '', environment: DEFAULT_ENVIRONMENT, client: null, application: null });

const DAY = 86_400_000;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TEXT = /^\P{Cc}{1,100}$/u;
const PRESETS = Object.keys(PRESET_LABELS) as Preset[];

export const dayStartIso = (ms: number): string => `${new Date(ms).toISOString().slice(0, 10)}T00:00:00Z`;
const startOfDay = (ms: number): number => Math.floor(ms / DAY) * DAY;

/** Resolves the UI state to an exclusive UTC window. "Last N days" is N days ending with today (UTC). */
export function resolveRange(s: FilterState, now: Date, dataMinUtc: string | null, dataMaxUtc: string | null): { fromUtc: string; toUtc: string } | null {
  const today = startOfDay(now.getTime());
  const last = (n: number) => ({ fromUtc: dayStartIso(today + DAY - n * DAY), toUtc: dayStartIso(today + DAY) });
  switch (s.preset) {
    case 'last7': return last(7);
    case 'last14': return last(14);
    case 'last30': return last(30);
    case 'full': return dataMinUtc && dataMaxUtc ? { fromUtc: dayStartIso(Date.parse(dataMinUtc)), toUtc: dayStartIso(startOfDay(Date.parse(dataMaxUtc)) + DAY) } : null;
    case 'custom':
      return DATE.test(s.from) && DATE.test(s.to) ? { fromUtc: `${s.from}T00:00:00Z`, toUtc: dayStartIso(Date.parse(`${s.to}T00:00:00Z`) + DAY) } : null;
  }
}

export function toFilters(s: FilterState, now: Date, dataMinUtc: string | null, dataMaxUtc: string | null): Filters | null {
  const r = resolveRange(s, now, dataMinUtc, dataMaxUtc);
  return r ? { ...r, environment: s.environment, client: s.client, application: s.application } : null;
}

export const rangeError = (s: FilterState): string | null => (s.preset === 'custom' && DATE.test(s.from) && DATE.test(s.to) && s.from > s.to ? 'Start must be on or before the end date.' : null);

export function parseHash(hash: string): FilterState {
  const p = new URLSearchParams(hash.replace(/^#\/?/, '').replace(/^[^?]*\??/, ''));
  const base = defaultState();
  const preset = PRESETS.find((x) => x === p.get('range')) ?? base.preset;
  const text = (k: string, fallback: string | null) => (p.has(k) ? (p.get(k) && TEXT.test(p.get(k)!) ? p.get(k) : null) : fallback);
  const date = (k: string) => (DATE.test(p.get(k) ?? '') ? p.get(k)! : '');
  return { preset, from: date('from'), to: date('to'), environment: text('env', base.environment), client: text('client', null), application: text('app', null) };
}

export function buildHash(s: FilterState): string {
  const p = new URLSearchParams({ range: s.preset });
  if (s.preset === 'custom') {
    if (s.from) p.set('from', s.from);
    if (s.to) p.set('to', s.to);
  }
  p.set('env', s.environment ?? '');
  if (s.client) p.set('client', s.client);
  if (s.application) p.set('app', s.application);
  return `#/?${p}`;
}
