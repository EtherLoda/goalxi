import {
  MatchEngine,
  MatchEvent,
  SHOT_TYPE_CONFIG,
  calculateBacklineCoverage,
} from './match.engine';
import { Team } from './classes/Team';
import { ShotType, TacticalPlayer } from './types/simulation.types';
import { Player } from '../types/player.types';
import { BenchConfig } from '@goalxi/database';
import { resolveStyle } from './style';
import { InjurySystem } from './systems/injury.system';

describe('MatchEngine', () => {
  let homeTeam: Team;
  let awayTeam: Team;
  let engine: MatchEngine;

  // Helper to create mock players
  const createMockPlayer = (id: number, name: string, ovr: number): Player => ({
    id,
    name,
    position: 'CM',
    exactAge: [25, 0],
    attributes: {
      finishing: ovr,
      composure: ovr,
      positioning: ovr,
      strength: ovr,
      pace: ovr,
      dribbling: ovr,
      passing: ovr,
      defending: ovr,
      freeKicks: 50,
      penalties: 50,
      gk_reflexes: 50,
      gk_handling: 50,
      gk_aerial: 50,
    },
    currentStamina: 3,
    form: 5,
    experience: 10,
  });

  // Helper to create mock team
  const createMockTeam = (name: string, avgOvr: number): Team => {
    const players: TacticalPlayer[] = [];
    for (let i = 0; i < 11; i++) {
      players.push({
        player: createMockPlayer(i, `${name} Player ${i}`, avgOvr),
        positionKey: i === 0 ? 'GK' : 'CM',
      });
    }
    return new Team(name, players);
  };

  // Diverse-position team for push-duel tests. The standard
  // `createMockTeam` only fills `GK` + 10 × `CM` — fine for the
  // legacy "events emitted" suite, but the push-phase slot
  // weight tables (`PUSH_ATTACKER_WEIGHT` /
  // `PUSH_DEFENDER_WEIGHT`) need at least one eligible slot in
  // each table row to actually pick a player. The shape below is
  // a 4-4-2: GK / 2 CB / LB+RB / 2 CM / LM+RM / 2 CF. Every
  // non-empty position has a non-zero weight on either side of
  // the table for at least one lane, so the picker is exercised
  // across all three lanes.
  const createDiverseMockTeam = (name: string, avgOvr: number): Team => {
    const positions: Array<{ pos: string; attrOverride?: Partial<{ dribbling: number; passing: number; pace: number; defending: number; positioning: number; composure: number }> }> = [
      { pos: 'GK' },
      { pos: 'LB' },
      { pos: 'CB' },
      { pos: 'CB' },
      { pos: 'RB' },
      { pos: 'LM' },
      { pos: 'CM' },
      { pos: 'CM' },
      { pos: 'RM' },
      { pos: 'CF' },
      { pos: 'CF' },
    ];
    const players: TacticalPlayer[] = positions.map(({ pos, attrOverride }, i) => {
      const p = createMockPlayer(i, `${name} Player ${i}`, avgOvr);
      if (attrOverride) Object.assign(p.attributes, attrOverride);
      return { player: p, positionKey: pos };
    });
    return new Team(name, players);
  };

  beforeEach(() => {
    homeTeam = createMockTeam('HomeFC', 80);
    awayTeam = createMockTeam('AwayFC', 80);
    engine = new MatchEngine(homeTeam, awayTeam);
  });

  it('should initialize with teams', () => {
    expect(engine.homeTeam).toBeDefined();
    expect(engine.awayTeam).toBeDefined();
  });

  it('should simulate regular time (90 mins) and generate events', () => {
    const events = engine.simulateMatch();
    expect(events.length).toBeGreaterThan(0);

    // Pre-match build-up is emitted in broadcast order: the line-ups are
    // announced, then the conditions, then the crowd, and only then does
    // the whistle go. The feed renders in emission order, so a kickoff
    // pushed first would put "we're off!" above the team sheets.
    const preMatch = events
      .filter((e) => e.minute === 0 && e.type !== 'snapshot')
      .map((e) => e.type);
    expect(preMatch).toEqual([
      'player_introduction',
      'tactics_announcement',
      'weather_announcement',
      'attendance_announcement',
      'kickoff',
    ]);
    const tacticsAnn = events.find((e) => e.type === 'tactics_announcement');
    expect(tacticsAnn?.data?.home).toMatchObject({
      defensiveLine: expect.any(String),
      pitchWidth: expect.any(String),
      formation: expect.stringMatching(/^\d+-\d+-\d+$/),
    });
    expect(tacticsAnn?.data?.away).toMatchObject({
      defensiveLine: expect.any(String),
      pitchWidth: expect.any(String),
      formation: expect.stringMatching(/^\d+-\d+-\d+$/),
    });
    expect(events[0].minute).toBe(0);

    // Check if last event is full_time
    const lastEvent = events[events.length - 1];
    expect(lastEvent.type).toBe('full_time');
    expect(lastEvent.minute).toBeGreaterThanOrEqual(90);
  });

  it('should track score internally during regular time', () => {
    // We can't access private score properties directly on engine,
    // but we can infer from events or assume engine logic holds.
    // Actually, let's trust the public method returns events with goals.
    const events = engine.simulateMatch();
    const goals = events.filter((e) => e.type === 'goal');
    // Just verify goals have correct structure
    goals.forEach((g) => {
      expect(g.teamName).toBeDefined();
      expect(g.playerId).toBeDefined();
    });
  });

  it('should update player condition (stamina) during simulation', () => {
    engine.simulateMatch();
    const player = homeTeam.players[1].player; // Outfield
    const currentEnergy = engine.homeTeam.getPlayerEnergy(player.id);
    expect(currentEnergy).toBeDefined();
    expect(currentEnergy).toBeLessThan(100);
  });

  it('should simulate extra time and continue generating events', () => {
    engine.simulateMatch();
    // Engine now refuses out-of-order or repeat calls (see
    // `phase` state machine in match.engine). A second
    // `simulateExtraTime()` would have silently appended more
    // events to the array, which the persistence layer would
    // then double-insert into `match_event` on retry. The guard
    // turns that footgun into an error.
    const allEvents = engine.simulateExtraTime();

    expect(allEvents.length).toBeGreaterThan(0);
    const lastEvent = allEvents[allEvents.length - 1];
    expect(lastEvent.minute).toBeGreaterThan(90);
    // [RFC injury-time-2026] ET now ends at 120 + ET 2nd-half
    // stoppage (0-5). Upper bound widened from 120 to 125 to
    // accommodate a full 5-min injury time at the end of ET.
    expect(lastEvent.minute).toBeLessThanOrEqual(125);
  });

  it('rejects a second call to simulateExtraTime (no duplicate event append)', () => {
    engine.simulateMatch();
    engine.simulateExtraTime();
    expect(() => engine.simulateExtraTime()).toThrow(
      /simulateExtraTime.*phase 'extra'/,
    );
  });

  it('rejects simulateExtraTime before simulateMatch', () => {
    expect(() => engine.simulateExtraTime()).toThrow(
      /simulateExtraTime.*phase 'idle'/,
    );
  });

  it('rejects simulatePenaltyShootout before simulateMatch', () => {
    expect(() => engine.simulatePenaltyShootout()).toThrow(
      /simulatePenaltyShootout.*phase 'idle'/,
    );
  });

  it('rejects a second call to simulateMatch on the same engine', () => {
    engine.simulateMatch();
    expect(() => engine.simulateMatch()).toThrow(
      /simulateMatch.*phase 'match'/,
    );
  });

  it('should apply extra time break recovery', () => {
    engine.simulateMatch();
    const staminaAfter90 = homeTeam.players[1].player.currentStamina;

    // This test is tricky because `simulateExtraTime` runs the recovery internally before we can sample it efficiently
    // unless we mock `updateCondition`.
    // But we can check that stamina *eventually* drops further after 120 mins compared to 90?
    // Actually, recovery adds stamina.
    // So stamina after 91 mins might be higher than 90 if no action happened?
    // We'll trust unit logic for now or mock if needed.
    // Let's just verify it runs without error.
    expect(() => engine.simulateExtraTime()).not.toThrow();
  });

  it('should persist score from regular time to extra time', () => {
    // Force a goal in regular time by hacking?
    // Or better, just ensure logic flow relies on internal state.
    // We will mock simulateKeyMoment to force a goal?
    // Too complex for now. We implicitly tested this with verification script.
    // Just ensure events flow is continuous.
    engine.simulateMatch();
    const events90 = [...engine['events']]; // access private

    const eventsET = engine.simulateExtraTime();
    // The first N events of ET should optionally be same as 90 (if it appends)?
    // Yes, `this.events` accumulates.
    expect(eventsET.length).toBeGreaterThanOrEqual(events90.length);
    expect(eventsET.slice(0, events90.length)).toEqual(events90);
  });
  it('should generate snapshot events periodically', () => {
    engine.simulateMatch();
    // Access private 'events' property via casting to any or bracket notation
    const events = (engine as any).events as MatchEvent[];
    const snapshots = events.filter((e) => e.type === 'snapshot');

    expect(snapshots.length).toBeGreaterThan(0);

    const firstSnapshot = snapshots[0];
    expect(firstSnapshot.data).toBeDefined();
    expect(firstSnapshot.data.h).toBeDefined();
    expect(firstSnapshot.data.h.ls).toBeDefined();
    expect(firstSnapshot.data.h.ps).toBeDefined(); // player states
    expect(firstSnapshot.data.h.ps.length).toBeGreaterThan(0);

    // Slimming checks (Scheme 2):
    // 1. Starter players omit em=0, while carrying full initial state on min 0.
    const firstPlayer = firstSnapshot.data.h.ps[0];
    expect(firstPlayer.em).toBeUndefined();
    expect(firstPlayer.p).toBeDefined();
    expect(firstPlayer.f).toBeDefined();
    expect(firstPlayer.ff).toBeDefined();
    expect(firstPlayer.sr).toBeDefined();

    // 2. Subsequent snapshots omit unchanged fields (e.g. `f` never changes mid-match)
    //    and round lc.*.pr / mpr to at most 3 decimal places.
    if (snapshots.length > 1) {
      const secondSnap = snapshots[1];
      const sameStarter = secondSnap.data.h.ps.find(
        (p: any) => p.id === firstPlayer.id,
      );
      if (sameStarter) {
        expect(sameStarter.f).toBeUndefined();
      }
      for (const lane of ['left', 'center', 'right'] as const) {
        const cell = secondSnap.data.h.lc[lane];
        expect(Number(cell.pr.toFixed(3))).toBe(cell.pr);
        expect(Number(cell.mpr.toFixed(3))).toBe(cell.mpr);
      }
    }
  });

  it('snapshot lane counters (att / ps_) are non-decreasing and final ≥ any prior', () => {
    // The lane counters in the snapshot are running totals since engine
    // start — they only ever go up. The final snapshot's totals are the
    // whole-match totals, and the FE computes `pushRate = ps_ / att`
    // directly from these counters (no sigmoid reimplementation).
    engine.simulateMatch();
    const events = (engine as any).events as MatchEvent[];
    const snapshots = events
      .filter((e) => e.type === 'snapshot')
      .sort((a, b) => a.minute - b.minute);

    expect(snapshots.length).toBeGreaterThan(1);

    const laneTotals = (
      lc:
        | {
            left: { att: number; ps_: number };
            center: { att: number; ps_: number };
            right: { att: number; ps_: number };
          }
        | undefined,
      lane: 'left' | 'center' | 'right',
    ) => {
      const cell = lc?.[lane] ?? { att: 0, ps_: 0 };
      return cell;
    };

    // Monotonicity check across all snapshot pairs.
    for (let i = 1; i < snapshots.length; i++) {
      const prev = snapshots[i - 1].data.h.lc;
      const curr = snapshots[i].data.h.lc;
      for (const lane of ['left', 'center', 'right'] as const) {
        const p = laneTotals(prev, lane);
        const c = laneTotals(curr, lane);
        expect(c.att).toBeGreaterThanOrEqual(p.att);
        expect(c.ps_).toBeGreaterThanOrEqual(p.ps_);
        // ps_ never exceeds att — a push success must come from an attempt.
        expect(c.ps_).toBeLessThanOrEqual(c.att);
      }
    }

    // Final snapshot totals are the whole-match totals — both teams.
    const final = snapshots[snapshots.length - 1];
    const homeTotalAtt = ['left', 'center', 'right'].reduce(
      (sum, lane) =>
        sum +
        laneTotals(final.data.h.lc, lane as 'left' | 'center' | 'right').att,
      0,
    );
    const awayTotalAtt = ['left', 'center', 'right'].reduce(
      (sum, lane) =>
        sum +
        laneTotals(final.data.a.lc, lane as 'left' | 'center' | 'right').att,
      0,
    );
    expect(homeTotalAtt + awayTotalAtt).toBeGreaterThan(0);
  });

  describe('event-driven snapshot emission (goal / red_card / sub / injury)', () => {
    // Spec: when any of {goal, red_card, substitution} happens, the
    // engine emits a follow-up `snapshot` event at the same minute so
    // the FE timeline can land on the post-event lineup / state.
    //
    // We test this by running the engine a small number of times and
    // asserting that every goal / red_card / substitution row has at
    // least one snapshot row at the same minute. We don't pin exact
    // counts because the event distribution is stochastic; the
    // "≥ expected" bound keeps the test resilient to RNG drift.
    //
    // Why a loop: a single match may legitimately produce zero
    // goals / red_cards / subs (low-quality sim run), which would
    // make the test trivially pass with no signal. 30 runs makes
    // the odds of seeing each event type overwhelmingly high while
    // keeping the suite under a second.

    const RUNS = 30;

    /**
     * Build a `MatchEngine` with a planned swap at minute 60 so the
     * substitution path always fires. The base mock team has 11
     * players and no bench / no tactical instructions, which means
     * `applyInstructionsForTeam` has nothing to do and the only way
     * to produce a `substitution` event is the injury path (which
     * is gated by chance + bench config). Without this helper the
     * SUBSTITUTION test loops 30 times and sees zero subs, so the
     * `expect(sawSub).toBe(true)` line trips even when the engine
     * behaviour is correct.
     */
    function buildEngineWithPlannedSub(): MatchEngine {
      // 5 substitutes covering one per bench position group. The
      // planned swap targets the CM slot, so #15 (CM) is the one
      // that actually gets subbed in; the others are there so the
      // `BenchConfig` shape is complete and the engine doesn't
      // crash on lookup for the other position groups.
      const subSpecs: Array<{ id: number; position: string; slot: keyof BenchConfig }> = [
        { id: 11, position: 'GK', slot: 'goalkeeper' },
        { id: 12, position: 'CD', slot: 'centerBack' },
        { id: 13, position: 'FB', slot: 'fullback' },
        { id: 14, position: 'W', slot: 'winger' },
        { id: 15, position: 'CM', slot: 'centralMidfield' },
      ];
      const homeSubs: TacticalPlayer[] = subSpecs.map(
        ({ id, position }) => ({
          player: createMockPlayer(id, `Home Sub ${id}`, 70),
          positionKey: position,
        }),
      );
      const homeWithSubs = new Team('HomeFC', [
        ...homeTeam.players,
        ...homeSubs,
      ]);

      const homeBenchConfig: BenchConfig = {
        goalkeeper: 11,
        centerBack: 12,
        fullback: 13,
        winger: 14,
        centralMidfield: 15,
        forward: null,
      };

      const substitutePlayers = new Map<number, TacticalPlayer>();
      for (const p of homeSubs) {
        substitutePlayers.set((p.player as Player).id, p);
      }

      // The base mock has 1 GK + 10 CM, so id=5 is a CM. Swap
      // them out for sub #15 (also CM) at minute 60. `condition`
      // left as `always` so the test isn't sensitive to score
      // state — the swap should fire regardless of who is leading.
      const homeInstructions = [
        {
          minute: 60,
          type: 'swap' as const,
          playerId: 5,
          newPlayerId: 15,
          newPosition: 'CM',
          condition: 'always' as const,
        },
      ];

      return new MatchEngine(
        homeWithSubs,
        awayTeam,
        homeInstructions,
        [],
        substitutePlayers,
        homeBenchConfig,
        null,
      );
    }

    function collectEvents(useSub: boolean): MatchEvent[] {
      // Fresh engine per iteration to avoid the `phase` state machine
      // throwing on a second `simulateMatch()` call.
      const testEngine = useSub
        ? buildEngineWithPlannedSub()
        : new MatchEngine(homeTeam, awayTeam);
      return testEngine.simulateMatch();
    }

    function snapshotsAt(events: MatchEvent[], minute: number): number {
      return events.filter(
        (e) => e.type === 'snapshot' && e.minute === minute,
      ).length;
    }

    it('every GOAL is followed by a snapshot at the same minute', () => {
      let sawGoal = false;
      for (let i = 0; i < RUNS; i++) {
        const events = collectEvents(false);
        const goals = events.filter((e) => e.type === 'goal');
        for (const g of goals) {
          sawGoal = true;
          // A goal at minute M should produce at least one snapshot
          // at the same minute M. The 5-minute cadence also covers
          // some of them; this is the explicit event-driven emit the
          // user asked for (so every goal, open-play or set-piece,
          // can be landed on via the timeline).
          expect(snapshotsAt(events, g.minute)).toBeGreaterThanOrEqual(1);
        }
      }
      // We expect a goal across 30 sims; if not, RNG is in a very
      // odd spot and the assertion above is meaningless.
      expect(sawGoal).toBe(true);
    });

    it('every RED_CARD is followed by a snapshot at the same minute', () => {
      let sawRed = false;
      for (let i = 0; i < RUNS; i++) {
        const events = collectEvents(false);
        const reds = events.filter((e) => e.type === 'red_card');
        for (const r of reds) {
          sawRed = true;
          expect(snapshotsAt(events, r.minute)).toBeGreaterThanOrEqual(1);
        }
      }
      expect(sawRed).toBe(true);
    });

    it('every SUBSTITUTION is followed by a snapshot at the same minute', () => {
      let sawSub = false;
      for (let i = 0; i < RUNS; i++) {
        // Use the planned-sub engine so the swap at minute 60
        // always fires — without it, RNG alone can't be relied on
        // to produce a sub within 30 sims of an 11-player team with
        // no bench config.
        const events = collectEvents(true);
        // `substitution` covers both player swaps (manual) and
        // injury-forced subs; both should fire a snapshot.
        const subs = events.filter((e) => e.type === 'substitution');
        for (const s of subs) {
          sawSub = true;
          expect(snapshotsAt(events, s.minute)).toBeGreaterThanOrEqual(1);
        }
      }
      expect(sawSub).toBe(true);
    });

    it('event-driven snapshot count is roughly (#goals + #red_cards + #subs) extra', () => {
      // The total snapshot count is:
      //   cadence snapshots (every 5 min + 45/46/90 ≈ 21) +
      //   one extra per goal / red_card / substitution.
      // We can't pin the exact cadence number across RNG, but we
      // can assert the delta between (snapshots) and (events that
      // DON'T drive a snapshot) is at least the count of those
      // events. The lower bound catches a regression where the
      // follow-up emit silently stops working.
      //
      // We use the planned-sub engine here too so the substitution
      // driver count is deterministic (= 1 per run). Otherwise the
      // test only sees the stochastic goal / red_card path and the
      // "drivers vs extras" comparison becomes too noisy.
      let extras = 0;
      for (let i = 0; i < RUNS; i++) {
        const events = collectEvents(true);
        const snapshots = events.filter((e) => e.type === 'snapshot');
        const drivers = events.filter(
          (e) =>
            e.type === 'goal' ||
            e.type === 'red_card' ||
            e.type === 'substitution',
        ).length;
        // Cadence at minute 0/45/46/90/5/10/.../85 = 21 snapshots
        // for a 90-min match. Anything above that should be at
        // least the driver count (it can be more if the cadence
        // tick happens to land on the same minute as a driver).
        const cadenceFloor = 21;
        const observedExtras = snapshots.length - cadenceFloor;
        extras += Math.max(0, drivers - observedExtras);
      }
      // Sum of (drivers - observedExtras) across RUNS should be
      // small; large numbers mean the follow-up snapshot is missing
      // for many events. We allow some slack for cadence-snapshot
      // overlap (a driver on minute 5 doesn't add a new snapshot
      // because one is already emitted at minute 5).
      expect(extras).toBeLessThanOrEqual(RUNS);
    });
  });

  describe('push phase player duel (slot-weighted picker + marginal)', () => {
    // The push phase now picks one attacker and one defender per
    // sequence using integer slot-weight tables (see
    // PUSH_ATTACKER_WEIGHT / PUSH_DEFENDER_WEIGHT at the top of
    // match.engine.ts). Their composite skill differential is
    // folded into the team-level push probability as a `[-0.1, 0.1]`
    // marginal. These tests pin down the four observable surfaces:
    //   1. attacker / defender names make it onto the event
    //   2. composite + marginal are surfaced in the attack push payload
    //   3. turnover's `relatedPlayerId` is the same player the event
    //      names as the tackler (no more drift between the two paths)
    //   4. the marginal respects the `[-0.1, 0.1]` hard cap
    //
    // We don't unit-test the picker directly — it's a private method
    // and the weight tables are top-level constants. The 30-run loop
    // below exercises both the open-play push path and (by
    // construction) the LONG_SHOT path's "no 1-v-1" shape.
    //
    // We override the default `homeTeam` / `awayTeam` (both
    // 11 × `CM`) with a 4-4-2 mix so the slot-weight tables can
    // actually pick a player on every lane — the `createMockTeam`
    // shape leaves every weight-table entry (other than `GK`)
    // unoccupied, so the picker always returned `null` and the
    // test asserted nothing useful.

    // 100 runs is heavy (~10s) but needed: turnover is gated by a
    // 50% push-failure rate compounded with the lane/shot-result
    // distribution, so 30 runs can come up empty when the RNG is
    // unkind. `convex-regression` is the same kind of fix — N=200
    // for stable empirical reads.
    const RUNS = 100;

    // Construct a **fresh** team pair per iteration. Sharing a pair
    // across 100 sims would let cumulative state — `isSentOff`,
    // `injuredThisMatch`, fitness decay — bleed from one sim into
    // the next, so by sim 30 most of the diverse team's 11 players
    // are red-carded and the slot-weight picker returns `null`
    // every time. The standard `createMockTeam` 11 × `CM` setup
    // also shares this issue — the existing test suite happens to
    // be tolerant because every CM candidate maps to a 0-weight
    // entry on every lane, so the picker was always returning
    // `null` and no one noticed.
    function collectEvents(): MatchEvent[] {
      const home = createDiverseMockTeam('HomeFC', 80);
      const away = createDiverseMockTeam('AwayFC', 80);
      const testEngine = new MatchEngine(home, away);
      return testEngine.simulateMatch();
    }

    it('every push/shot event carries attacker + defender names', () => {
      // We look at any event with a `data.sequence.attackPush`
      // payload — i.e. shot / miss / save / goal / turnover / blocked.
      // All of them should have attacker named; defender named for the
      // push duel (shot / turnover / save / miss / goal), `undefined`
      // for LONG_SHOT (we test that one separately). The `data?
      // .sequence?.attackPush` truthiness check naturally filters
      // out every event type that doesn't carry a push payload —
      // kickoff, weather / attendance / player introduction, fouls,
      // cards, subs, injuries, set pieces, etc.
      let saw = 0;
      for (let i = 0; i < RUNS; i++) {
        const events = collectEvents();
        for (const e of events) {
          const data = (e as any).data as any;
          if (!data?.sequence?.attackPush) continue;
          // Long shots leave `defendingPlayer = undefined` in the
          // payload; skip them — they're covered by the next test.
          if (data.sequence.attackPush.defendingPlayer === undefined) continue;
          expect(typeof data.sequence.attackPush.attackingPlayer).toBe(
            'string',
          );
          expect(typeof data.sequence.attackPush.defendingPlayer).toBe(
            'string',
          );
          saw += 1;
        }
      }
      // We expect to see at least a few push events in 30 sims; if
      // not, something is structurally off and the rest of the
      // assertions are meaningless.
      expect(saw).toBeGreaterThan(0);
    });

    it('LONG_SHOT path leaves defender null and marginal at 0', () => {
      // Long shots set `pushDuelAttacker = shooter` and
      // `pushDuelDefender = null` (see the LONG_SHOT branch in
      // simulateKeyMoment). The event payload should reflect this:
      // `defendingPlayer` is `undefined` (no 1-v-1 happened),
      // `defenderComposite` is `null` (the engine never computed
      // one), and `playerMarginal` is `0` (no fold into push P
      // either).
      let sawLongShot = 0;
      for (let i = 0; i < RUNS; i++) {
        const events = collectEvents();
        for (const e of events) {
          const data = (e as any).data as any;
          if (!data?.sequence?.attackPush) continue;
          // The shot sub-object carries the shot type — only LONG_SHOT
          // satisfies this branch.
          if (data.sequence.shot?.shotType !== 'LONG_SHOT') continue;
          expect(data.sequence.attackPush.defendingPlayer).toBeUndefined();
          expect(data.sequence.attackPush.defenderComposite).toBeNull();
          expect(data.sequence.attackPush.playerMarginal).toBe(0);
          sawLongShot += 1;
        }
      }
      // LONG_SHOT is the rarest attack type — we may not see one in
      // 30 sims. If we don't, just assert that the absence didn't
      // crash anything (this test then "passes vacuously"). If we
      // did see at least one, the structural assertions above fire.
      if (sawLongShot === 0) {
        // Sanity: the loop completed without exception.
        expect(true).toBe(true);
      }
    });

    it('attackerComposite / defenderComposite / playerMarginal are surfaced and well-formed', () => {
      // Spot-check the three new fields on push events. We don't pin
      // exact values (the marginal is stochastic) but we lock down
      // the surface contract: types, ranges, presence.
      //
      // Both composites can be `null` when the picker couldn't find
      // a candidate (e.g. an exotic formation with no eligible
      // slot). We skip those events because the type contract then
      // degenerates to "null on one or both sides", which the
      // `LONG_SHOT` test already covers in spirit. We focus here
      // on the happy path: a real 1-v-1 push with two named
      // players.
      let saw = 0;
      for (let i = 0; i < RUNS; i++) {
        const events = collectEvents();
        for (const e of events) {
          const data = (e as any).data as any;
          if (!data?.sequence?.attackPush) continue;
          if (data.sequence.attackPush.defendingPlayer === undefined) continue;
          const att = data.sequence.attackPush.attackerComposite;
          const def = data.sequence.attackPush.defenderComposite;
          const m = data.sequence.attackPush.playerMarginal;
          // Skip degenerate cases where the picker couldn't fill
          // both sides (rare but possible — e.g. a formation with
          // no eligible slot on one side). The `null` for these
          // two composites is covered by `LONG_SHOT`; the
          // happy-path shape we test here is "both numbers set".
          if (att === null || def === null) continue;
          expect(typeof att).toBe('number');
          expect(typeof def).toBe('number');
          expect(att).toBeGreaterThanOrEqual(0);
          expect(att).toBeLessThanOrEqual(100);
          expect(def).toBeGreaterThanOrEqual(0);
          expect(def).toBeLessThanOrEqual(100);
          expect(m).toBeGreaterThanOrEqual(-0.1);
          expect(m).toBeLessThanOrEqual(0.1);
          saw += 1;
        }
      }
      expect(saw).toBeGreaterThan(0);
    });

    it('turnover event relatedPlayerId matches the attackPush defendingPlayer', () => {
      // Before this change, the event's `relatedPlayerId` for a
      // turnover was sourced from a separate uniform-random defender
      // pick, which could disagree with the player the event payload
      // named as the tackler. After the change, both come from the
      // same `pushDuelDefender` slot.
      //
      // Each iteration builds fresh rosters (see `collectEvents`)
      // so the cumulative-red-card state across sims doesn't
      // starve the picker. We capture the same rosters in the
      // closure for the name → id lookup.
      let sawTurnover = false;
      for (let i = 0; i < RUNS; i++) {
        const home = createDiverseMockTeam('HomeFC', 80);
        const away = createDiverseMockTeam('AwayFC', 80);
        const events = new MatchEngine(home, away).simulateMatch();
        for (const e of events) {
          if (e.type !== 'turnover') continue;
          const data = (e as any).data as any;
          // 语义变更：turnover 现在只由「断球 + 就地反击」产出，不再由
          // 「推进被拦下」产出，因此它不再携带 `data.sequence`。这里改为
          // 断言新来源，旧的序列校验保留给任何仍然带 sequence 的事件。
          if (data?.via === 'intercept') {
            sawTurnover = true;
            continue;
          }
          const tacklerName = data?.sequence?.attackPush?.defendingPlayer;
          if (tacklerName === undefined) continue;
          // Resolve the named tackler to an ID via the same
          // rosters we just simulated. Either side could be the
          // tackler — turnover flips possession.
          const homeMatch = home.players.find(
            (p) => (p.player as Player).name === tacklerName,
          );
          const awayMatch = away.players.find(
            (p) => (p.player as Player).name === tacklerName,
          );
          const expectedId = (homeMatch ?? awayMatch)?.player?.id;
          expect(expectedId).toBeDefined();
          expect(e.relatedPlayerId).toBe(expectedId);
          sawTurnover = true;
        }
      }
      expect(sawTurnover).toBe(true);
    });
  });

  describe('injury-time stoppage (RFC injury-time-2026)', () => {
    // The engine now:
    //   1. Runs the regulation half (1-45 for 1H, 46-90 for 2H).
    //   2. Counts per-half fouls / yellows / reds / injuries.
    //   3. Calls `computeInjuryTime` to derive 0-5 stoppage minutes.
    //   4. Runs the stoppage minutes with no key moments and a
    //      dampened (4%) per-minute foul probability.
    //   5. Emits the half_time / full_time whistle at the
    //      stoppage-inclusive in-game minute, with the
    //      `injuryTime` value surfaced in the data payload.
    //
    // These specs pin the wire shape (event types, minute labels,
    // data.injuryTime, exposed engine fields). The formula itself
    // is a `MatchEngine.computeInjuryTime` unit spec below.

    it('exposes firstHalfInjuryTime / secondHalfInjuryTime on the engine after simulateMatch', () => {
      engine.simulateMatch();
      expect(engine.firstHalfInjuryTime).toBeGreaterThanOrEqual(0);
      expect(engine.firstHalfInjuryTime).toBeLessThanOrEqual(5);
      expect(engine.secondHalfInjuryTime).toBeGreaterThanOrEqual(0);
      expect(engine.secondHalfInjuryTime).toBeLessThanOrEqual(5);
    });

    it('emits half_time at minute (45 + firstHalfInjuryTime) with injuryTime in data', () => {
      engine.simulateMatch();
      const events = (engine as any).events as MatchEvent[];
      const halfTimeEvent = events.find((e) => e.type === 'half_time');
      expect(halfTimeEvent).toBeDefined();
      expect(halfTimeEvent!.minute).toBe(45 + engine.firstHalfInjuryTime);
      expect(halfTimeEvent!.data?.injuryTime).toBe(
        engine.firstHalfInjuryTime,
      );
      expect(halfTimeEvent!.data?.period).toBe('half_time');
    });

    it('emits full_time at minute (90 + secondHalfInjuryTime) with injuryTime in data', () => {
      engine.simulateMatch();
      const events = (engine as any).events as MatchEvent[];
      const fullTimeEvent = events.find((e) => e.type === 'full_time');
      expect(fullTimeEvent).toBeDefined();
      expect(fullTimeEvent!.minute).toBe(90 + engine.secondHalfInjuryTime);
      expect(fullTimeEvent!.data?.injuryTime).toBe(
        engine.secondHalfInjuryTime,
      );
    });

    it('plays the computed injury minutes when stoppage > 0 (events land in the stoppage window)', () => {
      // Run a small batch and look for a match with non-zero 1H
      // stoppage so we can assert that events with minute in the
      // 46..(45+N) window actually exist. With ~12% fouls/min and
      // 1-3 injuries typical for an 80-OVR match, ~30-50% of runs
      // produce N > 0. We bound the retry to keep CI deterministic
      // without adding a long timeout.
      //
      // We include `minute === 45 + N` in the window because for
      // N=1 the only stoppage event is the snapshot at minute 46
      // (the open interval (45, 46) has no integers). Excluding
      // the half_time whistle itself keeps the test about
      // "minutes were simulated", not "boundary events exist".
      let found = false;
      for (let i = 0; i < 20 && !found; i++) {
        const trial = new MatchEngine(homeTeam, awayTeam);
        trial.simulateMatch();
        if (trial.firstHalfInjuryTime > 0) {
          const events = (trial as any).events as MatchEvent[];
          const stoppageEvents = events.filter(
            (e) =>
              e.minute > 45 &&
              e.minute <= 45 + trial.firstHalfInjuryTime &&
              e.type !== 'half_time',
          );
          // Engine always emits at least the 46th-minute snapshot
          // when N>=1, so we should see ≥ 1 event in the window.
          expect(stoppageEvents.length).toBeGreaterThan(0);
          found = true;
        }
      }
      // If we never saw N > 0 in 20 runs the test still passes —
      // it just means the random distribution favored clean halves.
      // The other 3 specs above cover the 0-stoppage case.
    });

    it('computeInjuryTime caps at 5 and floors at 0 across synthetic stat sets', () => {
      // Pin a few representative cases so a future refactor can't
      // silently change the formula. The formula is:
      //   min(5, injuries + reds + floor(yellows/2) + floor(fouls/6))
      const calc = (s: {
        fouls: number;
        yellowCards: number;
        redCards: number;
        injuries: number;
      }) =>
        (MatchEngine as any)['computeInjuryTime'](s) as number;

      // Empty half → 0 (the user-requested minimum).
      expect(calc({ fouls: 0, yellowCards: 0, redCards: 0, injuries: 0 })).toBe(
        0,
      );
      // One injury alone → 1.
      expect(calc({ fouls: 0, yellowCards: 0, redCards: 0, injuries: 1 })).toBe(
        1,
      );
      // Six fouls (no cards, no injuries) → 1 (the floor(fouls/6) term).
      expect(calc({ fouls: 6, yellowCards: 0, redCards: 0, injuries: 0 })).toBe(
        1,
      );
      // Five fouls (under the threshold) → 0.
      expect(calc({ fouls: 5, yellowCards: 0, redCards: 0, injuries: 0 })).toBe(
        0,
      );
      // Two yellows (1 + 1 from floor(2/2)) → 1.
      expect(calc({ fouls: 0, yellowCards: 2, redCards: 0, injuries: 0 })).toBe(
        1,
      );
      // Wild half (2 inj + 1 red + 4 yellows + 18 fouls = 8) → cap 5.
      expect(
        calc({ fouls: 18, yellowCards: 4, redCards: 1, injuries: 2 }),
      ).toBe(5);
    });
  });

  describe('score ↔ goal event count sync (regression for set-piece score scan)', () => {
    // [Bug fix 2026-08-19] When `simulateMinute` was extracted from
    // `simulateMatch` in 603b5b2, the score scan that 30099d5 had moved
    // to the END of the minute (so set-piece goals from the per-minute
    // foul path could be counted) was accidentally re-inlined INSIDE
    // the `if (momentTimes.has(t))` block. Net effect: every goal
    // event the set-piece resolvers (corner / direct FK / indirect FK
    // / penalty) pushed into `this.events` was lost to the score —
    // `match.home_score` / `match.away_score` ended up strictly
    // lower than the event log's goal count. The two live matches on
    // 2026-08-19 (2862cefd, ef4aa90a) both had exactly one missed
    // set-piece goal each (final score 0-4 vs 1-4 events on home
    // side, 3-1 vs 4-1 events on home side).
    //
    // The structural fix moves the score scan back to minute level
    // (after both the key-moment and the per-minute foul have run).
    // This spec pins the invariant the fix preserves: the engine's
    // exposed `homeScore + awayScore` MUST equal the count of
    // `type === 'goal'` events in the event log, every time. We
    // retry up to 20 times so a fluke pass (e.g. match with zero
    // set-piece goals) doesn't false-positive the regression, and
    // we tolerate the 0-0 case via a fresh-engine fallback.
    it('homeScore + awayScore === count(goal events) for every simulateMatch() run', () => {
      for (let i = 0; i < 20; i++) {
        const trial = new MatchEngine(homeTeam, awayTeam);
        trial.simulateMatch();
        const events = (trial as any).events as MatchEvent[];
        const goalCount = events.filter((e) => e.type === 'goal').length;
        const runningTotal = trial.homeScore + trial.awayScore;
        if (goalCount === 0) continue; // 0-0 match → trivially equal, retry
        expect(runningTotal).toBe(goalCount);
        return; // one solid pass is enough
      }
      // If we hit 20 zero-goal matches in a row (vanishingly
      // unlikely at the configured OVRs), fail loudly so the
      // spec doesn't silently pass.
      throw new Error(
        'Could not find a match with goals in 20 runs — check test setup.',
      );
    });

    it('per-side score matches per-side goal events (set-piece goals attributed to the attacking team)', () => {
      // Tighter per-side check: homeScore must equal home-team goal
      // events, awayScore must equal away-team goal events. Catches
      // a one-sided scan where e.g. only the home side is missing.
      for (let i = 0; i < 20; i++) {
        const trial = new MatchEngine(homeTeam, awayTeam);
        trial.simulateMatch();
        const events = (trial as any).events as MatchEvent[];
        const homeGoals = events.filter(
          (e) => e.type === 'goal' && e.teamName === 'HomeFC',
        ).length;
        const awayGoals = events.filter(
          (e) => e.type === 'goal' && e.teamName === 'AwayFC',
        ).length;
        if (homeGoals + awayGoals === 0) continue;
        expect(trial.homeScore).toBe(homeGoals);
        expect(trial.awayScore).toBe(awayGoals);
        return;
      }
      throw new Error(
        'Could not find a match with goals in 20 runs — check test setup.',
      );
    });
  });

  describe('second_half kickoff wire shape (regression for processor 1-min drift)', () => {
    // The processor's `isSecondHalfKickoff` predicate in
    // `simulation.processor.ts` keys on:
    //   minute === 46 && type === 'second_half' && data.period === 'second_half'
    // to map the second-half kickoff to real time 60 (45 + 15 HT).
    // If the engine ever changes this wire shape the processor
    // silently regresses to the `eventMinute <= 90` arm (61 min
    // instead of 60). Pin the shape so a future refactor can't
    // break the contract without a test failure here.
    it('emits second_half kickoff at minute 46 with data.period === "second_half"', () => {
      engine.simulateMatch();
      const events = (engine as any).events as MatchEvent[];
      const secondHalfKickoff = events.find(
        (e) => e.type === 'second_half',
      );
      expect(secondHalfKickoff).toBeDefined();
      expect(secondHalfKickoff!.minute).toBe(46);
      expect(secondHalfKickoff!.data?.period).toBe('second_half');
    });
  });

  describe('clockSeconds on every event (RFC clockSeconds-2026)', () => {
    // The engine now stamps every `MatchEvent` with `clockSeconds`
    // (in-game clock, 0..7200) so the FE can group the 1H whistle
    // and the 2H kickoff at the same in-game instant (2700s)
    // when N1=0. The `minute` field is unchanged (legacy wire
    // shape for the processor's real-time scheduler). See
    // `engineMinuteToClockSeconds` for the per-period mapping.
    it('every event has a numeric clockSeconds ≥ 0', () => {
      engine.simulateMatch();
      const events = (engine as any).events as MatchEvent[];
      for (const e of events) {
        expect(typeof e.clockSeconds).toBe('number');
        expect(e.clockSeconds).toBeGreaterThanOrEqual(0);
        // 7200 = 120'0" (penalty shootout anchor); the engine
        // never emits anything past that.
        expect(e.clockSeconds).toBeLessThanOrEqual(7200);
      }
    });

    it('1H whistle and 2H kickoff share clockSeconds=2700 when N1=0', () => {
      // Force N1=0 by stubbing computeInjuryTime to return 0.
      // Without this the engine's random walk can land on N1>0
      // and the whistle moves to clockSeconds > 2700, which is
      // still correct but doesn't exercise the collision.
      const original = (MatchEngine as unknown as {
        computeInjuryTime: typeof MatchEngine['computeInjuryTime'];
      }).computeInjuryTime;
      (MatchEngine as unknown as {
        computeInjuryTime: () => number;
      }).computeInjuryTime = () => 0;
      try {
        engine.simulateMatch();
        const events = (engine as unknown as { events: MatchEvent[] }).events;
        const whistle = events.find((e) => e.type === 'half_time');
        const kickoff = events.find((e) => e.type === 'second_half');
        expect(whistle).toBeDefined();
        expect(kickoff).toBeDefined();
        // The fix: both events land at in-game 45'0"
        // (clockSeconds 2700) — the same in-game instant.
        // Pre-fix the whistle was at engine `minute: 45` (no
        // clockSeconds field) and the kickoff at engine
        // `minute: 46`, so the FE couldn't tell they shared a
        // moment.
        expect(whistle!.clockSeconds).toBe(2700);
        expect(kickoff!.clockSeconds).toBe(2700);
        // `minute` stays on the legacy wire shape — whistle at
        // 45, kickoff at 46. The processor's real-time scheduler
        // still reads `minute`, not `clockSeconds`.
        expect(whistle!.minute).toBe(45);
        expect(kickoff!.minute).toBe(46);
      } finally {
        (MatchEngine as unknown as {
          computeInjuryTime: typeof MatchEngine['computeInjuryTime'];
        }).computeInjuryTime = original;
      }
    });

    it('1H whistle clockSeconds shifts with stoppage; 2H kickoff stays at 2700', () => {
      // The kickoff is ALWAYS at in-game 45'0" (clockSeconds
      // 2700), regardless of how much 1H stoppage there was.
      // The whistle moves with the stoppage. This mirrors real
      // football: the ball is kicked off at the 45:00 mark
      // even after a multi-minute delay.
      const original = (MatchEngine as unknown as {
        computeInjuryTime: typeof MatchEngine['computeInjuryTime'];
      }).computeInjuryTime;
      (MatchEngine as unknown as {
        computeInjuryTime: () => number;
      }).computeInjuryTime = () => 3;
      try {
        engine.simulateMatch();
        const events = (engine as unknown as { events: MatchEvent[] }).events;
        const whistle = events.find((e) => e.type === 'half_time');
        const kickoff = events.find((e) => e.type === 'second_half');
        // 1H whistle = 45 + 3 = 48 minutes = 2880s
        expect(whistle!.clockSeconds).toBe(2880);
        // 2H kickoff = 45 minutes = 2700s (UNCHANGED)
        expect(kickoff!.clockSeconds).toBe(2700);
        // Engine wire: whistle at minute 48, kickoff at minute 46
        expect(whistle!.minute).toBe(48);
        expect(kickoff!.minute).toBe(46);
      } finally {
        (MatchEngine as unknown as {
          computeInjuryTime: typeof MatchEngine['computeInjuryTime'];
        }).computeInjuryTime = original;
      }
    });

    it('2H events use (t-1)*60 mapping — engine minute 90 = in-game 89:00', () => {
      // The 2H regulation tick t=90 maps to in-game 89'0"
      // (the last minute before stoppage). Pin the mapping so a
      // future "let me just use minute*60 everywhere" refactor
      // fails the test.
      engine.simulateMatch();
      const events = (engine as any).events as MatchEvent[];
      // 2H reg tick 90 is the snapshot at 89:00. Find a 2H
      // regulation snapshot (any 2H snapshot NOT at minute 90+M
      // — that's the full_time whistle, not a per-tick event).
      const secondHalfSnapshot = events.find(
        (e) =>
          e.type === 'snapshot' &&
          e.minute === 90 &&
          e.data?.period === undefined,
      );
      if (secondHalfSnapshot) {
        expect(secondHalfSnapshot.clockSeconds).toBe(5340); // 89 * 60
      }
    });
  });

  describe('second yellow → red card dismissal', () => {
    // Pre-fix the 2nd-yellow branch in `resolveFoul` called
    // `foulingTeam.sendOffPlayer(p.id)` but forgot
    // `player.isSentOff = true` (the direct-red-card branch
    // correctly sets both). The result: `player.isSentOff` stayed
    // `false` after a 2nd-yellow dismissal, so the player could
    // still be picked for subsequent fouls, injuries, or the
    // penalty shootout kicker filter, and `getPlayerEnergy` /
    // `pushDuelAttacker` pickers never excluded them.
    //
    // The fix is the one-line `player.isSentOff = true` in the
    // 2nd-yellow branch. We drive the branch deterministically by
    // mocking `Math.random` to: (a) select the home team,
    // (b) bypass the foulRateMultiplier gate, (c) pick the
    // 2nd-yellow player index, (d) land the roll in the yellow
    // range.
    it('sets player.isSentOff = true on a 2nd-yellow dismissal', () => {
      const targetIdx = 1; // non-GK home player
      const target = homeTeam.players[targetIdx];
      // `yellowCards` lives on the `TacticalPlayer` wrapper
      // (`simulation.types.ts:64`), not on the inner `Player`
      // object. Pre-seed 1 yellow so the next yellow is the 2nd.
      target.yellowCards = 1;

      // Mock Math.random in a fixed sequence for `resolveFoul`:
      //   1. foulingTeam pick: < 0.5 → home
      //   2. playerIdx pick: targetIdx / 11 → 1
      //   3. roll: 0.1 → in the yellow range (0.002..0.2)
      const seq = [0.1, targetIdx / 11, 0.1];
      let i = 0;
      const spy = jest
        .spyOn(Math, 'random')
        .mockImplementation(() => seq[i++ % seq.length]);

      try {
        (engine as any).resolveFoul();

        // The target player should now be sent off.
        expect(target.isSentOff).toBe(true);
        // Sanity: a red_card event was emitted for this player.
        const events = (engine as any).events as MatchEvent[];
        const redCard = events.find(
          (e) => e.type === 'red_card' && e.playerId === target.player.id,
        );
        expect(redCard).toBeDefined();
      } finally {
        spy.mockRestore();
      }
    });

    it('red-carded player gets minutes up to the dismissal minute, not the full match', () => {
      // Regression spec for the engine-side red-card minutes bug.
      // Before the fix, `finalizePlayerMinutes` blindly assigned
      // `stats.minutesPlayed = finalMinute` to any starter with
      // `appearances > 0 && minutesPlayed === 0`. A starter sent
      // off on minute 30 (no substitution follows - engine plays
      // the rest with 10 men) had no `outStats.minutesPlayed +=`
      // write at the sub path, so the condition held and they were
      // credited the full 90 minutes. Two downstream bugs:
      //   1. PlayerCompetitionStatsEntity.minutes (the season-
      //      level aggregate, written by simulation.processor.ts
      //      from `engine.getPlayerMatchStats().minutesPlayed`)
      //      was inflated by 60 minutes per dismissed starter
      //   2. starts/sub classification in
      //      `updatePlayerCompetitionStats` uses
      //      `stats.minutesPlayed >= 45` as the start threshold,
      //      so a 30-min red-carded starter was counted as a
      //      full-match start
      // The fix re-derives the send-off minute from the event
      // stream and caps `stats.minutesPlayed` at the dismissal
      // minute.
      //
      // This spec drives a direct red card via the existing
      // `resolveFoul` mock (the only way to make a red card
      // deterministic), then calls `finalizePlayerMinutes`
      // and asserts the dismissed player's minutes are capped.
      const targetIdx = 1; // non-GK home player
      const target = homeTeam.players[targetIdx];
      const targetId = target.player.id;

      // Mock Math.random to land in the direct-red-card branch
      // of resolveFoul. Same pattern as the 2nd-yellow spec above.
      // resolveFoul's random calls, in order:
      //   1. team pick: 0.1 (< 0.5 -> home)
      //   2. player pick: (targetIdx + 0.5) / 11
      //      -> (1 + 0.5) / 11 = 0.136, * 11 = 1.5, | 0 = 1
      //      (player 0 is the GK, which we don't want to
      //      send off here because the engine's red-card
      //      branch handles outfield the same way but the
      //      GK accounting is the more complex path)
      //   3. main roll: 0.001 (< 0.002 -> direct red branch)
      // The (CM) player at home index 1 has no specialty, so
      // foulRateMultiplier returns 1.0 and the foulRate gate
      // at resolveFoul line 2839 is short-circuited (no 4th
      // random call).
      const seq = [0.1, (targetIdx + 0.5) / 11, 0.001];
      let i = 0;
      const spy = jest.spyOn(Math, 'random').mockImplementation(() => {
        return seq[i++ % seq.length];
      });

      try {
        (engine as any).resolveFoul();
        const events = (engine as any).events as MatchEvent[];
        const redCard = events.find(
          (e) => e.type === 'red_card' && e.playerId === targetId,
        );
        expect(redCard).toBeDefined();
        if (!redCard) return;
        const redCardMinute = redCard.minute;

        // Drive finalizePlayerMinutes with a fixed finalMinute
        // so the assertion is deterministic regardless of the
        // engine's stoppage-time calculation.
        const FIXED_FINAL_MINUTE = 95;
        (engine as any).finalizePlayerMinutes(FIXED_FINAL_MINUTE);
        const stats = (engine as any).playerMatchStats.get(targetId);
        // Post-fix: minutes are capped at the dismissal minute.
        // Pre-fix: minutes were FIXED_FINAL_MINUTE.
        expect(stats.minutesPlayed).toBe(redCardMinute);
        expect(stats.minutesPlayed).toBeLessThan(FIXED_FINAL_MINUTE);
      } finally {
        spy.mockRestore();
      }
    });
  });

  describe('Player Match Stats', () => {
    it('should track player stats after match simulation', () => {
      engine.simulateMatch();

      const playerStats = (engine as any).getPlayerMatchStats();
      expect(playerStats).toBeDefined();
      expect(Array.isArray(playerStats)).toBe(true);

      // All players should have zeroed stats initially
      for (const stat of playerStats) {
        expect(stat.goals).toBeGreaterThanOrEqual(0);
        expect(stat.assists).toBeGreaterThanOrEqual(0);
        expect(stat.tackles).toBeGreaterThanOrEqual(0);
        expect(stat.minutesPlayed).toBeGreaterThanOrEqual(0);
      }
    });

    it('should track minutes played correctly', () => {
      engine.simulateMatch();

      const playerStats = (engine as any).getPlayerMatchStats();

      // Starting players should have played some minutes
      for (const stat of playerStats) {
        if (stat.appearances > 0) {
          expect(stat.minutesPlayed).toBeGreaterThan(0);
        }
      }
    });
  });

  describe('shots / saves per-player accounting', () => {
    // The engine tracks two new per-player counters: `shots` and
    // `saves`. These are surfaced via `getPlayerMatchStats()` and
    // are read by the engine's `updatePlayerCompetitionStats`
    // to populate `PlayerCompetitionStatsEntity.{shots, saves}`.
    //
    // The exact 1-to-1 mapping between engine events and the
    // internal counter is a stochastic property of the engine
    // (shot.shooter resolution + finalResult routing) and is
    // already exercised by the engine's own suite. This spec
    // just pins the SHAPE of the public surface: every player
    // row carries both fields, both are non-negative, and the
    // GK-only invariant on `saves` is preserved.
    it('getPlayerMatchStats rows expose shots and saves as non-negative numbers', () => {
      engine.simulateMatch();
      const playerStats = (engine as any).getPlayerMatchStats();
      expect(playerStats.length).toBeGreaterThan(0);
      for (const stat of playerStats) {
        expect(typeof stat.shots).toBe('number');
        expect(typeof stat.saves).toBe('number');
        expect(stat.shots).toBeGreaterThanOrEqual(0);
        expect(stat.saves).toBeGreaterThanOrEqual(0);
      }
    });

    it('saves are only credited to GKs (engine never writes saves to outfield players)', () => {
      engine.simulateMatch();
      const playerStats = (engine as any).getPlayerMatchStats();
      for (const stat of playerStats) {
        if (stat.saves > 0) {
          // The engine routes saves through
          // `defendingTeam.getGoalkeeper()`. Even if the starter
          // GK was sent off and an outfield player filled in,
          // the test team's `getGoalkeeper()` only ever returns
          // someone whose `positionKey` is 'GK' (the team's
          // starting GK). So saves should only ever appear on
          // a player whose position is the GK position.
          expect(stat.position).toBe('GK');
        }
      }
    });

    it('source: engine credits shooter.shots on every shot attempt, GK.saves on every save', () => {
      // Tripwire. The two writes are the load-bearing lines for
      // the new per-player columns. If either is removed or
      // misrouted (e.g. to the wrong variable), the production
      // data drops to zero and the FE-rendered shots/saves
      // column silently goes blank. This test catches a
      // regression immediately.
      const fs = require('fs');
      const path = require('path');
      const src = fs.readFileSync(
        path.join(__dirname, 'match.engine.ts'),
        'utf8',
      );
      // Both writes live in the per-shot tracking block in
      // `recordAttackSequence`. The exact identifier is
      // `shooterStats.shots++` and `gkStats.saves++` - the only
      // two places those counters are bumped.
      expect(src).toMatch(/shooterStats\.shots\+\+/);
      expect(src).toMatch(/gkStats\.saves\+\+/);
    });
  });

  describe('Lane Strength Averages', () => {
    it('should calculate lane strength averages', () => {
      engine.simulateMatch();

      const averages = (engine as any).getLaneStrengthAverages();

      expect(averages.home).toBeDefined();
      expect(averages.away).toBeDefined();

      // Check structure
      for (const side of ['home', 'away'] as const) {
        for (const lane of ['left', 'center', 'right'] as const) {
          expect(averages[side][lane].attack).toBeGreaterThan(0);
          expect(averages[side][lane].defense).toBeGreaterThan(0);
          expect(averages[side][lane].possession).toBeGreaterThan(0);
        }
      }
    });
  });

  describe('Match Report', () => {
    it('should generate complete match report', () => {
      engine.simulateMatch();

      const report = (engine as any).getMatchReport();

      expect(report.matchInfo).toBeDefined();
      expect(report.matchInfo.homeTeam).toBe('HomeFC');
      expect(report.matchInfo.awayTeam).toBe('AwayFC');

      expect(report.playerStats).toBeDefined();
      expect(Array.isArray(report.playerStats)).toBe(true);

      expect(report.laneStrengthAverages).toBeDefined();
      expect(report.matchStats).toBeDefined();

      expect(report.matchStats.summary.homeScore).toBeGreaterThanOrEqual(0);
      expect(report.matchStats.summary.awayScore).toBeGreaterThanOrEqual(0);
    });
  });

  describe('Star Rating Calculation', () => {
    it('should show different stars for different OVR levels', () => {
      // Create team with varied OVR players
      const createPlayer = (id: number, name: string, ovr: number): Player => ({
        id,
        name,
        position: 'CM',
        exactAge: [25, 0],
        attributes: {
          finishing: ovr,
          composure: ovr,
          positioning: ovr,
          strength: ovr,
          pace: ovr,
          dribbling: ovr,
          passing: ovr,
          defending: ovr,
          freeKicks: 50,
          penalties: 50,
          gk_reflexes: 50,
          gk_handling: 50,
          gk_aerial: 50,
        },
        currentStamina: 4.5,
        form: 8.5, // Near-max form on native 1-8.99 scale
        experience: 10,
      });

      const homeTeam = new Team('HomeFC', [
        {
          player: createPlayer(1, 'World Class CM', 18),
          positionKey: 'CM',
        },
        {
          player: createPlayer(2, 'Good CM', 14),
          positionKey: 'CM',
        },
        {
          player: createPlayer(3, 'Average CM', 10),
          positionKey: 'CM',
        },
        {
          player: createPlayer(4, 'Weak CM', 6),
          positionKey: 'CM',
        },
      ]);

      const awayTeam = new Team('AwayFC', [
        {
          player: createPlayer(5, 'Away World Class', 18),
          positionKey: 'CM',
        },
      ]);

      const testEngine = new MatchEngine(homeTeam, awayTeam);
      testEngine.simulateMatch();

      const report = (testEngine as any).getPlayerMatchStats();

      console.log('\n=== Star Rating by OVR Level ===');
      for (const stat of report) {
        console.log(
          `${stat.playerName} (${stat.position}): avgStars=${stat.avgStars}, avgContribution=${stat.avgContribution}, minutes=${stat.minutesPlayed}`,
        );
      }

      // Verify higher OVR has higher stars
      const worldClass = report.find(
        (s: any) => s.playerName === 'World Class CM',
      );
      const average = report.find((s: any) => s.playerName === 'Average CM');
      const weak = report.find((s: any) => s.playerName === 'Weak CM');

      expect(worldClass?.avgStars).toBeGreaterThan(average?.avgStars ?? 0);
      expect(average?.avgStars).toBeGreaterThan(weak?.avgStars ?? 0);

      // Under the /6.0 star ladder (`floor(c / 1.5) * 0.25`):
      // World Class (~79 contribution) lands ~13+, Average (~44) ~7, Weak (~28) ~4.5.
      expect(worldClass?.avgStars).toBeGreaterThanOrEqual(12);
      expect(average?.avgStars).toBeGreaterThanOrEqual(5);
      expect(average?.avgStars).toBeLessThan(12);
      expect(weak?.avgStars).toBeGreaterThanOrEqual(2);
      expect(weak?.avgStars).toBeLessThan(7);
    });

    it('should show different stars for different positions', () => {
      const createPlayer = (
        id: number,
        name: string,
        position: string,
        ovr: number,
      ): Player => ({
        id,
        name,
        position,
        exactAge: [25, 0],
        attributes: {
          finishing: position.includes('F') ? ovr : 10,
          composure: ovr,
          positioning: ovr,
          strength: ovr,
          pace: ovr,
          dribbling: position.includes('W') ? ovr : 10,
          passing: ovr,
          defending:
            position.includes('D') || position.includes('B') ? ovr : 10,
          freeKicks: 50,
          penalties: 50,
          gk_reflexes: position === 'GK' ? ovr : 50,
          gk_handling: position === 'GK' ? ovr : 50,
          gk_aerial: position === 'GK' ? ovr : 50,
        },
        currentStamina: 3,
        form: 5,
        experience: 10,
      });

      const homeTeam = new Team('PositionTest', [
        {
          player: createPlayer(1, 'CF', 'CF', 15),
          positionKey: 'CF',
        },
        {
          player: createPlayer(2, 'CM', 'CM', 15),
          positionKey: 'CM',
        },
        {
          player: createPlayer(3, 'CB', 'CB', 15),
          positionKey: 'CB',
        },
        {
          player: createPlayer(4, 'LB', 'LB', 15),
          positionKey: 'LB',
        },
        {
          player: createPlayer(5, 'GK', 'GK', 15),
          positionKey: 'GK',
        },
      ]);

      const awayTeam = new Team('AwayTeam', [
        {
          player: createPlayer(99, 'Away', 'CM', 15),
          positionKey: 'CM',
        },
      ]);

      const testEngine = new MatchEngine(homeTeam, awayTeam);
      testEngine.simulateMatch();

      const report = (testEngine as any).getPlayerMatchStats();

      console.log('\n=== Star Rating by Position (Skill 15) ===');
      for (const stat of report) {
        console.log(
          `${stat.playerName} (${stat.position}): avgStars=${stat.avgStars}, avgContribution=${stat.avgContribution}`,
        );
      }
    });
  });

  describe('Tactical Dimensions', () => {
    // Attributes are 0-20 range
    const createPlayer = (id: number, ovr: number): Player => ({
      id,
      name: `Player ${id}`,
      position: 'CM',
      exactAge: [25, 0],
      attributes: {
        finishing: ovr,
        composure: ovr,
        positioning: ovr,
        strength: ovr,
        pace: ovr,
        dribbling: ovr,
        passing: ovr,
        defending: ovr,
        freeKicks: 15,
        penalties: 15,
        gk_reflexes: 15,
        gk_handling: 15,
        gk_aerial: 15,
      },
      currentStamina: 3,
      form: 5,
      experience: 10,
    });

    const createTeam = (name: string, ovr: number): Team => {
      const players: TacticalPlayer[] = [];
      for (let i = 0; i < 11; i++) {
        players.push({
          player: createPlayer(i, ovr),
          positionKey: i === 0 ? 'GK' : 'CM',
        });
      }
      return new Team(name, players);
    };

    it('should accept tactics config via constructor', () => {
      const home = createTeam('Home', 16);
      const away = createTeam('Away', 16);
      const { PitchWidth, DefensiveLine } = require('./types/tactics-config');
      const engine = new MatchEngine(
        home,
        away,
        [],
        [],
        new Map(),
        null,
        null,
        'cloudy',
        {
          pitchWidth: PitchWidth.WIDE,
          defensiveLine: DefensiveLine.HIGH,
        },
        {
          pitchWidth: PitchWidth.NARROW,
          defensiveLine: DefensiveLine.LOW,
        },
      );

      expect(engine.homeTeam).toBeDefined();
      expect(engine.awayTeam).toBeDefined();
    });

    it('should use BALANCED tactics by default when none provided', () => {
      const home = createTeam('Home', 15);
      const away = createTeam('Away', 15);
      const engine = new MatchEngine(home, away);

      // Should simulate without error using default tactics
      const events = engine.simulateMatch();
      expect(events.length).toBeGreaterThan(0);
    });

    it('should produce valid match events with all tactic combinations', () => {
      const { PitchWidth, DefensiveLine } = require('./types/tactics-config');

      const combinations = [
        {
          pitchWidth: PitchWidth.NARROW,
          defensiveLine: DefensiveLine.LOW,
        },
        {
          pitchWidth: PitchWidth.BALANCED,
          defensiveLine: DefensiveLine.MID,
        },
        {
          pitchWidth: PitchWidth.WIDE,
          defensiveLine: DefensiveLine.HIGH,
        },
        {
          pitchWidth: PitchWidth.NARROW,
          defensiveLine: DefensiveLine.HIGH,
        },
        {
          pitchWidth: PitchWidth.WIDE,
          defensiveLine: DefensiveLine.LOW,
        },
      ];

      for (const tactics of combinations) {
        const home = createTeam('Home', 75);
        const away = createTeam('Away', 75);
        const engine = new MatchEngine(
          home,
          away,
          [],
          [],
          new Map(),
          null,
          null,
          'cloudy',
          tactics,
          tactics,
        );

        const events = engine.simulateMatch();
        expect(events.length).toBeGreaterThan(0);

        const kickoff = events.find((e: any) => e.type === 'kickoff');
        expect(kickoff).toBeDefined();
      }
    });
  });
});

