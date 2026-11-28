import {
  clearClientCache,
  fetchCached,
  getCachedEntry,
  invalidateCache,
  setCachedEntry,
} from './client-cache';

describe('client-cache', () => {
  beforeEach(() => {
    clearClientCache();
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-11-28T00:00:00Z'));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('returns fresh cached entry without re-fetching', async () => {
    const fetcher = jest.fn().mockResolvedValue({ count: 1 });

    const first = await fetchCached('k:1', fetcher, { staleTimeMs: 10_000 });
    jest.advanceTimersByTime(5_000);
    const second = await fetchCached('k:1', fetcher, { staleTimeMs: 10_000 });

    expect(first).toEqual({ count: 1 });
    expect(second).toEqual({ count: 1 });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('serves stale entry immediately and triggers background revalidation', async () => {
    const fetcher = jest
      .fn()
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 2 });
    const onRevalidate = jest.fn();

    await fetchCached('k:swr', fetcher, {
      staleTimeMs: 10_000,
      gcTimeMs: 60_000,
    });

    jest.advanceTimersByTime(15_000);

    const stale = await fetchCached('k:swr', fetcher, {
      staleTimeMs: 10_000,
      gcTimeMs: 60_000,
      onRevalidate,
    });

    expect(stale).toEqual({ count: 1 });
    // Flush microtasks for background revalidation (.then/.finally/.then)
    for (let i = 0; i < 6; i++) {
      await Promise.resolve();
    }

    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(onRevalidate).toHaveBeenCalledWith({ count: 2 });
    expect(getCachedEntry('k:swr')?.data).toEqual({ count: 2 });
  });

  it('deduplicates concurrent in-flight fetches and does not cache rejections', async () => {
    let rejectFn!: (err: Error) => void;
    const failingFetcher = jest.fn(
      () =>
        new Promise((_, reject) => {
          rejectFn = reject;
        }),
    );

    const p1 = fetchCached('k:err', failingFetcher, { staleTimeMs: 10_000 });
    const p2 = fetchCached('k:err', failingFetcher, { staleTimeMs: 10_000 });
    expect(failingFetcher).toHaveBeenCalledTimes(1);

    rejectFn(new Error('network error'));
    await expect(p1).rejects.toThrow('network error');
    await expect(p2).rejects.toThrow('network error');
    expect(getCachedEntry('k:err')).toBeNull();
  });

  it('supports prefix invalidation and LRU eviction at max capacity', () => {
    for (let i = 0; i < 205; i++) {
      setCachedEntry(`item:${i}`, i, 60_000);
    }

    expect(getCachedEntry('item:0')).toBeNull();
    expect(getCachedEntry('item:204')?.data).toBe(204);

    invalidateCache('item:20');
    expect(getCachedEntry('item:204')).toBeNull();
    expect(getCachedEntry('item:100')?.data).toBe(100);
  });
});
