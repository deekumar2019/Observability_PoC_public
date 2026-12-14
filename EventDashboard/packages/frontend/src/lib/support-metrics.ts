import type { SupportOverview } from '@rayfin-app/functions/contracts';

export type Group = SupportOverview['groups'][number];
export type Point = SupportOverview['series'][number];
export type Dim = 'app' | 'client' | 'use_case' | 'agent' | 'model';
export const DIM_LABELS: Record<Dim, string> = { app: 'APP', client: 'CLIENT', use_case: 'USE CASE', agent: 'AGENT', model: 'MODEL' };
export const DIMS: Dim[] = ['app', 'client', 'use_case', 'agent', 'model'];

export const PALETTE = ['#4a90ff', '#1fd39a', '#ff5a6e', '#ffb02e', '#b56cff', '#22c8dc', '#ff7ac6', '#a3e635'] as const;
export const colorFor = (i: number): string => PALETTE[i % PALETTE.length]!;

const grouped = (n: number): string => n.toLocaleString('en-US');

/** Compact count: 1.38 K, 28.00 M (two decimals above 1,000), integers below. */
export function bigNumber(n: number): string {
  const a = Math.abs(n);
  if (a >= 1e9) return `${(n / 1e9).toFixed(2)} B`;
  if (a >= 1e6) return `${(n / 1e6).toFixed(2)} M`;
  if (a >= 1e3) return `${(n / 1e3).toFixed(2)} K`;
  return grouped(Math.round(n));
}

/** Seconds as s / min / hr. */
export function fmtSeconds(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined) return '–';
  if (seconds >= 3600) return `${(seconds / 3600).toFixed(2)} hr`;
  if (seconds >= 60) return `${(seconds / 60).toFixed(2)} min`;
  return `${seconds.toFixed(2)} s`;
}

export const fmtPct = (fraction: number | null, digits = 2): string => (fraction === null ? '–' : `${(fraction * 100).toFixed(digits)}%`);
export const fmtUsd = (n: number): string => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Percent change vs the previous period; null when there is nothing to compare with. */
export function pctChange(current: number, previous: number): number | null {
  return previous > 0 ? (current - previous) / previous : null;
}

export const failRate = (g: { failures: number; transactions: number }): number | null => (g.transactions ? g.failures / g.transactions : null);

export const rowsFor = (groups: Group[], dim: Dim, period: 'cur' | 'prev' = 'cur'): Group[] => groups.filter((g) => g.dim === dim && g.period === period);

export function topBy(groups: Group[], dim: Dim, metric: (g: Group) => number | null, minTransactions = 1): Group | undefined {
  let best: Group | undefined;
  let bestValue = -Infinity;
  for (const g of rowsFor(groups, dim)) {
    const v = metric(g);
    if (v === null || g.transactions < minTransactions) continue;
    if (v > bestValue) {
      best = g;
      bestValue = v;
    }
  }
  return best;
}

export function previousOf(groups: Group[], g: Group): Group | undefined {
  return groups.find((x) => x.dim === g.dim && x.name === g.name && x.period === 'prev');
}

export type Trend = '↑' | '↓' | '→';
/** Failure trend inside the period: second half against first half. */
export const trend = (g: Pick<Group, 'failuresFirstHalf' | 'failuresSecondHalf'>): Trend => (g.failuresSecondHalf > g.failuresFirstHalf ? '↑' : g.failuresSecondHalf < g.failuresFirstHalf ? '↓' : '→');

export type Metric = 'transactions' | 'agentCalls' | 'totalTokens' | 'failures' | 'avgTokensPerTransaction' | 'p95HandlingSeconds';
const ZERO_FILL: ReadonlySet<Metric> = new Set(['transactions', 'agentCalls', 'totalTokens', 'failures']);

/** Complete bucket grid for the window so quiet buckets show as zero (or a gap for ratios) rather than disappearing. */
export function bucketGrid(fromUtc: string, toUtc: string, bucketSeconds: number): string[] {
  const step = bucketSeconds * 1000;
  const out: string[] = [];
  for (let t = Math.floor(Date.parse(fromUtc) / step) * step; t < Date.parse(toUtc); t += step) out.push(new Date(t).toISOString().replace(/\.\d{3}Z$/, 'Z'));
  return out;
}

export function pivot(overview: Pick<SupportOverview, 'series' | 'filters' | 'bucketSeconds'>, metric: Metric): { labels: string[]; lines: { name: string; values: (number | null)[] }[] } {
  const labels = bucketGrid(overview.filters.fromUtc, overview.filters.toUtc, overview.bucketSeconds);
  const index = new Map(labels.map((l, i) => [l, i]));
  const byName = new Map<string, (number | null)[]>();
  for (const p of overview.series) {
    const i = index.get(p.bucket);
    if (i === undefined) continue;
    if (!byName.has(p.name)) byName.set(p.name, labels.map(() => (ZERO_FILL.has(metric) ? 0 : null)));
    byName.get(p.name)![i] = p[metric];
  }
  return { labels, lines: [...byName.entries()].map(([name, values]) => ({ name, values })).sort((a, b) => a.name.localeCompare(b.name)) };
}

/** Sum of a metric across all groups per bucket (used for the volume bars behind the lines). */
export function totals(overview: Pick<SupportOverview, 'series' | 'filters' | 'bucketSeconds'>, metric: 'agentCalls' | 'totalTokens' | 'transactions' | 'failures'): number[] {
  const labels = bucketGrid(overview.filters.fromUtc, overview.filters.toUtc, overview.bucketSeconds);
  const index = new Map(labels.map((l, i) => [l, i]));
  const sums = labels.map(() => 0);
  for (const p of overview.series) {
    const i = index.get(p.bucket);
    if (i !== undefined) sums[i]! += p[metric];
  }
  return sums;
}

export function peakP95(series: Point[]): Map<string, number> {
  const peak = new Map<string, number>();
  for (const p of series) if (p.p95HandlingSeconds !== null) peak.set(p.name, Math.max(peak.get(p.name) ?? 0, p.p95HandlingSeconds));
  return peak;
}

export const average = (values: number[]): number => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0);

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** Bucket start as UTC text: date only for daily buckets, date and time otherwise. */
export function bucketLabel(iso: string, bucketSeconds: number): string {
  const d = new Date(iso);
  const date = `${MONTHS[d.getUTCMonth()]} ${String(d.getUTCDate()).padStart(2, '0')}`;
  if (bucketSeconds >= 86400) return date;
  const h = d.getUTCHours();
  const hh = `${h % 12 || 12}:${String(d.getUTCMinutes()).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
  return `${date}, ${hh}`;
}
