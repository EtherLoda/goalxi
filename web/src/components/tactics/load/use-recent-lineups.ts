import { useEffect, useRef, useState } from 'react';
import { fetchRecentLineups, type RecentLineup } from './recent-lineups';

export type RecentLineupsStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface RecentLineupsResult {
  items: RecentLineup[];
  status: RecentLineupsStatus;
  error: string | null;
}

/**
 * Lazily loads the recent lineouts the first time the 加载 step is opened.
 *
 * `enabled` is the gate: the editor mounts on 阵容, and firing two requests
 * per past match on every page load would be wasted work for the majority of
 * visits that never open 加载. Once loaded the result is kept — switching
 * tabs back and forth must not refetch.
 */
export function useRecentLineups(
  teamId: number,
  currentMatchId: number | string,
  enabled: boolean,
  isYouth = false,
): RecentLineupsResult {
  const [items, setItems] = useState<RecentLineup[]>([]);
  const [status, setStatus] = useState<RecentLineupsStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  // Ref, not state: the guard must survive re-renders without triggering one,
  // and StrictMode's double-invoked effect would otherwise fetch twice.
  const requestedKey = useRef<string | null>(null);

  useEffect(() => {
    const key = `${teamId}:${currentMatchId}:${isYouth}`;
    if (!enabled || !teamId || requestedKey.current === key) return;
    requestedKey.current = key;
    let cancelled = false;
    // No synchronous setState here: raising a "loading" flag from the effect
    // body is a cascading render (react-hooks/set-state-in-effect), and the
    // consumers already render the skeleton for `idle` and `loading` alike —
    // "idle" simply means "not started yet".
    fetchRecentLineups(teamId, currentMatchId, undefined, isYouth)
      .then((rows) => {
        if (cancelled) return;
        setItems(rows);
        setStatus('ready');
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setItems([]);
        setError(err instanceof Error ? err.message : String(err));
        setStatus('error');
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, teamId, currentMatchId, isYouth]);

  return { items, status, error };
}
