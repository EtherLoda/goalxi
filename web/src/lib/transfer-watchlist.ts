"use client";

import { useCallback, useEffect, useState } from "react";
import { api, type TransferAuction, type TransferWatchItem } from "@/lib/api";

/**
 * Transfer interest list (意向), stored server-side (`/transfer/watch`).
 * One shared in-memory copy per tab; every hook instance re-syncs on the
 * change event so the market star and the shortlist stay in step.
 */
export type WatchEntry = TransferWatchItem;

const EVENT = "goalxi:transfer-watchlist";
let cache: WatchEntry[] | null = null;
let inflight: Promise<WatchEntry[]> | null = null;

function publish(list: WatchEntry[]) {
  cache = list;
  window.dispatchEvent(new Event(EVENT));
}

async function load(force = false): Promise<WatchEntry[]> {
  if (cache && !force) return cache;
  if (!inflight) {
    inflight = api.transfers.watch
      .list()
      .then((l) => {
        publish(l);
        return l;
      })
      .finally(() => {
        inflight = null;
      });
  }
  return inflight;
}

export function useTransferWatchlist(teamId: number | string | null | undefined) {
  const [list, setList] = useState<WatchEntry[]>(cache ?? []);

  useEffect(() => {
    if (!teamId) return;
    const sync = () => setList(cache ?? []);
    window.addEventListener(EVENT, sync);
    load(true).catch(() => null);
    return () => window.removeEventListener(EVENT, sync);
  }, [teamId]);

  const isWatched = useCallback(
    (auctionId: number) => list.some((e) => e.auctionId === auctionId),
    [list],
  );

  const toggle = useCallback(async (auction: TransferAuction) => {
    const current = cache ?? [];
    if (current.some((e) => e.auctionId === auction.id)) {
      publish(current.filter((e) => e.auctionId !== auction.id));
      try {
        await api.transfers.watch.remove(auction.id);
      } catch {
        publish(current);
      }
      return;
    }
    try {
      const row = await api.transfers.watch.add(auction.id);
      publish([...(cache ?? []).filter((e) => e.auctionId !== row.auctionId), row]);
    } catch (err) {
      console.error(err);
    }
  }, []);

  const remove = useCallback(async (auctionId: number) => {
    const current = cache ?? [];
    publish(current.filter((e) => e.auctionId !== auctionId));
    try {
      await api.transfers.watch.remove(auctionId);
    } catch {
      publish(current);
    }
  }, []);

  const clearEnded = useCallback(async () => {
    await api.transfers.watch.clearEnded().catch(() => null);
    await load(true).catch(() => null);
  }, []);

  return { list, isWatched, toggle, remove, clearEnded };
}