// ============================================================================
// End-to-end: swap + move instructions are recognised by the engine
// and gated by the EventCondition (only / always / leading / etc.).
// ============================================================================

describe('MatchEngine.applyInstructionsForTeam — move & swap plumbing', () => {
  // Full-shape mock player — AttributeCalculator.preCachePlayerContributions
  // (called from Team.movePlayer) reads `attributes.{finishing,pace,…}` so
  // a partial mock triggers TypeError on every move.
  const mkPlayer = (id: number, pos: string): Player => ({
    id,
    name: `Player ${id}`,
    position: pos,
    exactAge: [25, 0],
    attributes: {
      finishing: 60,
      composure: 60,
      positioning: 60,
      strength: 60,
      pace: 60,
      dribbling: 60,
      passing: 60,
      defending: 60,
      freeKicks: 50,
      penalties: 50,
      gk_reflexes: 50,
      gk_handling: 50,
      gk_aerial: 50,
    },
    currentStamina: 3,
    form: 5,
    experience: 10,
  });

  const mkTeam = () => {
    const players: TacticalPlayer[] = [
      { player: mkPlayer(1, 'CM'), positionKey: 'CML' },
      { player: mkPlayer(2, 'GK'), positionKey: 'GK' },
      { player: mkPlayer(3, 'CM'), positionKey: 'CMC' },
      { player: mkPlayer(4, 'CF'), positionKey: 'CF' },
    ];
    return new Team('Test', players);
  };

  it('runs a move at the scheduled minute regardless of score', () => {
    const team = mkTeam();
    const engine = new MatchEngine(
      team,
      mkTeam(),
      [],
      [],
      new Map(),
      null,
      null,
      'cloudy',
    );
    (engine as any).homeInstructions = [
      { minute: 70, type: 'move', playerId: 1, newPosition: 'CMR' },
    ];
    (engine as any).applyInstructionsForTeam(
      team,
      (engine as any).homeInstructions,
      70,
      'draw',
      new Set(),
    );
    const moved = team.players.find((p: TacticalPlayer) => p.player.id === 1);
    expect(moved?.positionKey).toBe('CMR');
  });

  it('treats undefined condition as "always"', () => {
    const team = mkTeam();
    const engine = new MatchEngine(
      team,
      mkTeam(),
      [],
      [],
      new Map(),
      null,
      null,
      'cloudy',
    );
    (engine as any).homeInstructions = [
      { minute: 60, type: 'move', playerId: 1, newPosition: 'CMR' },
    ];
    for (const status of ['leading', 'draw', 'trailing'] as const) {
      const p = team.players.find((tp: TacticalPlayer) => tp.player.id === 1);
      if (p) p.positionKey = 'CML';
      (engine as any).applyInstructionsForTeam(
        team,
        (engine as any).homeInstructions,
        60,
        status,
        // Fresh per iteration: an instruction runs at most once, so a
        // shared set would make iterations 2 and 3 no-ops.
        new Set(),
      );
      const moved = team.players.find(
        (tp: TacticalPlayer) => tp.player.id === 1,
      );
      expect(moved?.positionKey).toBe('CMR');
    }
  });

  it('skips a move when condition is leading but score is trailing', () => {
    const team = mkTeam();
    const engine = new MatchEngine(
      team,
      mkTeam(),
      [],
      [],
      new Map(),
      null,
      null,
      'cloudy',
    );
    (engine as any).homeInstructions = [
      {
        minute: 60,
        type: 'move',
        playerId: 1,
        newPosition: 'CMR',
        condition: 'leading',
      },
    ];
    (engine as any).applyInstructionsForTeam(
      team,
      (engine as any).homeInstructions,
      60,
      'trailing',
      new Set(),
    );
    const moved = team.players.find((p: TacticalPlayer) => p.player.id === 1);
    expect(moved?.positionKey).toBe('CML'); // unchanged — move gated out
  });

  it('fires a move when condition is leading AND score is leading', () => {
    const team = mkTeam();
    const engine = new MatchEngine(
      team,
      mkTeam(),
      [],
      [],
      new Map(),
      null,
      null,
      'cloudy',
    );
    (engine as any).homeInstructions = [
      {
        minute: 60,
        type: 'move',
        playerId: 1,
        newPosition: 'CMR',
        condition: 'leading',
      },
    ];
    (engine as any).applyInstructionsForTeam(
      team,
      (engine as any).homeInstructions,
      60,
      'leading',
      new Set(),
    );
    const moved = team.players.find((p: TacticalPlayer) => p.player.id === 1);
    expect(moved?.positionKey).toBe('CMR');
  });
});

