const int = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });

export const fmtInt = (n: number): string => int.format(n);
export const fmtCompact = (n: number): string => compact.format(n);
export const fmtPct = (fraction: number, digits = 2): string => `${(fraction * 100).toFixed(digits)}%`;

/** Human duration from milliseconds, e.g. 54175 -> "54.2 s", 1331445 -> "22.2 min". */
export function fmtDuration(ms: number): string {
  if (!Number.isFinite(ms)) return '–';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`;
  if (ms < 3_600_000) return `${(ms / 60_000).toFixed(1)} min`;
  return `${(ms / 3_600_000).toFixed(1)} h`;
}

export const fmtUtc = (iso: string): string => `${iso.slice(0, 10)} ${iso.slice(11, 19)}`;
export const shortId = (id: string): string => `${id.slice(0, 8)}…${id.slice(-4)}`;

/** Safe ratio: returns null instead of NaN/Infinity so callers can render an em dash. */
export const ratio = (num: number, den: number): number | null => (den > 0 ? num / den : null);

export const ERROR_TEXT: Record<string, string> = {
  timeout: 'The Data Agent did not answer in time.',
  forbidden: 'Access to the Data Agent was denied for this app identity.',
  unauthorized: 'The Fabric token was rejected.',
  throttled: 'The Data Agent is rate limited. Try again shortly.',
  unavailable: 'The Data Agent is temporarily unavailable.',
  protocol: 'The Data Agent returned an unexpected protocol response.',
  tool_error: 'The Data Agent reported an error for this question.',
  bad_output: 'The Data Agent returned data that failed validation, so it was not shown.',
  invalid_input: 'The request was rejected as invalid.',
  invalid_payload: 'The response failed client-side validation, so it was not shown.',
  unauthenticated: 'Sign in again to continue.',
  internal: 'Unexpected error.',
};
export const errorText = (code: string | null | undefined): string => (code ? (ERROR_TEXT[code] ?? ERROR_TEXT['internal']!) : '');
