import { useCallback, useEffect, useRef, useState } from 'react';
import type { Parsed } from '@/lib/api';

export type Remote<T> = {
  status: 'loading' | 'ready' | 'error';
  data?: T;
  asOfUtc?: string;
  stale?: boolean;
  code?: string;
  reload: () => void;
};

type Settled<T> = { key: string; status: 'ready' | 'error'; data?: T; asOfUtc?: string; stale?: boolean; code?: string };

/**
 * Loads a validated payload for the current request key. While a new request is in flight the previous
 * result stays visible, and a failed refresh keeps the last good data and flags it stale.
 */
export function useRemote<T>(load: () => Promise<Parsed<T>>, deps: readonly unknown[], enabled = true): Remote<T> {
  const requestKey = JSON.stringify(deps);
  const [settled, setSettled] = useState<Settled<T> | null>(null);
  const [nonce, setNonce] = useState(0);
  const loadRef = useRef(load);
  useEffect(() => {
    loadRef.current = load;
  });

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    const finish = (next: (prev: Settled<T> | null) => Settled<T>) => {
      if (!cancelled) setSettled((prev) => next(prev));
    };
    loadRef
      .current()
      .then((p) => {
        if (p.ok) finish(() => ({ key: requestKey, status: 'ready', data: p.data, asOfUtc: p.asOfUtc, stale: p.stale, ...(p.code ? { code: p.code } : {}) }));
        else finish((prev) => (prev?.data !== undefined ? { ...prev, key: requestKey, status: 'ready', stale: true, code: p.code } : { key: requestKey, status: 'error', code: p.code }));
      })
      .catch(() => finish((prev) => (prev?.data !== undefined ? { ...prev, key: requestKey, status: 'ready', stale: true, code: 'unavailable' } : { key: requestKey, status: 'error', code: 'unavailable' })));
    return () => {
      cancelled = true;
    };
  }, [requestKey, nonce, enabled]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);
  if (!settled) return { status: 'loading', reload };
  const { key, ...rest } = settled;
  // A different request key means a refresh is in flight: keep showing the last data, or the loading state if there is none.
  if (key !== requestKey && rest.data === undefined) return { status: 'loading', reload };
  return { ...rest, reload };
}