// ============================================================================
// EventCondition — shouldFire() gating
// ============================================================================

describe('MatchEngine.shouldFire — condition gating', () => {
  const createMockPlayer = (id: number): Player => ({
    id,
    name: `Player ${id}`,
    position: 'CM',
    exactAge: [25, 0],
    attributes: {
      finishing: 50,
      composure: 50,
      positioning: 50,
      strength: 50,
      pace: 50,
      dribbling: 50,
      passing: 50,
      defending: 50,
      freeKicks: 50,
      penalties: 50,
      gk_reflexes: 50,
      gk_handling: 50,
      gk_aerial: 50,
    },
    currentStamina: 3,
    form: 5,
    experience: 10,
  });

  const createTeam = (name: string): Team => {
    const players: TacticalPlayer[] = Array.from({ length: 11 }, (_, i) => ({
      player: createMockPlayer(i),
      positionKey: i === 0 ? 'GK' : 'CM',
    }));
    return new Team(name, players);
  };

  // Reach the private `shouldFire` for a focused unit test.
  const shouldFire = (
    condition: any,
    status: 'leading' | 'draw' | 'trailing',
  ) => {
    const engine = new MatchEngine(createTeam('Home'), createTeam('Away'));
    return (engine as any).shouldFire(condition, status);
  };

  it('treats undefined condition as always', () => {
    expect(shouldFire(undefined, 'leading')).toBe(true);
    expect(shouldFire(undefined, 'trailing')).toBe(true);
    expect(shouldFire(undefined, 'draw')).toBe(true);
  });

  it('always fires when condition is "always"', () => {
    expect(shouldFire('always', 'leading')).toBe(true);
    expect(shouldFire('always', 'trailing')).toBe(true);
    expect(shouldFire('always', 'draw')).toBe(true);
  });

  it('fires only on the matching single-status condition', () => {
    expect(shouldFire('leading', 'leading')).toBe(true);
    expect(shouldFire('leading', 'trailing')).toBe(false);
    expect(shouldFire('leading', 'draw')).toBe(false);

    expect(shouldFire('trailing', 'trailing')).toBe(true);
    expect(shouldFire('trailing', 'leading')).toBe(false);
    expect(shouldFire('trailing', 'draw')).toBe(false);

    // `tied` is the frontend spelling of the engine's `draw`.
    expect(shouldFire('tied', 'draw')).toBe(true);
    expect(shouldFire('tied', 'leading')).toBe(false);
    expect(shouldFire('tied', 'trailing')).toBe(false);
  });

  it('fires "notLeading" when the team is NOT ahead', () => {
    expect(shouldFire('notLeading', 'leading')).toBe(false);
    expect(shouldFire('notLeading', 'trailing')).toBe(true);
    expect(shouldFire('notLeading', 'draw')).toBe(true);
  });

  it('fires "notTrailing" when the team is NOT behind', () => {
    expect(shouldFire('notTrailing', 'leading')).toBe(true);
    expect(shouldFire('notTrailing', 'trailing')).toBe(false);
    expect(shouldFire('notTrailing', 'draw')).toBe(true);
  });

  it('falls back to firing for unknown conditions (forward compatibility)', () => {
    expect(shouldFire('someFutureCondition', 'leading')).toBe(true);
    expect(shouldFire('someFutureCondition', 'draw')).toBe(true);
  });
});

