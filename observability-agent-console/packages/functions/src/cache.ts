/** Per-instance, in-memory snapshot cache. Holds only validated contract JSON, never tokens, questions or raw answers. */
export type Snapshot = { payloadJson: string; asOfUtc: string };

const store = new Map<string, Snapshot>();
const MAX_ENTRIES = 200;

export function cacheKey(key: string, filters: { fromUtc: string; toUtc: string; agent?: string | undefined }): string {
  return `${key}|${filters.fromUtc}|${filters.toUtc}|${filters.agent ?? ''}`;
}

export function getSnapshot(k: string): Snapshot | undefined {
  return store.get(k);
}

export function putSnapshot(k: string, payloadJson: string, now = new Date()): Snapshot {
  const snap = { payloadJson, asOfUtc: now.toISOString() };
  store.delete(k);
  store.set(k, snap);
  while (store.size > MAX_ENTRIES) {
    const oldest = store.keys().next().value;
    if (oldest === undefined) break;
    store.delete(oldest);
  }
  return snap;
}

export function clearSnapshots(): void {
  store.clear();
}

/** Runs tasks with bounded concurrency, preserving input order. */
export async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i] as T);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}
