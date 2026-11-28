/**
 * Lightweight in-memory SWR + TTL + singleflight + LRU client cache.
 *
 * Avoids adding an external query library while giving league pages instant
 * back/tab navigation, stale-while-revalidate background refreshes, and
 * concurrent request deduplication.
 */

export interface CacheEntryOptions<T> {
  /** Duration while cached data is considered fresh (no network request). */
  staleTimeMs: number;
  /** Duration before an unused entry is evicted completely. Defaults to max(staleTimeMs * 4, 60_000). */
  gcTimeMs?: number;
  /** Invoked when a stale entry completes a background revalidation. */
  onRevalidate?: (freshData: T) => void;
}

interface CacheRecord<T = unknown> {
  data: T;
  fetchedAt: number;
  staleTimeMs: number;
  gcTimeMs: number;
}

export const LEAGUE_CACHE_TTL = {
  league: { staleTimeMs: 10 * 60 * 1000, gcTimeMs: 30 * 60 * 1000 },
  overview: { staleTimeMs: 45 * 1000, gcTimeMs: 5 * 60 * 1000 },
  fixtures: { staleTimeMs: 60 * 1000, gcTimeMs: 10 * 60 * 1000 },
  teamStatus: { staleTimeMs: 60 * 1000, gcTimeMs: 5 * 60 * 1000 },
  news: { staleTimeMs: 60 * 1000, gcTimeMs: 5 * 60 * 1000 },
  visits: { staleTimeMs: 30 * 1000, gcTimeMs: 2 * 60 * 1000 },
  statsCurrent: { staleTimeMs: 2 * 60 * 1000, gcTimeMs: 10 * 60 * 1000 },
  statsHistory: { staleTimeMs: 30 * 60 * 1000, gcTimeMs: 60 * 60 * 1000 },
  pastSeasons: { staleTimeMs: 10 * 60 * 1000, gcTimeMs: 30 * 60 * 1000 },
} as const;

const MAX_CACHE_ENTRIES = 200;

const store = new Map<string, CacheRecord>();
const inFlight = new Map<string, Promise<unknown>>();

function touchLru(key: string, record: CacheRecord): void {
  store.delete(key);
  store.set(key, record);
  while (store.size > MAX_CACHE_ENTRIES) {
    const oldestKey = store.keys().next().value;
    if (oldestKey === undefined) break;
    store.delete(oldestKey);
  }
}

export function getCachedEntry<T>(
  key: string,
): { data: T; isStale: boolean } | null {
  const record = store.get(key);
  if (!record) return null;

  const age = Date.now() - record.fetchedAt;
  if (age > record.gcTimeMs) {
    store.delete(key);
    return null;
  }

  touchLru(key, record);
  return {
    data: record.data as T,
    isStale: age > record.staleTimeMs,
  };
}

export function setCachedEntry<T>(
  key: string,
  data: T,
  staleTimeMs: number,
  gcTimeMs?: number,
): void {
  const resolvedGc = gcTimeMs ?? Math.max(staleTimeMs * 4, 60_000);
  touchLru(key, {
    data,
    fetchedAt: Date.now(),
    staleTimeMs,
    gcTimeMs: resolvedGc,
  });
}

function runDeduped<T>(
  key: string,
  fetcher: () => Promise<T>,
  staleTimeMs: number,
  gcTimeMs?: number,
): Promise<T> {
  const existing = inFlight.get(key) as Promise<T> | undefined;
  if (existing) {
    return existing;
  }

  const pending = fetcher()
    .then((data) => {
      setCachedEntry(key, data, staleTimeMs, gcTimeMs);
      return data;
    })
    .finally(() => {
      inFlight.delete(key);
    });

  inFlight.set(key, pending);
  return pending;
}

export async function fetchCached<T>(
  key: string,
  fetcher: () => Promise<T>,
  options: CacheEntryOptions<T>,
): Promise<T> {
  const hit = getCachedEntry<T>(key);

  if (hit && !hit.isStale) {
    return hit.data;
  }

  if (hit && hit.isStale) {
    void runDeduped(key, fetcher, options.staleTimeMs, options.gcTimeMs)
      .then((fresh) => {
        options.onRevalidate?.(fresh);
      })
      .catch(() => undefined);
    return hit.data;
  }

  return runDeduped(key, fetcher, options.staleTimeMs, options.gcTimeMs);
}

export function prefetchCached<T>(
  key: string,
  fetcher: () => Promise<T>,
  options: Pick<CacheEntryOptions<T>, "staleTimeMs" | "gcTimeMs">,
): void {
  const hit = getCachedEntry<T>(key);
  if (hit && !hit.isStale) return;
  void runDeduped(key, fetcher, options.staleTimeMs, options.gcTimeMs).catch(
    () => undefined,
  );
}

export function invalidateCache(prefix?: string): void {
  if (!prefix) {
    store.clear();
    return;
  }
  for (const key of Array.from(store.keys())) {
    if (key.startsWith(prefix)) {
      store.delete(key);
    }
  }
}

export function clearClientCache(): void {
  store.clear();
  inFlight.clear();
}