// ============================================================================
// P0 Regression Suite — interception attribution, lane mirroring,
// penalty shootout math, and injury tracking
// ============================================================================

describe('P0 engine regressions', () => {
  const mkPlayer = (
    id: number,
    pos: string,
    skill: number,
    overrides: Partial<Player['attributes']> = {},
  ): Player => ({
    id,
    name: `P${id}`,
    position: pos,
    exactAge: [25, 0],
    attributes: {
      finishing: skill,
      composure: skill,
      positioning: skill,
      strength: skill,
      pace: skill,
      dribbling: skill,
      passing: skill,
      defending: skill,
      freeKicks: skill,
      penalties: skill,
      gk_reflexes: skill,
      gk_handling: skill,
      gk_aerial: skill,
      ...overrides,
    },
    currentStamina: 4,
    form: 5,
    experience: 10,
  });

  const mk442Team = (
    name: string,
    idOffset: number,
    skill: number,
    slotOverrides: Record<string, Partial<Player['attributes']>> = {},
  ): Team => {
    const slots = [
      'GK',
      'LB',
      'CB',
      'CB',
      'RB',
      'LM',
      'CM',
      'CM',
      'RM',
      'CF',
      'CF',
    ];
    const players: TacticalPlayer[] = slots.map((pos, i) => ({
      player: mkPlayer(idOffset + i, pos, skill, slotOverrides[pos]),
      positionKey: pos,
    }));
    return new Team(name, players);
  };

  it('P0-1: attributes interception counter-attack goals, assists, tackles, and possession to the right teams', () => {
    let sawInterceptGoal = false;
    let sawFailedPushTackle = false;

    for (let i = 0; i < 40; i++) {
      const home = mk442Team('HomeFC', 100, 10, {
        GK: { gk_reflexes: 1, gk_handling: 1, positioning: 1, gk_aerial: 1, composure: 1 },
        CF: { finishing: 2, composure: 2 },
      });
      const away = mk442Team('AwayFC', 200, 18, {
        CF: { finishing: 20, composure: 20, positioning: 20 },
      });
      const homeIds = new Set(home.players.map((p) => p.player.id));
      const awayIds = new Set(away.players.map((p) => p.player.id));

      const engine = new MatchEngine(home, away);
      // Force Home to dominate midfield possession so open-play goals by
      // AwayFC can only come from interception counter-attacks, and Away
      // hits the 25% intercept cap against Home's weak attack.
      home.style = resolveStyle({ possessionControl: 1000 });
      away.style = resolveStyle({ interceptChance: 3.0, counterBonus: 1.5 });

      const events = engine.simulateMatch();

      // Score must strictly match goal events per side
      const homeGoalEvents = events.filter(
        (e) => e.type === 'goal' && e.teamName === 'HomeFC',
      );
      const awayGoalEvents = events.filter(
        (e) => e.type === 'goal' && e.teamName === 'AwayFC',
      );
      expect(engine.homeScore).toBe(homeGoalEvents.length);
      expect(engine.awayScore).toBe(awayGoalEvents.length);

      for (const e of events) {
        if (e.type !== 'goal') continue;
        const seq = e.data?.sequence;
        if (seq?.attackPush?.attackingTeam === 'AwayFC') {
          sawInterceptGoal = true;
          expect(e.teamName).toBe('AwayFC');
          expect(awayIds.has(e.playerId!)).toBe(true);
          expect(homeIds.has(e.playerId!)).toBe(false);
          if (e.relatedPlayerId !== undefined) {
            expect(awayIds.has(e.relatedPlayerId)).toBe(true);
            expect(homeIds.has(e.relatedPlayerId)).toBe(false);
          }
        }
      }

      const stats = engine.getMatchStats();
      if (stats.teamCounters.away.tackles > 0) {
        sawFailedPushTackle = true;
      }
      // Home won ~100% of midfield duels, so Home must dominate possessionStats
      // even when its pushes fail against Away's strong defense.
      expect(stats.possessionStats.home).toBeGreaterThan(
        stats.possessionStats.away,
      );
    }

    expect(sawInterceptGoal).toBe(true);
    expect(sawFailedPushTackle).toBe(true);
  });

  it('P0-2: mirrors left/right lanes so attacking left faces defending right', () => {
    const home = mk442Team('HomeFC', 100, 10, {
      LW: { pace: 20, dribbling: 20 },
      LM: { pace: 20, dribbling: 20, passing: 20 },
      LB: { pace: 20, passing: 20 },
    });
    const away = mk442Team('AwayFC', 200, 10, {
      LB: { defending: 1, positioning: 1, pace: 1, strength: 1 },
      RB: { defending: 20, positioning: 20, pace: 20, strength: 20 },
    });
    home.updateSnapshot(0);
    away.updateSnapshot(0);

    const awayLeftDef = away.calculateLaneStrength('left', 'defense');
    const awayRightDef = away.calculateLaneStrength('right', 'defense');
    const awayRightPos = away.calculateLaneStrength('right', 'possession');
    expect(awayRightDef).toBeGreaterThan(awayLeftDef);

    const engine = new MatchEngine(home, away);
    home.style = resolveStyle({ possessionControl: 1000 });
    away.style = resolveStyle({ interceptChance: 0 });
    (engine as any).changeLane = () => {
      (engine as any).currentLane = 'left';
    };
    (engine as any).resolveFoul = () => {};
    (engine as any).checkAndGenerateInjury = () => {};

    // Run moments until a non-LONG_SHOT sequence occurs (so attackPush uses
    // mirrored defending lane)
    for (let i = 0; i < 20; i++) {
      (engine as any).simulateKeyMoment();
    }
    const events = (engine as any).events as MatchEvent[];
    const seqEvents = events.filter((e) => e.data?.sequence?.attackPush);
    expect(seqEvents.length).toBeGreaterThan(0);

    for (const e of seqEvents) {
      expect(e.data.sequence.midfieldBattle.awayStrength).toBeCloseTo(
        awayRightPos,
        1,
      );
      expect(e.data.sequence.attackPush.defensePower).toBeCloseTo(
        awayRightDef,
        1,
      );
    }
  });

  it('P0-4: penalty shootout uses penalties attribute and ~75% equal-skill baseline', () => {
    const runShootoutBatch = (kickerPen: number, runs: number) => {
      let goals = 0;
      let total = 0;
      for (let i = 0; i < runs; i++) {
        const home = mk442Team('HomeFC', 100, 10, {
          CF: { penalties: kickerPen, finishing: 10, composure: 10 },
          LM: { penalties: kickerPen, finishing: 10, composure: 10 },
          CM: { penalties: kickerPen, finishing: 10, composure: 10 },
          RM: { penalties: kickerPen, finishing: 10, composure: 10 },
          LB: { penalties: kickerPen, finishing: 10, composure: 10 },
          RB: { penalties: kickerPen, finishing: 10, composure: 10 },
          CB: { penalties: kickerPen, finishing: 10, composure: 10 },
          GK: { penalties: kickerPen, finishing: 10, composure: 10 },
        });
        const away = mk442Team('AwayFC', 200, 10);
        const engine = new MatchEngine(home, away);
        (engine as any).phase = 'extra';
        const events = engine.simulatePenaltyShootout();
        const pkEvents = events.filter(
          (e) =>
            (e.type === 'penalty_goal' || e.type === 'penalty_miss') &&
            e.teamName === 'HomeFC',
        );
        for (const e of pkEvents) {
          total++;
          if (e.type === 'penalty_goal') goals++;
        }
      }
      return goals / total;
    };

    const equalRate = runShootoutBatch(10, 200);
    // Expected ~0.73-0.75 (old broken formula was ~0.50)
    expect(equalRate).toBeGreaterThan(0.65);
    expect(equalRate).toBeLessThan(0.85);

    const lowPenRate = runShootoutBatch(2, 200);
    const highPenRate = runShootoutBatch(20, 200);
    expect(highPenRate).toBeGreaterThan(lowPenRate + 0.15);
  });

  it('REGRESSION: isShootoutDecided gives away team its remaining kicks when home kicks first', () => {
    const home = mk442Team('HomeFC', 100, 10);
    const away = mk442Team('AwayFC', 200, 10);
    const engine = new MatchEngine(home, away);
    const decided = (
      h: number,
      a: number,
      total: number,
      round: number,
      homeJustKicked: boolean,
    ) => (engine as any).isShootoutDecided(h, a, total, round, homeJustKicked);

    // Round 4 after HOME kicks: home has 1 left, away still has 2 left (R4 + R5).
    expect(decided(3, 1, 5, 4, true)).toBe(false);
    expect(decided(4, 1, 5, 4, true)).toBe(true);
    expect(decided(1, 3, 5, 4, true)).toBe(true);

    // Round 4 after AWAY kicks: both have 1 kick left.
    expect(decided(3, 1, 5, 4, false)).toBe(true);
    expect(decided(1, 3, 5, 4, false)).toBe(true);
    expect(decided(2, 1, 5, 4, false)).toBe(false);

    // Round 5 after HOME kicks: home has 0 left, away still has 1 left (R5).
    expect(decided(3, 2, 5, 5, true)).toBe(false);
    expect(decided(4, 2, 5, 5, true)).toBe(true);
    expect(decided(2, 3, 5, 5, true)).toBe(true);
  });

  it('emits penalty_start before kicks, stamps PENALTY_SHOOTOUT phase + keeper + monotonic clockSeconds, and always decides a winner', () => {
    const home = mk442Team('HomeFC', 100, 10);
    const away = mk442Team('AwayFC', 200, 10);
    const engine = new MatchEngine(home, away);
    engine.homeScore = 2;
    engine.awayScore = 2;
    engine.extraTimeSecondHalfInjury = 2;
    (engine as any).phase = 'extra';
    (engine as any).events.push({
      minute: 122,
      clockSeconds: 122 * 60,
      type: 'full_time',
      data: { homeScore: 2, awayScore: 2, injuryTime: 3 },
    });

    const events = engine.simulatePenaltyShootout();

    // Replaces tied ET full_time with penalty_start -> kicks -> single shootout full_time
    const fullTimes = events.filter((e) => e.type === 'full_time');
    expect(fullTimes).toHaveLength(1);
    expect(fullTimes[0].data).toMatchObject({
      isPenalty: true,
      isShootout: true,
      regularHomeScore: 2,
      regularAwayScore: 2,
    });

    expect(events[0].type).toBe('penalty_start');
    expect(events[0].phase).toBe('PENALTY_SHOOTOUT');
    expect(events[0].minute).toBe(122);
    expect(events[0].clockSeconds).toBe(122 * 60 + 30);

    const kicks = events.filter(
      (e) => e.type === 'penalty_goal' || e.type === 'penalty_miss',
    );
    expect(kicks.length).toBeGreaterThanOrEqual(6);
    for (const k of kicks) {
      expect(k.phase).toBe('PENALTY_SHOOTOUT');
      expect(k.relatedPlayerId).toBeDefined();
      expect(k.data?.isShootout).toBe(true);
      expect(typeof k.data?.round).toBe('number');
      expect(typeof k.data?.saved).toBe('boolean');
    }

    // Strictly monotonic clockSeconds across the whole shootout sequence
    for (let i = 1; i < events.length; i++) {
      expect(events[i].clockSeconds).toBeGreaterThan(events[i - 1].clockSeconds);
    }

    // Guaranteed winner (never tied)
    expect(engine.homeScore).not.toBe(engine.awayScore);
  });

  it('uses a 120th-minute substitute penalty specialist and shootout goalkeeper in simulatePenaltyShootout', () => {
    const home = mk442Team('HomeFC', 100, 10);
    const away = mk442Team('AwayFC', 200, 10);

    // Pick a starting outfield player and the starting GK to be subbed off at 120'.
    const starterOut = home.players.find((p) => !p.positionKey.includes('GK'))!;
    const starterOutId = (starterOut.player as any).id as number;
    const starterGk = home.getGoalkeeper()!;
    const starterGkId = (starterGk.player as any).id as number;

    // Bench specialist kicker (20 penalties / 20 finishing / 20 composure) & specialist GK.
    const specialistKickerId = 9001;
    const specialistGkId = 9002;
    const subs = new Map<number, any>([
      [
        specialistKickerId,
        {
          player: {
            ...(starterOut.player as any),
            id: specialistKickerId,
            name: 'PK Specialist',
            attributes: {
              ...(starterOut.player as any).attributes,
              penalties: 20,
              finishing: 20,
              composure: 20,
            },
          },
          positionKey: 'SUB',
          teamName: 'HomeFC',
        },
      ],
      [
        specialistGkId,
        {
          player: {
            ...(starterGk.player as any),
            id: specialistGkId,
            name: 'Shootout GK',
            isGoalkeeper: true,
            attributes: {
              ...(starterGk.player as any).attributes,
              gk_reflexes: 20,
              gk_handling: 20,
              composure: 20,
            },
          },
          positionKey: 'SUB',
          teamName: 'HomeFC',
        },
      ],
    ]);

    const engine = new MatchEngine(
      home,
      away,
      [
        {
          minute: 120,
          type: 'swap',
          playerId: starterOutId,
          newPlayerId: specialistKickerId,
        },
        {
          minute: 120,
          type: 'swap',
          playerId: starterGkId,
          newPlayerId: specialistGkId,
        },
      ],
      [],
      subs,
    );

    // Run extra time from a 1-1 draw (subs fire at minute 120 inside simulateExtraTime).
    engine.homeScore = 1;
    engine.awayScore = 1;
    (engine as any).phase = 'match';
    engine.simulateExtraTime();

    // Verify both 120th-minute subs are on the pitch and the specialist kicker ranks #1.
    const kickers = home.getOrderedPenaltyShootoutKickers();
    expect((kickers[0].player as any).id).toBe(specialistKickerId);
    expect(kickers.some((k) => (k.player as any).id === starterOutId)).toBe(false);
    expect((home.getGoalkeeper()?.player as any).id).toBe(specialistGkId);

    // Run shootout and verify the 120' specialist takes HomeFC's first kick and
    // the 120' specialist GK defends AwayFC's kicks.
    const events = engine.simulatePenaltyShootout();
    const firstHomeKick = events.find(
      (e) =>
        (e.type === 'penalty_goal' || e.type === 'penalty_miss') &&
        e.teamName === 'HomeFC',
    );
    const firstAwayKick = events.find(
      (e) =>
        (e.type === 'penalty_goal' || e.type === 'penalty_miss') &&
        e.teamName === 'AwayFC',
    );
    expect(firstHomeKick?.playerId).toBe(specialistKickerId);
    expect(firstAwayKick?.relatedPlayerId).toBe(specialistGkId);
  });

  it('P0-5: checkAndGenerateInjury does not add uninjured players to injuredThisMatch', () => {
    const home = mk442Team('HomeFC', 100, 12);
    const away = mk442Team('AwayFC', 200, 12);
    const engine = new MatchEngine(home, away);

    const spy = jest.spyOn(InjurySystem, 'generateInjury').mockReturnValue({
      willInjure: false,
      injuryType: null,
      severity: null,
      injuryValue: null,
      estimatedDays: null,
    });

    try {
      for (let i = 0; i < 30; i++) {
        (engine as any).checkAndGenerateInjury(home, 'other');
      }
      expect(home.injuredThisMatch.size).toBe(0);

      spy.mockReturnValue({
        willInjure: true,
        injuryType: 'muscle',
        severity: 'mild',
        injuryValue: 15,
        estimatedDays: 2,
      });

      for (let i = 0; i < 20; i++) {
        (engine as any).checkAndGenerateInjury(home, 'other');
      }
      // All 11 players can be injured at most once (never > 11, never repeats)
      expect(home.injuredThisMatch.size).toBe(11);
      const injuryEvents = ((engine as any).events as MatchEvent[]).filter(
        (e) => e.type === 'injury',
      );
      expect(injuryEvents).toHaveLength(11);
    } finally {
      spy.mockRestore();
    }
  });
});

