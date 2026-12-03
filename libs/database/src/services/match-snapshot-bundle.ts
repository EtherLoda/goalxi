/**
 * Match snapshot bundle — post-match storage compaction for SNAPSHOT events.
 *
 * ## Why
 *
 * The engine emits a SNAPSHOT event every ~5 in-game minutes (≈26 per
 * match). They are ~50% of all `match_event` rows and ~55% of its bytes,
 * yet each row is ~1 KB — below Postgres' ~2 KB TOAST threshold, so the
 * JSONB is stored uncompressed, and every row also pays a tuple header
 * plus 3–4 index entries.
 *
 * Snapshots only need to be individual rows while the match is live (the
 * reveal scheduler ticks them out one by one via `is_revealed`). Once the
 * match is settled, the orchestrator's compaction job folds them into a
 * single `match_snapshot_bundle` row (one JSONB array, compressed by TOAST)
 * and deletes the per-row copies. The API read path expands the bundle
 * back into the exact same event list, so clients see no difference.
 *
 * ## Ordering contract
 *
 * The FE (`match-timeline.ts`) is sensitive to the position of a snapshot
 * relative to same-minute events (e.g. `second_half`), and ties on
 * `(phase, minute, second)` are very common. So each bundled item records
 * `afterId` — the id of the non-snapshot event immediately preceding it in
 * the original order (`null` = before every non-snapshot event). Expanding
 * re-inserts each snapshot right after its anchor, which reproduces the
 * original sequence exactly while staying robust to unrelated rows being
 * added or removed later.
 */

export const SNAPSHOT_EVENT_TYPE_NAME = 'snapshot';
export const SNAPSHOT_EVENT_CLASS_ID = 17;
export const SNAPSHOT_DEFAULT_PHASE = 'FIRST_HALF';
export const MATCH_SNAPSHOT_BUNDLE_VERSION = 2;
export const SNAPSHOT_PLAYER_DELTA_KEYS = [
  'p',
  'st',
  'f',
  'ff',
  'pc',
  'sr',
  'em',
] as const;

const round3 = (n: number): number => Math.round(n * 1000) / 1000;
const round2 = (n: number): number => Math.round(n * 100) / 100;

/**
 * One event row as read by the compactor, in original display order.
 * Timestamps are carried as the DB's own `timestamp` text
 * (`YYYY-MM-DDTHH:MI:SS.MS`, no zone) so the bundle is independent of the
 * writer process' timezone — readers parse it exactly like TypeORM parses
 * a `timestamp without time zone` column (as local time).
 */
export interface SnapshotSourceRow {
  id: string;
  typeName: string;
  minute: number;
  second: number;
  clockSeconds?: number | null;
  phase: string;
  lane?: string | null;
  isHome?: boolean | null;
  teamId?: number | null;
  playerId?: number | null;
  relatedPlayerId?: number | null;
  data?: unknown;
  specialtyContributions?: unknown;
  eventClassId: number;
  outcomeId?: number | null;
  outcomeCode?: string | null;
  eventScheduledTime?: string | null;
  isRevealed: boolean;
  createdAt: string;
}

/**
 * A bundled snapshot. Null / undefined fields and v2 constant defaults
 * (`second: 0`, `phase: 'FIRST_HALF'`, `eventClassId: 17`, `isRevealed: true`)
 * are omitted to save bytes and restored on expand.
 */
export type SnapshotBundleItem = Omit<
  SnapshotSourceRow,
  'typeName' | 'second' | 'phase' | 'eventClassId' | 'isRevealed'
> & {
  afterId: string | null;
  second?: number;
  phase?: string;
  eventClassId?: number;
  isRevealed?: boolean;
};

export interface MatchSnapshotBundle {
  v: 1 | 2;
  items: SnapshotBundleItem[];
}

const isSnapshot = (typeName: string | null | undefined): boolean =>
  (typeName ?? '').toLowerCase() === SNAPSHOT_EVENT_TYPE_NAME;

