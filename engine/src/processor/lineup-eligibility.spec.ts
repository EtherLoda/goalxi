import {
  resolveMatchLineup,
  type ResolveMatchLineupInput,
} from './lineup-eligibility';

describe('resolveMatchLineup (pre-match eligibility & bench replacement)', () => {
  const mkSimPlayer = (id: number, isGk = false) =>
    ({
      id,
      name: `P${id}`,
      isGoalkeeper: isGk,
    }) as any;

  const buildBaseInput = () => {
    const lineup: Record<string, number> = {
      GK: 1,
      CB: 2,
      LB: 3,
      CM: 4,
      CF: 5,
      BENCH_GK: 11,
      BENCH_CB: 12,
      BENCH_CF: 15,
    };
    const playersById = new Map<number, any>([
      [1, { id: 1, teamId: 10, injuryState: null, suspendedMatches: 0 }],
      [2, { id: 2, teamId: 10, injuryState: null, suspendedMatches: 0 }],
      [3, { id: 3, teamId: 10, injuryState: null, suspendedMatches: 0 }],
      [4, { id: 4, teamId: 10, injuryState: null, suspendedMatches: 0 }],
      [5, { id: 5, teamId: 10, injuryState: null, suspendedMatches: 0 }],
      [11, { id: 11, teamId: 10, injuryState: null, suspendedMatches: 0 }],
      [12, { id: 12, teamId: 10, injuryState: null, suspendedMatches: 0 }],
      [15, { id: 15, teamId: 10, injuryState: null, suspendedMatches: 0 }],
    ]);
    const simPlayerById = new Map<number, any>(
      [...playersById.keys()].map((id) => [id, mkSimPlayer(id, id === 1 || id === 11)]),
    );
    const isGkById = new Map<number, boolean>(
      [...playersById.keys()].map((id) => [id, id === 1 || id === 11]),
    );

    return {
      expectedTeamId: 10,
      isYouthMatch: false,
      isCompetitiveSenior: true,
      lineup,
      starterIds: [1, 2, 3, 4, 5],
      benchEntries: [
        { slot: 'BENCH_GK', id: 11 },
        { slot: 'BENCH_CB', id: 12 },
        { slot: 'BENCH_CF', id: 15 },
      ],
      subIds: [15],
      instructions: [],
      playersById,
      youthEntityById: new Map(),
      simPlayerById,
      isGkById,
      slotKeyFor: (l: Record<string, number> | null | undefined, pid: number) =>
        Object.entries(l ?? {}).find(([, id]) => id === pid)?.[0] ?? 'ST',
      normalizePositionKey: (k: string) => k,
      onExclude: undefined as ResolveMatchLineupInput['onExclude'],
    };
  };

  it('excludes severely injured, suspended, released, and transferred starters and promotes matching bench replacements', () => {
    const input = buildBaseInput();
    // 1 (GK): severe injury -> replaced by BENCH_GK (11)
    input.playersById.get(1)!.injuryState = 'severe';
    // 2 (CB): transferred to team 99 -> replaced by BENCH_CB (12)
    input.playersById.get(2)!.teamId = 99;
    // 5 (CF): released (missing from DB / simPlayerById) -> replaced by BENCH_CF (15)
    input.playersById.delete(5);
    input.simPlayerById.delete(5);
    // 3 (LB): minor injury -> STILL ELIGIBLE (plays at 95%)
    input.playersById.get(3)!.injuryState = 'minor';

    const excluded: Array<{ pid: number; reason: string }> = [];
    input.onExclude = (pid, _slot, reason) => excluded.push({ pid, reason });

    const res = resolveMatchLineup(input);

    expect(excluded).toEqual([
      { pid: 1, reason: 'severe_injury' },
      { pid: 2, reason: 'transferred_away' },
      { pid: 5, reason: 'missing_or_released' },
    ]);
    expect(res.starters.map((s) => [(s.player as any).id, s.positionKey])).toEqual([
      [11, 'GK'],
      [12, 'CB'],
      [3, 'LB'],
      [4, 'CM'],
      [15, 'CF'],
    ]);
    expect([...res.promotedBenchIds]).toEqual([11, 12, 15]);
    // Promoted bench players must not remain in eligibleSubIds
    expect(res.eligibleSubIds).toEqual([]);
  });

  it('excludes suspended starters in official senior matches, but allows them in friendlies', () => {
    const official = buildBaseInput();
    official.playersById.get(5)!.suspendedMatches = 1;
    const resOfficial = resolveMatchLineup(official);
    expect(resOfficial.starters.map((s) => (s.player as any).id)).toContain(15);
    expect(resOfficial.starters.map((s) => (s.player as any).id)).not.toContain(5);

    const friendly = buildBaseInput();
    friendly.isCompetitiveSenior = false;
    friendly.playersById.get(5)!.suspendedMatches = 1;
    const resFriendly = resolveMatchLineup(friendly);
    expect(resFriendly.starters.map((s) => (s.player as any).id)).toContain(5);
  });

  it('never promotes an unavailable bench player and filters stale swap/move instructions', () => {
    const input = buildBaseInput();
    // Starter 2 (CB) is suspended; BENCH_CB (12) was transferred away; BENCH_CF (15) is fit.
    input.playersById.get(2)!.suspendedMatches = 2;
    input.playersById.get(12)!.teamId = 77;
    input.instructions = [
      // References promoted player 15 as incoming sub -> must be dropped
      { minute: 60, type: 'swap', playerId: 4, newPlayerId: 15 },
      // References transferred player 12 as incoming sub -> must be dropped
      { minute: 70, type: 'swap', playerId: 4, newPlayerId: 12 },
      // References excluded starter 2 as mover -> must be dropped
      { minute: 50, type: 'move', playerId: 2, newPosition: 'DM' },
      // Valid move for starter 4 -> kept
      { minute: 55, type: 'move', playerId: 4, newPosition: 'AM' },
    ];

    const res = resolveMatchLineup(input);

    // Skipped transferred bench player 12 and fell back to fit outfield bench player 15
    expect(res.starters.map((s) => (s.player as any).id)).toContain(15);
    expect(res.starters.map((s) => (s.player as any).id)).not.toContain(12);
    expect(res.eligibleInstructions).toEqual([
      { minute: 55, type: 'move', playerId: 4, newPosition: 'AM' },
    ]);
    // Bench GK 11 is still eligible in sub pool; transferred 12 and promoted 15 are not
    expect(res.eligibleSubIds).toEqual([11]);
  });

  it('handles youth match eligibility (excludes injured or promoted/released youth players)', () => {
    const input = buildBaseInput();
    input.isYouthMatch = true;
    input.playersById = new Map();
    input.youthEntityById = new Map<number, any>([
      [1, { id: 1, academyId: 100, injuryWeeks: 0, injuryState: null }],
      [2, { id: 2, academyId: null, injuryWeeks: 0, injuryState: null }], // promoted out
      [3, { id: 3, academyId: 100, injuryWeeks: 2, injuryState: 'severe' }], // injured
      [4, { id: 4, academyId: 100, injuryWeeks: 0, injuryState: null }],
      [5, { id: 5, academyId: 100, injuryWeeks: 0, injuryState: null }],
      [11, { id: 11, academyId: 100, injuryWeeks: 0, injuryState: null }],
      [12, { id: 12, academyId: 100, injuryWeeks: 0, injuryState: null }],
      [15, { id: 15, academyId: 100, injuryWeeks: 0, injuryState: null }],
    ]);

    const res = resolveMatchLineup(input);

    expect(res.starters.map((s) => (s.player as any).id)).toEqual([1, 12, 15, 4, 5]);
    expect([...res.excludedStarterIds]).toEqual([2, 3]);
  });
});