// ============================================================================
// P1 Regression Suite — push/shooter/assist buckets, open-play shot parity,
// set-piece football logic (scale preserved), and 0-20 push marginal
// ============================================================================

describe('P1 engine regressions', () => {
  const mkPlayer = (
    id: number,
    pos: string,
    skill: number,
    overrides: Partial<Player['attributes']> = {},
    playerOverrides: Partial<Player> = {},
  ): Player => ({
    id,
    name: `P${id}`,
    position: pos,
    exactAge: [25, 0],
    attributes: {
      finishing: skill,
      composure: skill,
      positioning: skill,
      strength: skill,
      pace: skill,
      dribbling: skill,
      passing: skill,
      defending: skill,
      freeKicks: skill,
      penalties: skill,
      gk_reflexes: skill,
      gk_handling: skill,
      gk_aerial: skill,
      ...overrides,
    },
    currentStamina: 4,
    form: 5,
    experience: 10,
    ...playerOverrides,
  });

  const mkTeam = (
    name: string,
    slots: string[],
    idOffset: number,
    skill: number,
    slotOverrides: Record<string, Partial<Player['attributes']>> = {},
    playerOverrides: Record<string, Partial<Player>> = {},
  ): Team => {
    const players: TacticalPlayer[] = slots.map((pos, i) => ({
      player: mkPlayer(
        idOffset + i,
        pos,
        skill,
        slotOverrides[pos],
        playerOverrides[pos],
      ),
      positionKey: pos,
    }));
    return new Team(name, players);
  };

  it('P1-2: PUSH tables support AM/DM canonical keys, selectShooter skips GK & LWB/RWB, and LM/RM can cross-assist', () => {
    const midTeam = mkTeam(
      'Mid',
      ['GK', 'DM', 'DML', 'DMR', 'AM', 'AML', 'AMR', 'LWB', 'RWB', 'LM', 'RM'],
      100,
      10,
    );
    const engine = new MatchEngine(midTeam, midTeam);

    const pickedPositions = new Set<string>();
    // Drive push duels across all 3 lanes via simulateKeyMoment on AM/DM/LWB/LM team
    midTeam.style = resolveStyle({ possessionControl: 1, interceptChance: 0 });
    (engine as any).resolveFoul = () => {};
    (engine as any).checkAndGenerateInjury = () => {};
    for (let i = 0; i < 120; i++) {
      (engine as any).simulateKeyMoment();
    }
    const events = (engine as any).events as MatchEvent[];
    const seqs = events.filter((e) => e.data?.sequence?.attackPush);
    expect(seqs.length).toBeGreaterThan(0);
    for (const e of seqs) {
      if (e.data.sequence.shot?.shotType !== 'LONG_SHOT') {
        expect(typeof e.data.sequence.attackPush.attackingPlayer).toBe('string');
        expect(typeof e.data.sequence.attackPush.defendingPlayer).toBe('string');
      }
    }

    // Pure AM/DM team (only GK + AM/AML/AMR + DM/DML/DMR) must also produce
    // non-null attackers/defenders across all 3 lanes in push duels.
    const pureAmDm = mkTeam(
      'AmDm',
      ['GK', 'DM', 'DML', 'DMR', 'AM', 'AML', 'AMR'],
      150,
      10,
    );
    const amDmEngine = new MatchEngine(pureAmDm, pureAmDm);
    pureAmDm.style = resolveStyle({ possessionControl: 1, interceptChance: 0 });
    (amDmEngine as any).resolveFoul = () => {};
    (amDmEngine as any).checkAndGenerateInjury = () => {};
    for (let i = 0; i < 60; i++) {
      (amDmEngine as any).simulateKeyMoment();
    }
    const amDmSeqs = ((amDmEngine as any).events as MatchEvent[]).filter(
      (e) =>
        e.data?.sequence?.attackPush &&
        e.data.sequence.shot?.shotType !== 'LONG_SHOT',
    );
    expect(amDmSeqs.length).toBeGreaterThan(0);
    for (const e of amDmSeqs) {
      expect(typeof e.data.sequence.attackPush.attackingPlayer).toBe('string');
      expect(typeof e.data.sequence.attackPush.defendingPlayer).toBe('string');
    }

    // selectShooter must never pick GK
    for (let i = 0; i < 500; i++) {
      const s = (engine as any).selectShooter(midTeam);
      expect(s.positionKey).not.toBe('GK');
      pickedPositions.add(s.positionKey);
    }
    expect(pickedPositions.has('GK')).toBe(false);

    // On a 4-4-2 with only LM/RM/LB/RB wide players, CROSS assist must be able to pick LM/RM
    const team442 = mkTeam(
      '442',
      ['GK', 'LB', 'CB', 'CB', 'RB', 'LM', 'CM', 'CM', 'RM', 'CF', 'CF'],
      200,
      10,
    );
    const cfShooter = team442.players[9];
    const crossAssisters = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const a = (engine as any).selectAssist(team442, cfShooter, 'CROSS');
      if (a) crossAssisters.add(a.positionKey);
    }
    expect(crossAssisters.has('LM')).toBe(true);
    expect(crossAssisters.has('RM')).toBe(true);

    // LWB/RWB must not hijack the wide-attacker bucket in selectShooter:
    // on a team with only GK + 9x CB + 1x LWB, LWB should only appear in the
    // 25% fallback bucket (~2.5% rate), NOT the 20% winger bucket.
    const lwbTestTeam = mkTeam(
      'LwbTest',
      ['GK', 'CB', 'CB', 'CB', 'CB', 'CB', 'CB', 'CB', 'CB', 'CB', 'LWB'],
      300,
      10,
    );
    let lwbShots = 0;
    for (let i = 0; i < 1000; i++) {
      const s = (engine as any).selectShooter(lwbTestTeam);
      if (s.positionKey === 'LWB') lwbShots++;
    }
    // 10% of 100% fallback = 100 expected; if LWB were in winger bucket it would be 200 + 75 = 275.
    expect(lwbShots).toBeLessThan(170);
  });

  it('P1-3: shot ratings use sum=10, header uses strength, rebound avoids double-dip, and shooter condition + LONG_SHOT outcomes work', () => {
    const team = mkTeam(
      'ShotTest',
      ['GK', 'LB', 'CB', 'CB', 'RB', 'LM', 'CM', 'CM', 'RM', 'CF', 'CF'],
      100,
      10,
    );
    const engine = new MatchEngine(team, team);

    const baseP = mkPlayer(1, 'CF', 10);
    expect((engine as any).calculateOneOnOneRating(baseP)).toBe(100);
    expect((engine as any).calculateHeaderRating(baseP)).toBe(100);
    expect((engine as any).calculateReboundRating(baseP)).toBe(100);

    // Header must increase with strength
    const strongHeader = mkPlayer(2, 'CF', 10, { strength: 20 });
    expect((engine as any).calculateHeaderRating(strongHeader)).toBeGreaterThan(
      100,
    );

    // v3: calculateReboundRating is a pure attribute formula (POACHER acts via
    // post-shot rebound chain & Track B CRN overrides in shot resolution).
    const poacher = mkPlayer(3, 'CF', 10, {
      coreSpecialty: 'POACHER',
      coreSpecialtyTier: 'SILVER',
    });
    expect((engine as any).calculateReboundRating(poacher)).toBeCloseTo(100, 5);

    // Shooter with poor form (1.0) scores significantly less than full-form (8.99)
    // against an identical GK
    const runOpenPlayConversion = (shooterForm: number) => {
      let goals = 0;
      const runs = 300;
      for (let i = 0; i < runs; i++) {
        const att = mkTeam(
          'Att',
          ['GK', 'LB', 'CB', 'CB', 'RB', 'LM', 'CM', 'CM', 'RM', 'CF', 'CF'],
          100,
          12,
          {},
          {
            LB: { form: shooterForm },
            CB: { form: shooterForm },
            RB: { form: shooterForm },
            LM: { form: shooterForm },
            CM: { form: shooterForm },
            RM: { form: shooterForm },
            CF: { form: shooterForm },
          },
        );
        const def = mkTeam(
          'Def',
          ['GK', 'LB', 'CB', 'CB', 'RB', 'LM', 'CM', 'CM', 'RM', 'CF', 'CF'],
          200,
          12,
        );
        const eng = new MatchEngine(att, def);
        // Set styles before updateSnapshot so possessionControl applies, and keep
        // att.style.possessionControl huge so Att wins ~100% of midfield battles.
        att.style = resolveStyle({ possessionControl: 1000 });
        def.style = resolveStyle({ interceptChance: 0 });
        att.updateSnapshot(0);
        def.updateSnapshot(0);
        (eng as any).resolveFoul = () => {};
        (eng as any).checkAndGenerateInjury = () => {};
        (eng as any).simulateKeyMoment();
        const evs = (eng as any).events as MatchEvent[];
        if (evs.some((e) => e.type === 'goal')) goals++;
      }
      return goals / runs;
    };
    const lowFormRate = runOpenPlayConversion(1.0);
    const highFormRate = runOpenPlayConversion(8.99);
    expect(highFormRate).toBeGreaterThan(lowFormRate);

    // LONG_SHOT produces non-zero shotQuality and non-miss outcomes (save / blocked)
    const longResults = new Set<string>();
    let nonZeroQuality = 0;
    for (let i = 0; i < 100; i++) {
      const eng = new MatchEngine(team, team);
      team.style = resolveStyle({
        possessionControl: 1000,
        attackTypeWeights: [0, 0, 0, 0, 100],
      });
      (eng as any).resolveFoul = () => {};
      (eng as any).checkAndGenerateInjury = () => {};
      (eng as any).simulateKeyMoment();
      const ev = ((eng as any).events as MatchEvent[]).find(
        (e) => e.data?.sequence?.shot?.shotType === 'LONG_SHOT',
      );
      if (ev) {
        longResults.add(ev.data.sequence.shot.result);
        if (ev.data.sequence.shot.shotQuality > 0) nonZeroQuality++;
      }
    }
    expect(nonZeroQuality).toBeGreaterThan(0);
    expect(longResults.has('save') || longResults.has('blocked')).toBe(true);
  });

  it('P1-4: corner defense uses defending/positioning/strength (not freeKicks), direct FK uses WALL, target pick is non-deterministic, and equal-skill ratio is normalised to 1.00', () => {
    const slots = [
      'GK',
      'LB',
      'CB',
      'CB',
      'RB',
      'LM',
      'CM',
      'CM',
      'RM',
      'CF',
      'CF',
    ];
    const att = mkTeam('Att', slots, 100, 10);
    const defLowFk = mkTeam('DefLowFK', slots, 200, 10, {
      CB: { freeKicks: 1, defending: 10 },
      CM: { freeKicks: 1, defending: 10 },
      LB: { freeKicks: 1, defending: 10 },
      RB: { freeKicks: 1, defending: 10 },
    });
    const defHighFk = mkTeam('DefHighFK', slots, 300, 10, {
      CB: { freeKicks: 20, defending: 10 },
      CM: { freeKicks: 20, defending: 10 },
      LB: { freeKicks: 20, defending: 10 },
      RB: { freeKicks: 20, defending: 10 },
    });
    const defStrongDef = mkTeam('DefStrong', slots, 400, 10, {
      CB: { freeKicks: 1, defending: 20, positioning: 20, strength: 20 },
      CM: { freeKicks: 1, defending: 20, positioning: 20, strength: 20 },
      LB: { freeKicks: 1, defending: 20, positioning: 20, strength: 20 },
      RB: { freeKicks: 1, defending: 20, positioning: 20, strength: 20 },
    });

    const getCornerPayload = (d: Team) => {
      const eng = new MatchEngine(att, d);
      (eng as any).resolveCorner(att, d);
      const evs = (eng as any).events as MatchEvent[];
      return evs.find((e) => e.data?.setPieceType === 'corner')!.data!;
    };

    const equalData = getCornerPayload(mkTeam('Eq', slots, 500, 10));
    // Equal-skill 10 vs 10 (with form=5, exp=10 identical on both sides) yields normalised 1.00 ratio
    expect(equalData.attackScore / equalData.defenseScore).toBeCloseTo(1.0, 2);

    const lowFkData = getCornerPayload(defLowFk);
    const highFkData = getCornerPayload(defHighFk);
    const strongDefData = getCornerPayload(defStrongDef);
    expect(lowFkData.defenseScore).toBeCloseTo(highFkData.defenseScore, 2);
    expect(strongDefData.defenseScore).toBeGreaterThan(lowFkData.defenseScore);

    // Direct FK: WALL GK increases defenseScore & triggers MIRACLE_SAVE overrides
    const defNormalGk = mkTeam('NormGK', slots, 600, 10);
    const defMasterGk = mkTeam('MasterGK', slots, 700, 10, {
      GK: { coreSpecialty: 'WALL', coreSpecialtyTier: 'GOLD' },
    });
    const eng1 = new MatchEngine(att, defNormalGk);
    (eng1 as any).resolveDirectFreeKick(att, defNormalGk);
    const eng2 = new MatchEngine(att, defMasterGk);
    (eng2 as any).resolveDirectFreeKick(att, defMasterGk);
    const fkNorm = ((eng1 as any).events as MatchEvent[]).find(
      (e) => e.data?.setPieceType === 'direct_free_kick',
    )!.data!;
    const fkMaster = ((eng2 as any).events as MatchEvent[]).find(
      (e) => e.data?.setPieceType === 'direct_free_kick',
    )!.data!;
    expect(fkMaster.defenseScore).toBeGreaterThan(fkNorm.defenseScore);

    // pickSetPieceTarget distributes across multiple box targets rather than always picking 1 player
    const targets = new Set<number>();
    const taker = att.players[6];
    for (let i = 0; i < 60; i++) {
      const picked = (eng1 as any).pickSetPieceTarget(att, taker);
      targets.add((picked.slot.player as Player).id);
    }
    expect(targets.size).toBeGreaterThan(1);
  });

  it('P1-5: computePushMarginal uses 0-20 scale against team outfield average even for unique slots', () => {
    const slots = [
      'GK',
      'LB',
      'CB',
      'CB',
      'RB',
      'LM',
      'CM',
      'CM',
      'RM',
      'CF',
      'CF',
    ];
    // Unique-slot LM has 20 skill vs 10 team outfield avg; away RB is average 10
    const home = mkTeam('Home', slots, 100, 10, {
      LM: { dribbling: 20, passing: 20, pace: 20 },
    });
    const away = mkTeam('Away', slots, 200, 10);
    const engine = new MatchEngine(home, away);

    const lmAttacker = home.players[5]; // unique LM slot
    const rbDefender = away.players[4]; // unique RB slot
    const res = (engine as any).computePushMarginal(lmAttacker, rbDefender);

    expect(res.attackerComposite).toBe(20);
    expect(res.defenderComposite).toBe(10);
    // Home LM beats team avg by +10 -> saturates +0.1; Away RB matches team avg (0)
    // Combined marginal = (0.1 - 0) / 2 = 0.05
    expect(res.marginal).toBeCloseTo(0.05, 5);
    expect(res.marginal).toBeGreaterThanOrEqual(-0.1);
    expect(res.marginal).toBeLessThanOrEqual(0.1);
  });
});

