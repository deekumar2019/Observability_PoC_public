import { describe, expect, it } from 'vitest';
import {
  average,
  bigNumber,
  bucketGrid,
  bucketLabel,
  failRate,
  fmtPct,
  fmtSeconds,
  fmtUsd,
  peakP95,
  pctChange,
  pivot,
  previousOf,
  rowsFor,
  topBy,
  totals,
  trend,
} from '@/lib/support-metrics';
import { buildHash, defaultState, isSupportHash, parseHash, rangeError, resolveRange, toSupportFilters } from '@/lib/support-state';
import { supportOverview } from '@/test/fixtures';

const MIN = '2026-11-20T00:42:48Z';
const MAX = '2026-11-30T23:59:56Z';
const NOW = new Date('2026-12-07T15:30:12Z');

describe('support state, URL and time range', () => {
  it('defaults to Transactions, last 7 days, Prod, Global', () => {
    expect(parseHash('')).toMatchObject({ tab: 'transactions', range: 'last7d', environment: 'Prod', viewBy: 'global', page: 1, sort: 'time', dir: 'desc', excludeWeekends: false });
  });

  it('round-trips every filter, the drill, the transaction and the explorer controls through the URL', () => {
    const s = {
      ...defaultState(),
      tab: 'explorer' as const,
      range: 'custom' as const,
      from: '2026-11-23T08:00',
      to: '2026-11-24T09:30',
      environment: null,
      application: 'ExceptionTriage',
      client: 'Contoso Ltd',
      useCase: 'Logger',
      agent: 'Review Agent',
      model: 'gpt-4.1',
      failureType: 'BusinessFailure',
      excludeWeekends: true,
      viewBy: 'agent' as const,
      drillDim: 'agent' as const,
      drillName: 'Summary Agent',
      status: 'FAILED' as const,
      tx: '9d2e41b7-6c35-4f08-a1d9-5b7e3c80f2a4',
      search: 'contoso ltd',
      page: 3,
      sort: 'tokens' as const,
      dir: 'asc' as const,
    };
    expect(parseHash(buildHash(s))).toEqual(s);
  });

  it('ignores unsafe or malformed values instead of trusting the URL', () => {
    const s = parseHash('#/support/nope?range=bogus&view=x&status=x&tx=not-a-guid&page=-4&sort=x&ddim=x&from=nonsense&dir=sideways');
    expect(s).toMatchObject({ tab: 'transactions', range: 'last7d', viewBy: 'global', status: '', tx: '', page: 1, sort: 'time', drillDim: '', from: '', dir: 'desc' });
  });

  it('recognises support routes only', () => {
    expect(['#/support', '#/support/failures?range=full', '#/support?range=full'].every(isSupportHash)).toBe(true);
    expect(['', '#/', '#/?range=last7', '#/supports'].some(isSupportHash)).toBe(false);
  });

  it('ends relative ranges at the latest data when the data is older than now', () => {
    const r = resolveRange({ ...defaultState(), range: 'last7d' }, NOW, MIN, MAX);
    expect(r).toEqual({ fromUtc: '2026-11-23T23:59:57Z', toUtc: '2026-11-30T23:59:57Z' });
    expect(resolveRange({ ...defaultState(), range: 'last2h' }, NOW, MIN, MAX)).toEqual({ fromUtc: '2026-11-30T21:59:57Z', toUtc: '2026-11-30T23:59:57Z' });
  });

  it('ends relative ranges at now when the data is live, or when the data range is unknown', () => {
    expect(resolveRange({ ...defaultState(), range: 'last24h' }, NOW, MIN, '2026-12-07T15:30:11Z')?.toUtc).toBe('2026-12-07T15:30:12Z');
    expect(resolveRange({ ...defaultState(), range: 'last24h' }, NOW, MIN, '2026-12-08T00:00:00Z')?.toUtc).toBe('2026-12-07T15:30:12Z');
    expect(resolveRange({ ...defaultState(), range: 'last24h' }, NOW, null, null)).toEqual({ fromUtc: '2026-12-06T15:30:12Z', toUtc: '2026-12-07T15:30:12Z' });
  });

  it('resolves the full range and an inclusive custom range', () => {
    expect(resolveRange({ ...defaultState(), range: 'full' }, NOW, MIN, MAX)).toEqual({ fromUtc: MIN, toUtc: '2026-11-30T23:59:57Z' });
    expect(resolveRange({ ...defaultState(), range: 'full' }, NOW, null, null)).toBeNull();
    const custom = { ...defaultState(), range: 'custom' as const, from: '2026-11-23T08:00', to: '2026-11-23T09:30' };
    expect(resolveRange(custom, NOW, MIN, MAX)).toEqual({ fromUtc: '2026-11-23T08:00:00Z', toUtc: '2026-11-23T09:31:00Z' });
    expect(resolveRange({ ...custom, to: '' }, NOW, MIN, MAX)).toBeNull();
  });

  it('flags a custom range that starts after it ends', () => {
    const bad = { ...defaultState(), range: 'custom' as const, from: '2026-11-24T00:00', to: '2026-11-23T00:00' };
    expect(rangeError(bad)).toMatch(/Start must be on or before/);
    expect(rangeError({ ...bad, from: '2026-11-23T00:00' })).toBeNull();
  });

  it('sends every filter to the backend', () => {
    const s = { ...defaultState(), application: 'A', client: 'C', useCase: 'U', agent: 'G', model: 'M', failureType: 'F', excludeWeekends: true, viewBy: 'client' as const };
    expect(toSupportFilters(s, { fromUtc: MIN, toUtc: MAX })).toEqual({ fromUtc: MIN, toUtc: MAX, environment: 'Prod', application: 'A', client: 'C', useCase: 'U', agent: 'G', model: 'M', failureType: 'F', excludeWeekends: true, viewBy: 'client' });
  });
});

