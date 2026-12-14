import { describe, expect, it } from 'vitest';
import { buildHash, dayAfter, dayStart, defaultRoute, inclusiveEndDate, parseHash } from '@/lib/route';
import { errorText, fmtDuration, fmtInt, fmtPct, ratio, shortId } from '@/lib/format';
import { parseContract, parseTrace } from '@/lib/api';
import { contractData, snap, tracePayload } from '@/test/fixtures';

describe('route state', () => {
  it('round-trips a deep link with filters and a selected transaction', () => {
    const r = { ...defaultRoute(), page: 'trace' as const, agent: 'Summary Agent', tx: '3f6c2a10-8b4d-4e57-9a31-7c5d2e8f4b60', traceOffset: 40, status: 'business' as const, search: 'abc', offset: 25, ask: true };
    expect(parseHash(buildHash(r))).toEqual(r);
  });
  it('falls back to safe defaults for malformed hashes', () => {
    expect(parseHash('')).toEqual(defaultRoute());
    const r = parseHash('#/nope?from=garbage&to=2026-12-01T00:00:00Z&tx=<script>&offset=-5&status=bad&agent=%22;drop');
    expect(r.page).toBe('executive');
    expect(r.fromUtc).toBe(defaultRoute().fromUtc);
    expect(r.tx).toBeUndefined();
    expect(r.offset).toBe(0);
    expect(r.status).toBe('all');
    expect(r.agent).toBeUndefined();
  });
  it('converts inclusive end dates to an exclusive UTC bound and back', () => {
    expect(dayStart('2026-11-20')).toBe('2026-11-20T00:00:00Z');
    expect(dayAfter('2026-11-30')).toBe('2026-12-01T00:00:00Z');
    expect(dayAfter('2026-12-31')).toBe('2027-01-01T00:00:00Z');
    expect(inclusiveEndDate('2026-12-01T00:00:00Z')).toBe('2026-11-30');
    expect(dayStart('bad')).toBeNull();
  });
});

describe('formatting', () => {
  it('formats counts, rates and durations', () => {
    expect(fmtInt(1234567)).toBe('1,234,567');
    expect(fmtPct(0.9884)).toBe('98.84%');
    expect(fmtDuration(54175)).toBe('54.2 s');
    expect(fmtDuration(1331445)).toBe('22.2 min');
    expect(fmtDuration(800)).toBe('800 ms');
    expect(shortId('3f6c2a10-8b4d-4e57-9a31-7c5d2e8f4b60')).toBe('3f6c2a10…4b60');
  });
  it('never produces NaN or Infinity for empty denominators', () => {
    expect(ratio(1, 0)).toBeNull();
    expect(ratio(1, 4)).toBe(0.25);
  });
  it('maps error codes to readable text and hides unknown internals', () => {
    expect(errorText('timeout')).toMatch(/did not answer/);
    expect(errorText('anything-else')).toBe('Unexpected error.');
    expect(errorText(null)).toBe('');
  });
});

describe('client-side validation of server payloads', () => {
  it('accepts a valid payload and exposes the stale flag', () => {
    const p = parseContract('kpis', snap('kpis', contractData.kpis, { status: 'stale', errorCode: 'timeout' }));
    expect(p).toMatchObject({ ok: true, stale: true, code: 'timeout' });
  });
  it('rejects malformed, wrong-key and non-JSON payloads so they never reach a chart', () => {
    expect(parseContract('kpis', snap('kpis', { key: 'kpis', data: { totalTransactions: 'many' } }))).toEqual({ ok: false, code: 'invalid_payload' });
    expect(parseContract('kpis', snap('kpis', contractData.volumeDaily))).toEqual({ ok: false, code: 'invalid_payload' });
    expect(parseContract('kpis', { key: 'kpis', status: 'fresh', asOfUtc: 'x', payloadJson: '{oops', errorCode: null })).toEqual({ ok: false, code: 'invalid_payload' });
    expect(parseContract('kpis', { key: 'kpis', status: 'error', asOfUtc: null, payloadJson: null, errorCode: 'bad_output' })).toEqual({ ok: false, code: 'bad_output' });
  });
  it('unwraps trace payloads', () => {
    const p = parseTrace(snap('trace', tracePayload));
    expect(p.ok && p.data.spans).toHaveLength(3);
  });
});