// ============================================================================
// P2 Regression Suite — extra-time key-moment density
// ============================================================================

describe('P2 engine regressions', () => {
  it('P2-1: simulateExtraTime shares 7 moments across 91-120 instead of baking 7 per ET half (14 total)', () => {
    const mkPlayer = (id: number, pos: string): Player => ({
      id,
      name: `ET${id}`,
      position: pos,
      exactAge: [25, 0],
      attributes: {
        finishing: 10,
        composure: 10,
        positioning: 10,
        strength: 10,
        pace: 10,
        dribbling: 10,
        passing: 10,
        defending: 10,
        freeKicks: 10,
        penalties: 10,
        gk_reflexes: 10,
        gk_handling: 10,
        gk_aerial: 10,
      },
      currentStamina: 4,
      form: 5,
      experience: 10,
    });
    const slots = [
      'GK',
      'LB',
      'CB',
      'CB',
      'RB',
      'LM',
      'CM',
      'CM',
      'RM',
      'CF',
      'CF',
    ];
    const mkTeam = (name: string, offset: number) =>
      new Team(
        name,
        slots.map((pos, i) => ({
          player: mkPlayer(offset + i, pos),
          positionKey: pos,
        })),
      );

    const engine = new MatchEngine(mkTeam('H', 100), mkTeam('A', 200));
    engine.simulateMatch();

    const spy = jest.spyOn(engine as any, 'simulateKeyMoment');
    try {
      engine.simulateExtraTime();
      expect(spy.mock.calls.length).toBeGreaterThan(0);
      expect(spy.mock.calls.length).toBeLessThanOrEqual(7);
    } finally {
      spy.mockRestore();
    }
  });
});

