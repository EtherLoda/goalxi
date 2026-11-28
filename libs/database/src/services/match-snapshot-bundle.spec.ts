import {
  buildSnapshotBundle,
  expandSnapshotBundle,
  hydrateSnapshotEvents,
  MATCH_SNAPSHOT_BUNDLE_VERSION,
  MatchSnapshotBundle,
  parseBundleTimestamp,
  SnapshotBundleItem,
  SnapshotSourceRow,
} from './match-snapshot-bundle';

type Ev = { id: string; typeName: string; minute: number; data?: unknown };

const row = (
  id: string,
  typeName: string,
  minute: number,
  extra: Partial<SnapshotSourceRow> = {},
): SnapshotSourceRow => ({
  id,
  typeName,
  minute,
  second: 0,
  phase: 'FIRST_HALF',
  eventClassId: typeName === 'snapshot' ? 17 : 3,
  isRevealed: true,
  createdAt: '2026-11-28T20:00:00.000',
  ...extra,
});

const toEvent = (item: SnapshotBundleItem): Ev => ({
  id: item.id,
  typeName: 'snapshot',
  minute: item.minute,
  data: item.data,
});

describe('match-snapshot-bundle', () => {
  // Mirrors real tie patterns seen in the DB: `snapshot,second_half,snapshot`,
  // `goal,snapshot`, kickoff group ending in a snapshot.
  const original: SnapshotSourceRow[] = [
    row('k', 'kickoff', 0),
    row('s0', 'snapshot', 0, { data: { m: 0 } }),
    row('g', 'goal', 45),
    row('s45', 'snapshot', 45, { data: { m: 45 } }),
    row('s46a', 'snapshot', 46, { data: { m: 46 } }),
    row('sh', 'second_half', 46),
    row('s46b', 'snapshot', 46, { data: { m: 46.5 } }),
    row('ft', 'full_time', 90),
  ];
  const nonSnap = (rows: SnapshotSourceRow[]): Ev[] =>
    rows
      .filter((r) => r.typeName !== 'snapshot')
      .map((r) => ({ id: r.id, typeName: r.typeName, minute: r.minute }));

  it('records the preceding non-snapshot event as the anchor', () => {
    const bundle = buildSnapshotBundle(original);
    expect(bundle.v).toBe(MATCH_SNAPSHOT_BUNDLE_VERSION);
    expect(bundle.items.map((i) => [i.id, i.afterId])).toEqual([
      ['s0', 'k'],
      ['s45', 'g'],
      ['s46a', 'g'],
      ['s46b', 'sh'],
    ]);
  });

  it('omits null fields and the typeName', () => {
    const bundle = buildSnapshotBundle([
      row('s', 'snapshot', 5, { lane: null, teamId: undefined, clockSeconds: 300 }),
    ]);
    const item = bundle.items[0] as unknown as Record<string, unknown>;
    expect(item).not.toHaveProperty('lane');
    expect(item).not.toHaveProperty('teamId');
    expect(item).not.toHaveProperty('typeName');
    expect(item.clockSeconds).toBe(300);
    expect(item.afterId).toBeNull();
  });

  it('round-trips to the exact original order', () => {
    const bundle = buildSnapshotBundle(original);
    const expanded = expandSnapshotBundle(nonSnap(original), bundle, toEvent);
    expect(expanded.map((e) => e.id)).toEqual(original.map((r) => r.id));
    expect(expanded.find((e) => e.id === 's46b')?.data).toEqual({ m: 46.5 });
  });

  it('places snapshots that precede every event at the start', () => {
    const rows = [row('s0', 'snapshot', 0), row('k', 'kickoff', 0)];
    const expanded = expandSnapshotBundle(
      nonSnap(rows),
      buildSnapshotBundle(rows),
      toEvent,
    );
    expect(expanded.map((e) => e.id)).toEqual(['s0', 'k']);
  });

  it('ignores the bundle when snapshot rows are still present', () => {
    const events: Ev[] = [
      { id: 'k', typeName: 'kickoff', minute: 0 },
      { id: 'new', typeName: 'snapshot', minute: 0 },
    ];
    const expanded = expandSnapshotBundle(
      events,
      buildSnapshotBundle(original),
      toEvent,
    );
    expect(expanded).toBe(events);
  });

  it('falls back to minute order when the anchor is gone', () => {
    const bundle = buildSnapshotBundle(original);
    const events = nonSnap(original).filter((e) => e.id !== 'g');
    const ids = expandSnapshotBundle(events, bundle, toEvent).map((e) => e.id);
    expect(ids).toEqual(['k', 's0', 's45', 'sh', 's46b', 's46a', 'ft']);
  });

  it('defers later-slot snapshots past tied anchor peers while keeping same-slot snapshots adjacent', () => {
    // Compaction saw: save (6') -> goal (6') -> s6 (6') -> s10 (10')
    const bundle = buildSnapshotBundle([
      row('save6', 'save', 6),
      row('goal6', 'goal', 6),
      row('s6', 'snapshot', 6),
      row('s10', 'snapshot', 10),
    ]);
    // DB read without ctid tiebreaker returns the anchor (goal6) first:
    const reorderedNonSnap: Ev[] = [
      { id: 'goal6', typeName: 'goal', minute: 6 },
      { id: 'save6', typeName: 'save', minute: 6 },
    ];
    const expanded = expandSnapshotBundle(reorderedNonSnap, bundle, toEvent);
    expect(expanded.map((e) => e.id)).toEqual(['goal6', 's6', 'save6', 's10']);
  });

  it('returns events untouched without a bundle', () => {
    const events = nonSnap(original);
    expect(expandSnapshotBundle(events, null, toEvent)).toBe(events);
  });

  it('parses bundle timestamps as local time', () => {
    const d = parseBundleTimestamp('2026-11-28T20:05:07.123');
    expect(d?.getFullYear()).toBe(2026);
    expect(d?.getMonth()).toBe(10);
    expect(d?.getHours()).toBe(20);
    expect(d?.getMilliseconds()).toBe(123);
    expect(parseBundleTimestamp(null)).toBeUndefined();
  });

  it('v2 omits constant item defaults and restores them on expand', () => {
    const bundle = buildSnapshotBundle([
      row('s0', 'snapshot', 0),
      row('s95', 'snapshot', 95, {
        second: 12,
        phase: 'EXTRA_TIME_FIRST_HALF',
        isRevealed: false,
      }),
    ]);
    expect(bundle.v).toBe(2);
    const i0 = bundle.items[0] as unknown as Record<string, unknown>;
    expect(i0).not.toHaveProperty('second');
    expect(i0).not.toHaveProperty('phase');
    expect(i0).not.toHaveProperty('eventClassId');
    expect(i0).not.toHaveProperty('isRevealed');

    const restored: Array<Record<string, unknown>> = [];
    expandSnapshotBundle([], bundle, (item) => {
      restored.push(item as unknown as Record<string, unknown>);
      return { id: item.id, typeName: 'snapshot', minute: item.minute };
    });
    expect(restored[0]).toMatchObject({
      id: 's0',
      second: 0,
      phase: 'FIRST_HALF',
      eventClassId: 17,
      isRevealed: true,
    });
    expect(restored[1]).toMatchObject({
      id: 's95',
      second: 12,
      phase: 'EXTRA_TIME_FIRST_HALF',
      eventClassId: 17,
      isRevealed: false,
    });
  });

  it('slims pr/mpr/ex, omits em=0, delta-encodes ps, and hydrates back losslessly', () => {
    const snap0 = row('s0', 'snapshot', 0, {
      data: {
        h: {
          gk: 70,
          lc: {
            left: { att: 1, ps_: 1, pr: 0.5992449733653219, mpr: 0.49709014557398395 },
            center: { att: 0, ps_: 0, pr: 0, mpr: 0 },
            right: { att: 0, ps_: 0, pr: 0, mpr: 0 },
          },
          ps: [
            { id: 1, p: 'GK', n: 'Keeper', o: 35, ex: 3.84636136, age: 24, ad: 12, st: 3, f: 3, ff: 1, pc: 40, sr: 8, em: 0 },
            { id: 2, p: 'CB', n: 'RedGuy', o: 30, ex: 2.1, age: 22, ad: 1, st: 3, f: 3, ff: 1, pc: 30, sr: 6, em: 0 },
          ],
        },
        a: { gk: 68, ps: [] },
      },
    });
    const snap5 = row('s5', 'snapshot', 5, {
      data: {
        h: {
          gk: 70,
          lc: {
            left: { att: 2, ps_: 1, pr: 0.5123456, mpr: 0.488888 },
            center: { att: 0, ps_: 0, pr: 0, mpr: 0 },
            right: { att: 0, ps_: 0, pr: 0, mpr: 0 },
          },
          ps: [
            { id: 1, p: 'GK', st: 2.9, f: 3, ff: 1, pc: 40, sr: 8, em: 0 },
            // player 2 sent off (omitted)
            // player 3 subbed on
            { id: 3, p: 'CB', n: 'Sub', o: 28, ex: 1.2345, age: 20, ad: 5, st: 3, f: 3, ff: 1, pc: 29, sr: 5.5, em: 5 },
          ],
        },
        a: { gk: 68, ps: [] },
      },
    });
    const snap10 = row('s10', 'snapshot', 10, {
      data: {
        h: {
          gk: 70,
          ps: [
            { id: 1, p: 'GK', st: 2.8, f: 3, ff: 0.99, pc: 39.6, sr: 8, em: 0 },
            { id: 3, p: 'CBL', st: 2.9, f: 3, ff: 1, pc: 29, sr: 5.5, em: 5 },
          ],
        },
        a: { gk: 68, ps: [] },
      },
    });

    const bundle = buildSnapshotBundle([snap0, snap5, snap10]);
    const b0 = (bundle.items[0].data as any).h;
    const b1 = (bundle.items[1].data as any).h;
    const b2 = (bundle.items[2].data as any).h;

    expect(b0.lc.left.pr).toBe(0.599);
    expect(b0.lc.left.mpr).toBe(0.497);
    expect(b0.ps[0].ex).toBe(3.85);
    expect(b0.ps[0]).not.toHaveProperty('em');

    // snap5: only st changed for id=1; sub id=3 keeps em=5
    expect(b1.ps[0]).toEqual({ id: 1, st: 2.9 });
    expect(b1.ps[1]).toMatchObject({ id: 3, em: 5, ex: 1.23 });

    // snap10: id=3 moved to CBL & st dropped; em=5 omitted as unchanged
    expect(b2.ps[1]).toEqual({ id: 3, p: 'CBL', st: 2.9 });

    const expanded = expandSnapshotBundle([], bundle, toEvent);
    const e0 = (expanded[0].data as any).h;
    const e1 = (expanded[1].data as any).h;
    const e2 = (expanded[2].data as any).h;

    expect(e1.ps).toEqual([
      { id: 1, p: 'GK', st: 2.9, f: 3, ff: 1, pc: 40, sr: 8 },
      { id: 3, p: 'CB', n: 'Sub', o: 28, ex: 1.23, age: 20, ad: 5, st: 3, f: 3, ff: 1, pc: 29, sr: 5.5, em: 5 },
    ]);
    // Red-carded player 2 is NOT resurrected
    expect(e1.ps.map((p: any) => p.id)).toEqual([1, 3]);
    expect(e2.ps[1]).toEqual({ id: 3, p: 'CBL', st: 2.9, f: 3, ff: 1, pc: 29, sr: 5.5, em: 5 });
    expect(e0.lc.left.pr).toBe(0.599);
  });

  it('remains backward-compatible with v1 bundles and hydrates uncompacted events', () => {
    const legacyV1: MatchSnapshotBundle = {
      v: 1,
      items: [
        {
          id: 's0',
          afterId: null,
          minute: 0,
          second: 0,
          phase: 'FIRST_HALF',
          eventClassId: 17,
          isRevealed: true,
          createdAt: '2026-11-28T20:00:00.000',
          data: { h: { gk: 70, ps: [{ id: 1, p: 'GK', ff: 1, sr: 8, em: 0 }] }, a: { gk: 68, ps: [] } },
        },
      ],
    };
    const expanded = expandSnapshotBundle([], legacyV1, toEvent);
    expect((expanded[0].data as any).h.ps[0]).toEqual({ id: 1, p: 'GK', ff: 1, sr: 8, em: 0 });

    const uncompacted = [
      { id: 'k', typeName: 'kickoff', data: {} },
      { id: 's0', typeName: 'snapshot', data: { h: { ps: [{ id: 1, p: 'GK', f: 3, ff: 1, sr: 8 }] }, a: { ps: [] } } },
      { id: 's5', typeName: 'snapshot', data: { h: { ps: [{ id: 1, sr: 7.5 }] }, a: { ps: [] } } },
    ];
    const hydrated = hydrateSnapshotEvents(uncompacted);
    expect((hydrated[2].data as any).h.ps[0]).toEqual({ id: 1, p: 'GK', f: 3, ff: 1, sr: 7.5 });
    // Input untouched
    expect((uncompacted[2].data as any).h.ps[0]).toEqual({ id: 1, sr: 7.5 });
  });
});
