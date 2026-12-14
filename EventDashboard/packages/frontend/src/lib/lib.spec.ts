import { describe, expect, it } from 'vitest';
import { buildHash, defaultState, parseHash, rangeError, resolveRange, toFilters, type FilterState } from '@/lib/filters';
import { parseDashboard, parseFilterOptions, errorText } from '@/lib/api';
import { big, compact } from '@/components/charts';
import { dashboard, fail, ok, options } from '@/test/fixtures';

const NOW = new Date('2026-12-07T15:30:12Z');
const S = (over: Partial<FilterState> = {}): FilterState => ({ ...defaultState(), ...over });

describe('date range', () => {
  it('"last N days" is N days ending with today (UTC), exclusive upper bound', () => {
    expect(resolveRange(S({ preset: 'last14' }), NOW, null, null)).toEqual({ fromUtc: '2026-11-24T00:00:00Z', toUtc: '2026-12-08T00:00:00Z' });
    expect(resolveRange(S({ preset: 'last7' }), NOW, null, null)).toEqual({ fromUtc: '2026-12-01T00:00:00Z', toUtc: '2026-12-08T00:00:00Z' });
    expect(resolveRange(S({ preset: 'last30' }), NOW, null, null)?.fromUtc).toBe('2026-11-08T00:00:00Z');
  });
  it('full data range spans first to last day with data (inclusive of the last day)', () => {
    expect(resolveRange(S({ preset: 'full' }), NOW, options.dataMinUtc, options.dataMaxUtc)).toEqual({ fromUtc: '2026-11-20T00:00:00Z', toUtc: '2026-12-01T00:00:00Z' });
    expect(resolveRange(S({ preset: 'full' }), NOW, null, null)).toBeNull();
  });
  it('custom range treats the end date as inclusive and flags reversed dates', () => {
    expect(resolveRange(S({ preset: 'custom', from: '2026-11-24', to: '2026-11-30' }), NOW, null, null)).toEqual({ fromUtc: '2026-11-24T00:00:00Z', toUtc: '2026-12-01T00:00:00Z' });
    expect(resolveRange(S({ preset: 'custom', from: '', to: '' }), NOW, null, null)).toBeNull();
    expect(rangeError(S({ preset: 'custom', from: '2026-12-02', to: '2026-12-01' }))).toMatch(/Start must be/);
    expect(rangeError(S({ preset: 'custom', from: '2026-12-01', to: '2026-12-01' }))).toBeNull();
  });
  it('passes the four filters through', () => {
    expect(toFilters(S({ environment: 'Prod', client: 'Northwind', application: 'IntakeApp' }), NOW, null, null)).toMatchObject({ environment: 'Prod', client: 'Northwind', application: 'IntakeApp' });
  });
});

describe('URL state', () => {
  it('defaults to the last 14 days and Prod, like the reference dashboard', () => {
    expect(parseHash('')).toEqual(defaultState());
    expect(defaultState()).toMatchObject({ preset: 'last14', environment: 'Prod', client: null, application: null });
  });
  it('round-trips every filter', () => {
    const s = S({ preset: 'custom', from: '2026-11-24', to: '2026-11-30', environment: null, client: 'Northwind', application: 'IntakeApp' });
    expect(parseHash(buildHash(s))).toEqual(s);
  });
  it('falls back safely on malformed values', () => {
    const s = parseHash('#/?range=bogus&from=junk&env=bad%0Avalue&client=x');
    expect(s.preset).toBe('last14');
    expect(s.from).toBe('');
    expect(s.environment).toBeNull();
    expect(s.client).toBe('x');
  });
  it('an explicit empty environment means All', () => {
    expect(parseHash('#/?range=last14&env=').environment).toBeNull();
  });
});

describe('payload validation and formatting', () => {
  it('accepts valid payloads and rejects malformed, non-JSON and failed ones', () => {
    expect(parseDashboard(ok(dashboard))).toMatchObject({ ok: true });
    expect(parseDashboard(ok({ ...dashboard, kpis: { ...dashboard.kpis, transactionVolume: 'many' } }))).toEqual({ ok: false, code: 'invalid_payload' });
    expect(parseDashboard({ ok: true, payloadJson: '{oops', errorCode: null })).toEqual({ ok: false, code: 'invalid_payload' });
    expect(parseDashboard(fail('forbidden'))).toEqual({ ok: false, code: 'forbidden' });
    expect(parseFilterOptions(ok(options))).toMatchObject({ ok: true });
  });
  it('shows readable error text and hides unknown internals', () => {
    expect(errorText('forbidden')).toMatch(/permission/);
    expect(errorText('whatever')).toBe('Unexpected error.');
  });
  it('formats KPI numbers like the reference (two decimals) and chart axes compactly', () => {
    expect(big(616_110)).toBe('616.11 K');
    expect(big(17_520_000_000)).toBe('17.52 B');
    expect(big(950)).toBe('950');
    expect(compact(1_500)).toBe('1.5 K');
    expect(compact(2_500_000)).toBe('2.5 M');
  });
});