/**
 * Losslessly slim a chronological sequence of snapshot `data` payloads:
 * - rounds `lc.*.pr` / `lc.*.mpr` to 3 decimals
 * - rounds `ps[].ex` to 2 decimals and omits `em: 0`
 * - delta-encodes repeatable `ps[]` keys (`SNAPSHOT_PLAYER_DELTA_KEYS`)
 *   per side + `player.id` so unchanged values are omitted after first sight.
 */
export function slimSnapshotDataList(dataList: unknown[]): unknown[] {
  const seen = {
    h: new Map<number, Record<string, unknown>>(),
    a: new Map<number, Record<string, unknown>>(),
  };

  return dataList.map((rawData) => {
    if (!rawData || typeof rawData !== 'object') return rawData;
    const data = rawData as Record<string, unknown>;
    const outData: Record<string, unknown> = { ...data };

    for (const sideKey of ['h', 'a'] as const) {
      const rawSide = data[sideKey];
      if (!rawSide || typeof rawSide !== 'object') continue;
      const side = rawSide as Record<string, unknown>;
      const outSide: Record<string, unknown> = { ...side };

      if (side.lc && typeof side.lc === 'object') {
        const lc = side.lc as Record<string, unknown>;
        const outLc: Record<string, unknown> = { ...lc };
        for (const lane of ['left', 'center', 'right'] as const) {
          const cell = lc[lane];
          if (cell && typeof cell === 'object') {
            const c = cell as Record<string, unknown>;
            outLc[lane] = {
              ...c,
              ...(typeof c.pr === 'number' ? { pr: round3(c.pr) } : {}),
              ...(typeof c.mpr === 'number' ? { mpr: round3(c.mpr) } : {}),
            };
          }
        }
        outSide.lc = outLc;
      }

      if (Array.isArray(side.ps)) {
        const deltaSet = new Set<string>(SNAPSHOT_PLAYER_DELTA_KEYS);
        outSide.ps = side.ps.map((rawPlayer) => {
          if (!rawPlayer || typeof rawPlayer !== 'object') return rawPlayer;
          const p = rawPlayer as Record<string, unknown>;
          const id = p.id as number | undefined;
          if (typeof id !== 'number') return rawPlayer;

          const norm: Record<string, unknown> = {};
          for (const [k, v] of Object.entries(p)) {
            if (v === undefined) continue;
            if (k === 'em' && v === 0) continue;
            if (k === 'ex' && typeof v === 'number') {
              norm[k] = round2(v);
            } else {
              norm[k] = v;
            }
          }

          const prev = seen[sideKey].get(id);
          if (!prev) {
            const cached: Record<string, unknown> = {};
            for (const k of SNAPSHOT_PLAYER_DELTA_KEYS) {
              if (norm[k] !== undefined) cached[k] = norm[k];
            }
            seen[sideKey].set(id, cached);
            return norm;
          }

          const outPlayer: Record<string, unknown> = { id };
          for (const [k, v] of Object.entries(norm)) {
            if (k === 'id') continue;
            if (!deltaSet.has(k)) {
              outPlayer[k] = v;
              continue;
            }
            if (prev[k] !== v) {
              outPlayer[k] = v;
              prev[k] = v;
            }
          }
          return outPlayer;
        });
      }

      outData[sideKey] = outSide;
    }

    return outData;
  });
}

/**
 * Inverse of `slimSnapshotDataList`: restores omitted delta fields on each
 * snapshot's `h.ps` / `a.ps` in chronological order without mutating inputs.
 */
