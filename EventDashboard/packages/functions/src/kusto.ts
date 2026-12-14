/** Read-only Kusto REST client (v2 query endpoint). The token is passed in per call and never stored or logged. */

export type Row = Record<string, unknown>;
export type Query = (kql: string, params?: Record<string, string>) => Promise<Row[]>;

export class SourceError extends Error {
  /** `detail` is a short, non-sensitive diagnostic (HTTP status or network error name); never a token or response body. */
  constructor(readonly code: 'unauthorized' | 'forbidden' | 'throttled' | 'timeout' | 'unavailable', readonly detail?: string) {
    super(code);
    this.name = 'SourceError';
  }
}

export type KustoConfig = { queryUri: string; database: string; table: string; timeoutMs: number };

/** Defaults point at eh_observability / sample_obs_data; override with server-side env vars to use the full dataset. */
export function kustoConfig(env: Record<string, string | undefined> = process.env): KustoConfig {
  const cfg = {
    queryUri: env['EVENTHOUSE_QUERY_URI'] ?? 'https://trd-your-eventhouse.z1.kusto.fabric.microsoft.com',
    database: env['EVENTHOUSE_DATABASE'] ?? 'eh_observability',
    table: env['EVENTHOUSE_TABLE'] ?? 'sample_obs_data',
    timeoutMs: 120_000,
  };
  if (!/^https:\/\/[A-Za-z0-9.-]+(:\d+)?\/?$/.test(cfg.queryUri)) throw new Error('invalid EVENTHOUSE_QUERY_URI');
  if (!/^[A-Za-z0-9_\-. ]{1,128}$/.test(cfg.database)) throw new Error('invalid EVENTHOUSE_DATABASE');
  if (!/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(cfg.table)) throw new Error('invalid EVENTHOUSE_TABLE');
  return cfg;
}

type Frame = { FrameType?: string; TableKind?: string; Columns?: { ColumnName: string }[]; Rows?: unknown[][] };

/** Extracts the primary result table rows from a v2 response (array of frames) or a v1 response ({Tables}). */
export function parseRows(body: unknown): Row[] {
  const toRows = (cols: { ColumnName: string }[], rows: unknown[][]): Row[] => rows.map((r) => Object.fromEntries(cols.map((c, i) => [c.ColumnName, r[i]])));
  if (Array.isArray(body)) {
    const frame = (body as Frame[]).find((f) => f.FrameType === 'DataTable' && f.TableKind === 'PrimaryResult');
    return frame?.Columns && frame.Rows ? toRows(frame.Columns, frame.Rows) : [];
  }
  const v1 = body as { Tables?: { Columns: { ColumnName: string }[]; Rows: unknown[][] }[] };
  const t = v1.Tables?.[0];
  return t ? toRows(t.Columns, t.Rows) : [];
}

export function makeQuery(cfg: KustoConfig, token: string, fetchImpl: typeof fetch = fetch): Query {
  return async (kql, params) => {
    let res: Response;
    try {
      res = await fetchImpl(`${cfg.queryUri.replace(/\/$/, '')}/v2/rest/query`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json; charset=utf-8', Accept: 'application/json' },
        body: JSON.stringify({ db: cfg.database, csl: kql, properties: { Options: { servertimeout: '00:02:00' }, Parameters: params ?? {} } }),
        signal: AbortSignal.timeout(cfg.timeoutMs),
      });
    } catch (e) {
      const timedOut = e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError');
      const cause = (e as { cause?: { code?: unknown } } | null)?.cause?.code;
      const name = e instanceof Error ? e.name : 'unknown';
      throw new SourceError(timedOut ? 'timeout' : 'unavailable', timedOut ? undefined : `network_${name}${typeof cause === 'string' ? `_${cause}` : ''}`.slice(0, 60));
    }
    if (res.status === 401) throw new SourceError('unauthorized', 'http_401');
    if (res.status === 403) throw new SourceError('forbidden', 'http_403');
    if (res.status === 429) throw new SourceError('throttled', 'http_429');
    if (!res.ok) throw new SourceError('unavailable', `http_${res.status}`);
    return parseRows(await res.json());
  };
}