describe('support metrics', () => {
  it('formats numbers, durations, percentages and money', () => {
    expect([999, 1380, 28_000_000, 8_460_000_000].map(bigNumber)).toEqual(['999', '1.38 K', '28.00 M', '8.46 B']);
    expect([null, 23.48, 87, 11_052].map(fmtSeconds)).toEqual(['–', '23.48 s', '1.45 min', '3.07 hr']);
    expect([fmtPct(0.9888), fmtPct(null), fmtUsd(33_979.4)]).toEqual(['98.88%', '–', '$33,979.40']);
  });

  it('computes change vs the previous period only when there is something to compare with', () => {
    expect(pctChange(110, 100)).toBeCloseTo(0.1);
    expect(pctChange(5, 0)).toBeNull();
    expect(failRate({ failures: 1, transactions: 4 })).toBe(0.25);
    expect(failRate({ failures: 0, transactions: 0 })).toBeNull();
  });

  it('shows the failure trend inside the period as second half against first half', () => {
    expect([trend({ failuresFirstHalf: 1, failuresSecondHalf: 3 }), trend({ failuresFirstHalf: 3, failuresSecondHalf: 1 }), trend({ failuresFirstHalf: 2, failuresSecondHalf: 2 })]).toEqual(['↑', '↓', '→']);
  });

  it('picks the top group per dimension, skipping groups without a value, and finds the previous period', () => {
    const groups = supportOverview.groups;
    expect(rowsFor(groups, 'agent').map((g) => g.name)).toEqual(['Review Agent', 'Summary Agent']);
    expect(topBy(groups, 'agent', (g) => g.transactions)?.name).toBe('Review Agent');
    expect(topBy(groups, 'agent', () => null)).toBeUndefined();
    expect(previousOf(groups, groups[0]!)?.transactions).toBe(1420);
    expect(previousOf(groups, groups[2]!)).toBeUndefined();
  });

  it('builds a complete bucket grid and labels buckets in UTC', () => {
    expect(bucketGrid('2026-11-24T00:00:00Z', '2026-11-24T03:00:00Z', 3600)).toEqual(['2026-11-24T00:00:00Z', '2026-11-24T01:00:00Z', '2026-11-24T02:00:00Z']);
    expect([bucketLabel('2026-11-24T00:00:00Z', 3600), bucketLabel('2026-11-24T15:30:00Z', 300), bucketLabel('2026-11-24T15:30:00Z', 86400)]).toEqual(['Nov 24, 12:00 AM', 'Nov 24, 3:30 PM', 'Nov 24']);
  });

  it('fills quiet buckets with zero for counts but leaves a gap for ratios', () => {
    const o = { ...supportOverview, filters: { ...supportOverview.filters, fromUtc: '2026-11-24T00:00:00Z', toUtc: '2026-11-24T04:00:00Z' } };
    expect(pivot(o, 'transactions').lines[0]!.values).toEqual([30, 0, 10, 0]);
    expect(pivot(o, 'p95HandlingSeconds').lines[0]!.values).toEqual([250, null, 90, null]);
    expect(totals(o, 'totalTokens')).toEqual([3300, 0, 1100, 0]);
    expect(peakP95(o.series).get('ExceptionTriage')).toBe(250);
    expect(average([2, 4, 6])).toBe(4);
    expect(average([])).toBe(0);
  });
});
