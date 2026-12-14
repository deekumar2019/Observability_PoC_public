import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { ContractKey, ContractPayload } from '@rayfin-app/functions/contracts';
import { codeFromThrown, parseContract, type Backend, type Filters } from '@/lib/api';

export type Slot<T> = {
  status: 'loading' | 'ready' | 'error';
  data?: T;
  asOfUtc?: string;
  stale?: boolean;
  refreshing?: boolean;
  code?: string;
};

type AnySlot = Slot<unknown>;

type DataContextValue = {
  filters: Filters;
  backend: Backend;
  slot: <K extends ContractKey>(key: K) => Slot<ContractPayload<K>['data']>;
  ensure: (keys: readonly ContractKey[], force?: boolean) => Promise<void>;
  refreshing: boolean;
  lastRefreshUtc: string | null;
  failures: number;
};

const DataContext = createContext<DataContextValue | null>(null);

export function useData(): DataContextValue {
  const v = useContext(DataContext);
  if (!v) throw new Error('useData must be used inside DataProvider');
  return v;
}

export function DataProvider({ backend, filters, children }: { backend: Backend; filters: Filters; children: ReactNode }) {
  const fKey = `${filters.fromUtc}|${filters.toUtc}|${filters.agent ?? ''}`;
  const [slots, setSlots] = useState<Record<string, AnySlot>>({});
  const [pending, setPending] = useState(0);
  const [lastRefreshUtc, setLast] = useState<string | null>(null);
  const ref = useRef(slots);
  useEffect(() => {
    ref.current = slots;
  });
  const inflight = useRef(new Set<string>());
  const sk = useCallback((k: string) => `${k}|${fKey}`, [fKey]);

  const ensure = useCallback(
    async (keys: readonly ContractKey[], force = false) => {
      const need = keys.filter((k) => {
        const s = ref.current[sk(k)];
        return !inflight.current.has(sk(k)) && (force || !s || s.status === 'error');
      });
      if (!need.length) return;
      need.forEach((k) => inflight.current.add(sk(k)));
      setPending((n) => n + 1);
      setSlots((prev) => {
        const next = { ...prev };
        for (const k of need) {
          const old = prev[sk(k)];
          next[sk(k)] = old?.data !== undefined ? { ...old, refreshing: true } : { status: 'loading' };
        }
        return next;
      });
      const applyError = (k: ContractKey, code: string) =>
        setSlots((prev) => {
          const old = prev[sk(k)];
          return { ...prev, [sk(k)]: old?.data !== undefined ? { ...old, status: 'ready', stale: true, refreshing: false, code } : { status: 'error', code } };
        });
      try {
        const results = await backend.refresh(filters, [...need]);
        for (const k of need) {
          const r = results.find((x) => x.key === k);
          if (!r) {
            applyError(k, results[0]?.errorCode ?? 'internal');
            continue;
          }
          const parsed = parseContract(k, r);
          if (parsed.ok) {
            setSlots((prev) => ({ ...prev, [sk(k)]: { status: 'ready', data: parsed.data.data, asOfUtc: parsed.asOfUtc, stale: parsed.stale, refreshing: false, ...(parsed.code ? { code: parsed.code } : {}) } }));
            if (!parsed.stale) setLast(parsed.asOfUtc);
          } else applyError(k, parsed.code);
        }
      } catch (e) {
        for (const k of need) applyError(k, codeFromThrown(e));
      } finally {
        need.forEach((k) => inflight.current.delete(sk(k)));
        setPending((n) => n - 1);
      }
    },
    [backend, filters, sk]
  );

  const slot = useCallback(
    <K extends ContractKey>(key: K) => (slots[sk(key)] ?? { status: 'loading' }) as Slot<ContractPayload<K>['data']>,
    [slots, sk]
  );

  const failures = useMemo(() => Object.entries(slots).filter(([k, s]) => k.endsWith(`|${fKey}`) && (s.status === 'error' || s.stale)).length, [slots, fKey]);

  const value = useMemo(
    () => ({ filters, backend, slot, ensure, refreshing: pending > 0, lastRefreshUtc, failures }),
    [filters, backend, slot, ensure, pending, lastRefreshUtc, failures]
  );
  return <DataContext.Provider value={value}>{children}</DataContext.Provider>;
}

/** Requests the contracts a page needs (once per filter set) and returns their slots. */
export function useEnsure(keys: readonly ContractKey[]): void {
  const { ensure } = useData();
  const k = keys.join(',');
  useEffect(() => {
    void ensure(k.split(',') as ContractKey[]);
  }, [ensure, k]);
}
