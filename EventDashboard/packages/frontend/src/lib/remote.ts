import { useCallback, useEffect, useRef, useState } from 'react';
import type { Parsed } from '@/lib/api';

export type Remote<T> = { status: 'loading' | 'ready' | 'error'; data?: T; stale?: boolean; code?: string; refreshing: boolean; reload: () => void };

type Settled<T> = { key: string; data?: T; stale: boolean; code?: string };

/**
 * Loads a validated payload for the current request key. The previous result stays visible while a new request
 * is in flight; a failed refresh keeps the last good data and flags it stale (never fabricated).
 */
export function useRemote<T>(load: () => Promise<Parsed<T>>, requestKey: string, enabled = true): Remote<T> {
  const [settled, setSettled] = useState<Settled<T> | null>(null);
  const [nonce, setNonce] = useState(0);
  const loadRef = useRef(load);
  useEffect(() => {
    loadRef.current = load;
  });

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    const done = (next: (prev: Settled<T> | null) => Settled<T>) => {
      if (!cancelled) setSettled((prev) => next(prev));
    };
    const failed = (code: string) => (prev: Settled<T> | null): Settled<T> => (prev?.data !== undefined ? { ...prev, key: requestKey, stale: true, code } : { key: requestKey, stale: false, code });
    loadRef
      .current()
      .then((p) => done(p.ok ? () => ({ key: requestKey, data: p.data, stale: false }) : failed(p.code)))
      .catch((e: unknown) => done(failed(`unavailable:invoke_${e instanceof Error ? `${e.name}_${e.message}` : 'unknown'}`.replace(/\s+/g, ' ').slice(0, 100))));
    return () => {
      cancelled = true;
    };
  }, [requestKey, nonce, enabled]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);
  if (!settled) return { status: 'loading', refreshing: true, reload };
  const refreshing = settled.key !== requestKey;
  if (settled.data === undefined) return refreshing ? { status: 'loading', refreshing, reload } : { status: 'error', ...(settled.code ? { code: settled.code } : {}), refreshing, reload };
  return { status: 'ready', data: settled.data, stale: settled.stale, ...(settled.code ? { code: settled.code } : {}), refreshing, reload };
}