export function hydrateSnapshotDataList(dataList: unknown[]): unknown[] {
  const seen = {
    h: new Map<number, Record<string, unknown>>(),
    a: new Map<number, Record<string, unknown>>(),
  };

  return dataList.map((rawData) => {
    if (!rawData || typeof rawData !== 'object') return rawData;
    const data = rawData as Record<string, unknown>;
    let changedData = false;
    const outData: Record<string, unknown> = { ...data };

    for (const sideKey of ['h', 'a'] as const) {
      const rawSide = data[sideKey];
      if (!rawSide || typeof rawSide !== 'object') continue;
      const side = rawSide as Record<string, unknown>;
      if (!Array.isArray(side.ps)) continue;

      changedData = true;
      const hydratedPs = side.ps.map((rawPlayer) => {
        if (!rawPlayer || typeof rawPlayer !== 'object') return rawPlayer;
        const p = rawPlayer as Record<string, unknown>;
        const id = p.id as number | undefined;
        if (typeof id !== 'number') return rawPlayer;

        const prev = seen[sideKey].get(id);
        const merged: Record<string, unknown> = prev ? { ...prev, ...p } : { ...p };
        const nextCache: Record<string, unknown> = prev ? { ...prev } : {};
        for (const k of SNAPSHOT_PLAYER_DELTA_KEYS) {
          if (merged[k] !== undefined) nextCache[k] = merged[k];
        }
        seen[sideKey].set(id, nextCache);
        return merged;
      });

      outData[sideKey] = { ...side, ps: hydratedPs };
    }

    return changedData ? outData : rawData;
  });
}

/**
 * Hydrate delta-encoded `snapshot` events inside a chronological event array
 * without mutating the input array or non-snapshot entries.
 */
export function hydrateSnapshotEvents<
  T extends { typeName?: string; data?: unknown },
>(events: T[]): T[] {
  const snapIndices: number[] = [];
  const snapData: unknown[] = [];
  for (let i = 0; i < events.length; i++) {
    if (isSnapshot(events[i].typeName)) {
      snapIndices.push(i);
      snapData.push(events[i].data);
    }
  }
  if (snapIndices.length === 0) return events;

  const hydratedData = hydrateSnapshotDataList(snapData);
  const out = events.slice();
  for (let j = 0; j < snapIndices.length; j++) {
    const idx = snapIndices[j];
    const nextData = hydratedData[j];
    if (nextData !== out[idx].data) {
      out[idx] = { ...out[idx], data: nextData };
    }
  }
  return out;
}

/**
 * Build a bundle from the FULL event list of a match, in display order
 * (`ORDER BY phase, minute, second, ctid`). Non-snapshot rows only serve as
 * ordering anchors and are not copied.
 */
export function buildSnapshotBundle(
  orderedRows: SnapshotSourceRow[],
): MatchSnapshotBundle {
  const rawItems: SnapshotBundleItem[] = [];
  let lastNonSnapshotId: string | null = null;

  for (const row of orderedRows) {
    if (!isSnapshot(row.typeName)) {
      lastNonSnapshotId = row.id;
      continue;
    }
    const { typeName: _typeName, ...rest } = row;
    const item: Record<string, unknown> = { afterId: lastNonSnapshotId };
    for (const [key, value] of Object.entries(rest)) {
      if (value === null || value === undefined) continue;
      if (key === 'second' && value === 0) continue;
      if (key === 'phase' && value === SNAPSHOT_DEFAULT_PHASE) continue;
      if (key === 'eventClassId' && value === SNAPSHOT_EVENT_CLASS_ID) continue;
      if (key === 'isRevealed' && value === true) continue;
      item[key] = value;
    }
    rawItems.push(item as SnapshotBundleItem);
  }

  const slimData = slimSnapshotDataList(rawItems.map((i) => i.data));
  const items = rawItems.map((item, idx) =>
    slimData[idx] !== undefined ? { ...item, data: slimData[idx] } : item,
  );

  return { v: MATCH_SNAPSHOT_BUNDLE_VERSION, items };
}

const sameTimeSlot = (
  a: { phase?: string; minute: number; second?: number },
  b: { phase?: string; minute: number; second?: number },
): boolean =>
  a.minute === b.minute &&
  (a.second ?? 0) === (b.second ?? 0) &&
  (a.phase === undefined || b.phase === undefined || a.phase === b.phase);