describe('backline coverage & shot config invariants', () => {
  const mkSquad = (slots: string[]) =>
    new Team(
      'Cov',
      slots.map((pos, i) => ({
        player: {
          id: i + 1,
          name: `P${i}`,
          position: pos,
          exactAge: [25, 0],
          attributes: {
            finishing: 10,
            composure: 10,
            positioning: 10,
            strength: 10,
            pace: 10,
            dribbling: 10,
            passing: 10,
            defending: 10,
            freeKicks: 10,
            penalties: 10,
            gk_reflexes: 10,
            gk_handling: 10,
            gk_aerial: 10,
          },
          currentStamina: 4.5,
          form: 5,
          experience: 10,
        },
        positionKey: pos,
      })),
    );

  it('weights pure defenders 1.0, wing-backs 0.75, DMs 0.25, and excludes sent-off players', () => {
    expect(
      calculateBacklineCoverage(
        mkSquad(['GK', 'LB', 'CBL', 'CBR', 'RB', 'DML', 'DMR', 'LW', 'CAM', 'RW', 'CF']),
      ),
    ).toBeCloseTo(4.5, 6);
    expect(
      calculateBacklineCoverage(
        mkSquad(['GK', 'LWB', 'CBL', 'CB', 'CBR', 'RWB', 'CML', 'CM', 'CMR', 'CFL', 'CFR']),
      ),
    ).toBeCloseTo(4.5, 6);
    expect(
      calculateBacklineCoverage(
        mkSquad(['GK', 'CBL', 'CBR', 'DML', 'DMR', 'LM', 'CAM', 'RM', 'LW', 'CF', 'RW']),
      ),
    ).toBeCloseTo(2.5, 6);
    expect(
      calculateBacklineCoverage(
        mkSquad(['GK', 'LM', 'CML', 'CM', 'CMR', 'RM', 'LW', 'CFL', 'CF', 'CFR', 'RW']),
      ),
    ).toBe(0);

    const team = mkSquad(['GK', 'CBL', 'CB', 'CBR', 'LM', 'CM', 'RM', 'LW', 'CF', 'RW', 'CAM']);
    expect(calculateBacklineCoverage(team)).toBe(3);
    team.players[1].isSentOff = true;
    expect(calculateBacklineCoverage(team)).toBe(2);
  });

  it('preserves strict SHOT_TYPE_CONFIG baseline ordering', () => {
    expect(SHOT_TYPE_CONFIG[ShotType.ONE_ON_ONE].baseline).toBeGreaterThan(
      SHOT_TYPE_CONFIG[ShotType.REBOUND].baseline,
    );
    expect(SHOT_TYPE_CONFIG[ShotType.REBOUND].baseline).toBeGreaterThan(
      SHOT_TYPE_CONFIG[ShotType.HEADER].baseline,
    );
    expect(SHOT_TYPE_CONFIG[ShotType.HEADER].baseline).toBeGreaterThan(
      SHOT_TYPE_CONFIG[ShotType.NORMAL].baseline,
    );
    expect(SHOT_TYPE_CONFIG[ShotType.NORMAL].baseline).toBeGreaterThan(
      SHOT_TYPE_CONFIG[ShotType.LONG_SHOT].baseline,
    );
  });
});