/**
 * Re-insert bundled snapshots into a match's non-snapshot event list.
 *
 * - If `events` already contains snapshot rows (e.g. the match was
 *   re-simulated after compaction and the compactor hasn't run again yet),
 *   the per-row data is authoritative and the bundle is ignored.
 * - Snapshots sharing the same `(phase, minute, second)` as their anchor
 *   stay immediately after it; snapshots from a later slot are deferred to
 *   the end of that slot so non-snapshot tie-order changes never push a
 *   later-minute snapshot ahead of an earlier-minute event.
 * - An item whose anchor no longer exists falls back to a minute-based
 *   position (before the first event with a later minute).
 */
export function expandSnapshotBundle<
  T extends {
    id: string;
    typeName: string;
    minute: number;
    second?: number;
    phase?: string;
  },
>(
  events: T[],
  bundle: MatchSnapshotBundle | null | undefined,
  toEvent: (item: SnapshotBundleItem) => T,
): T[] {
  const rawItems = bundle?.items ?? [];
  if (rawItems.length === 0) return events;
  if (events.some((e) => isSnapshot(e.typeName))) return events;

  const hydratedData = hydrateSnapshotDataList(rawItems.map((i) => i.data));
  const items: SnapshotBundleItem[] = rawItems.map((item, idx) => ({
    ...item,
    second: item.second ?? 0,
    phase: item.phase ?? SNAPSHOT_DEFAULT_PHASE,
    eventClassId: item.eventClassId ?? SNAPSHOT_EVENT_CLASS_ID,
    isRevealed: item.isRevealed ?? true,
    ...(hydratedData[idx] !== undefined ? { data: hydratedData[idx] } : {}),
  }));

  const leading: T[] = [];
  const byAnchor = new Map<string, SnapshotBundleItem[]>();
  const orphans: SnapshotBundleItem[] = [];
  const ids = new Set(events.map((e) => e.id));

  for (const item of items) {
    if (item.afterId === null || item.afterId === undefined) {
      leading.push(toEvent(item));
    } else if (ids.has(item.afterId)) {
      const list = byAnchor.get(item.afterId) ?? [];
      list.push(item);
      byAnchor.set(item.afterId, list);
    } else {
      orphans.push(item);
    }
  }

  const out: T[] = [...leading];
  let deferred: T[] = [];
  for (let i = 0; i < events.length; i++) {
    const event = events[i];
    out.push(event);
    const anchored = byAnchor.get(event.id);
    if (anchored) {
      for (const item of anchored) {
        if (sameTimeSlot(event, item)) {
          out.push(toEvent(item));
        } else {
          deferred.push(toEvent(item));
        }
      }
    }
    const isSlotEnd =
      i === events.length - 1 || !sameTimeSlot(event, events[i + 1]);
    if (isSlotEnd && deferred.length > 0) {
      out.push(...deferred);
      deferred = [];
    }
  }

  for (const item of orphans) {
    const snapshot = toEvent(item);
    const idx = out.findIndex(
      (e) => !isSnapshot(e.typeName) && e.minute > item.minute,
    );
    if (idx === -1) out.push(snapshot);
    else out.splice(idx, 0, snapshot);
  }

  return out;
}

/**
 * Parse a bundled `timestamp` string the same way TypeORM/node-pg parse a
 * `timestamp without time zone` column: as local time.
 */
export function parseBundleTimestamp(
  value: string | null | undefined,
): Date | undefined {
  if (!value) return undefined;
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?$/.exec(
    value,
  );
  if (!m) {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? undefined : d;
  }
  return new Date(
    Number(m[1]),
    Number(m[2]) - 1,
    Number(m[3]),
    Number(m[4]),
    Number(m[5]),
    Number(m[6]),
    Number((m[7] ?? '0').padEnd(3, '0')),
  );
}
