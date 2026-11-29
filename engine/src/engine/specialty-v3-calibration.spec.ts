import { ACTIVE_SPECIALTIES, EVENT_TWO_AXIS } from '@goalxi/database';
import { Player } from '../types/player.types';
import { Team } from './classes/Team';
import { MatchEngine } from './match.engine';
import { TacticalPlayer } from './types/simulation.types';

function makePlayer(
  id: number,
  slot: string,
  skill: number,
  coreSpecialty: string | null = null,
  coreSpecialtyTier: 'GOLD' | 'SILVER' | 'BRONZE' = 'SILVER',
): Player {
  return {
    id,
    name: `Player_${id}`,
    position: slot,
    exactAge: [25, 0],
    attributes: {
      pace: skill,
      strength: skill,
      positioning: skill,
      composure: skill,
      freeKicks: skill,
      penalties: skill,
      finishing: skill,
      passing: skill,
      dribbling: skill,
      defending: skill,
      gk_reflexes: skill,
      gk_handling: skill,
      gk_aerial: skill,
      coreSpecialty,
      coreSpecialtyTier,
    },
    currentStamina: 4,
    form: 5,
    experience: 10,
  };
}

function makeTeam(
  name: string,
  idOffset: number,
  specAssignments: Array<{ slotIdx: number; code: string; tier: 'GOLD' | 'SILVER' | 'BRONZE' }> = [],
  skill: number = 12,
): Team {
  const slots = ['GK', 'LB', 'CBL', 'CBR', 'RB', 'CML', 'CM', 'CMR', 'CFL', 'CF', 'CFR'];
  const map = new Map(specAssignments.map((s) => [s.slotIdx, s]));
  const players: TacticalPlayer[] = slots.map((slot, idx) => {
    const assign = map.get(idx);
    return {
      player: makePlayer(
        idOffset + idx,
        slot,
        skill,
        assign?.code ?? null,
        assign?.tier ?? 'SILVER',
      ),
      positionKey: slot,
      lineupSlotKey: slot,
    };
  });
  return new Team(name, players, 0, `${name}-id`);
}

interface BatchSummary {
  avgGoals: number;
  avgSpecialtyEvents: number;
  avgPositiveEvents: number;
  avgNegativeEvents: number;
  avgTrackA: number;
  avgTrackB: number;
  avgTrackC: number;
  homeWinRate: number;
  awayWinRate: number;
  seenCodes: Set<string>;
}

function runBatch(
  matches: number,
  buildHome: (i: number) => Team,
  buildAway: (i: number) => Team,
): BatchSummary {
  let totalGoals = 0;
  let totalSpecEvents = 0;
  let totalPosEvents = 0;
  let totalNegEvents = 0;
  let totalTrackA = 0;
  let totalTrackB = 0;
  let totalTrackC = 0;
  let homeWins = 0;
  let awayWins = 0;
  const seenCodes = new Set<string>();

  for (let i = 0; i < matches; i++) {
    const home = buildHome(i);
    const away = buildAway(i);
    const engine = new MatchEngine(home, away);
    const events = engine.simulateMatch();

    totalGoals += engine.homeScore + engine.awayScore;
    if (engine.homeScore > engine.awayScore) homeWins++;
    else if (engine.awayScore > engine.homeScore) awayWins++;

    for (const ev of events) {
      if (
        ev.type !== 'snapshot' &&
        ev.type !== 'tactical_change' &&
        ev.type !== 'kickoff' &&
        ev.type !== 'half_time' &&
        ev.type !== 'second_half' &&
        ev.type !== 'full_time' &&
        ev.type !== 'substitution' &&
        ev.type !== 'injury'
      ) {
        if (!EVENT_TWO_AXIS[ev.type]) {
          throw new Error(`Invalid event type emitted: ${ev.type}`);
        }
      }
      if (ev.specialtyContributions && ev.specialtyContributions.length > 0) {
        totalSpecEvents++;
        const isNeg = ev.specialtyContributions.some((c) => c.isNegative);
        if (isNeg) {
          totalNegEvents++;
          totalTrackC++;
        } else {
          totalPosEvents++;
          const isOverride = ev.specialtyContributions.some(
            (c) => c.kind === 'override' && !c.isNegative,
          );
          const isSignature = ev.specialtyContributions.some(
            (c) => c.kind === 'signature' && !c.isNegative,
          );
          if (isSignature) totalTrackA++;
          else if (isOverride) totalTrackB++;
        }
        for (const c of ev.specialtyContributions) {
          seenCodes.add(c.specialtyCode);
        }
      }
    }
  }

  return {
    avgGoals: totalGoals / matches,
    avgSpecialtyEvents: totalSpecEvents / matches,
    avgPositiveEvents: totalPosEvents / matches,
    avgNegativeEvents: totalNegEvents / matches,
    avgTrackA: totalTrackA / matches,
    avgTrackB: totalTrackB / matches,
    avgTrackC: totalTrackC / matches,
    homeWinRate: homeWins / matches,
    awayWinRate: awayWins / matches,
    seenCodes,
  };
}

describe('Specialty v3 · Monte Carlo Calibration (2,000 matches)', () => {
  it('matches target event density curve (<1 scarce, ~2 typical, 3-4 full), conserves goals, and maintains positive net EV', () => {
    const BATCH = 400;

    // 1. Zero-spec baseline (400 matches)
    const zero = runBatch(
      BATCH,
      (i) => makeTeam('Home0', 10000 + i * 30),
      (i) => makeTeam('Away0', 20000 + i * 30),
    );

    // 2. Scarce specialists: 2 total on pitch (400 matches) -> < 1 / match
    const scarce = runBatch(
      BATCH,
      (i) =>
        makeTeam('HomeScarce', 30000 + i * 30, [
          { slotIdx: 9, code: ACTIVE_SPECIALTIES[i % 9], tier: 'SILVER' },
        ]),
      (i) =>
        makeTeam('AwayScarce', 40000 + i * 30, [
          { slotIdx: 2, code: 'WALL', tier: 'BRONZE' },
        ]),
    );

    // 3. Typical specialists: 4 per side = 8 total (400 matches) -> ~2 / match
    const typical = runBatch(
      BATCH,
      (i) =>
        makeTeam('HomeTyp', 50000 + i * 30, [
          { slotIdx: 0, code: 'WALL', tier: 'SILVER' },
          { slotIdx: 2, code: 'AERIAL_THREAT', tier: 'BRONZE' },
          { slotIdx: 6, code: 'PLAYMAKER', tier: 'SILVER' },
          { slotIdx: 9, code: 'SPEEDSTER', tier: 'GOLD' },
        ]),
      (i) =>
        makeTeam('AwayTyp', 60000 + i * 30, [
          { slotIdx: 0, code: 'COMPOSED', tier: 'BRONZE' },
          { slotIdx: 3, code: 'TACKLER', tier: 'SILVER' },
          { slotIdx: 7, code: 'DRIBBLER', tier: 'SILVER' },
          { slotIdx: 10, code: 'POACHER', tier: 'SILVER' },
        ]),
    );

    // 4. Full specialists: all 22 on pitch (400 matches) -> 3-4 / match & no goal inflation
    const gkSpecs = ['WALL', 'SPEEDSTER', 'AERIAL_THREAT', 'COMPOSED', 'PLAYMAKER', 'PHYSICAL_BEAST'];
    const defSpecs = ['WALL', 'AERIAL_THREAT', 'TACKLER', 'SPEEDSTER', 'PHYSICAL_BEAST', 'COMPOSED'];
    const midSpecs = ['PLAYMAKER', 'DRIBBLER', 'TACKLER', 'COMPOSED', 'PHYSICAL_BEAST', 'SPEEDSTER'];
    const attSpecs = ['POACHER', 'SPEEDSTER', 'DRIBBLER', 'AERIAL_THREAT', 'COMPOSED', 'PLAYMAKER', 'PHYSICAL_BEAST'];
    const buildFull = (prefix: string, base: number, seed: number) => {
      const list: Array<{ slotIdx: number; code: string; tier: 'GOLD' | 'SILVER' | 'BRONZE' }> = [
        { slotIdx: 0, code: gkSpecs[seed % gkSpecs.length], tier: 'SILVER' },
      ];
      for (let idx = 1; idx <= 10; idx++) {
        const pool = idx <= 4 ? defSpecs : idx <= 7 ? midSpecs : attSpecs;
        list.push({
          slotIdx: idx,
          code: pool[(seed + idx) % pool.length],
          tier: idx % 5 === 0 ? ('GOLD' as const) : idx % 2 === 0 ? ('SILVER' as const) : ('BRONZE' as const),
        });
      }
      return makeTeam(prefix, base, list);
    };
    const full = runBatch(
      BATCH,
      (i) => buildFull('HomeFull', 70000 + i * 30, i),
      (i) => buildFull('AwayFull', 80000 + i * 30, i + 3),
    );

    // 5. Net-positive invariant: 11-Spec team vs 0-Spec team (400 matches)
    const asymmetric = runBatch(
      BATCH,
      (i) => buildFull('HomeSpecs', 90000 + i * 30, i),
      (i) => makeTeam('AwayPlain', 100000 + i * 30),
    );

    const fmt = (label: string, m: BatchSummary, extra = '') =>
      `${label} avgGoals=${m.avgGoals.toFixed(3)}, avgSpec=${m.avgSpecialtyEvents.toFixed(3)} (+${m.avgPositiveEvents.toFixed(3)} / -${m.avgNegativeEvents.toFixed(3)}, A=${m.avgTrackA.toFixed(3)}, B=${m.avgTrackB.toFixed(3)}, C=${m.avgTrackC.toFixed(3)})${extra}`;

    // eslint-disable-next-line no-console
    console.log(
      [
        '\n=== Specialty v3 Monte Carlo Calibration (5x400 = 2,000 matches) ===',
        fmt('Zero-Spec   (0): ', zero),
        fmt('Scarce      (2): ', scarce),
        fmt('Typical     (8): ', typical),
        fmt('Full       (22): ', full, `, pos/neg=${(full.avgPositiveEvents / Math.max(0.01, full.avgNegativeEvents)).toFixed(2)}, codes=${full.seenCodes.size}/${ACTIVE_SPECIALTIES.length}`),
        fmt('Asym  (11 vs 0): ', asymmetric, `, homeWin=${(asymmetric.homeWinRate * 100).toFixed(1)}% vs awayWin=${(asymmetric.awayWinRate * 100).toFixed(1)}%`),
        `Delta(Full-Typical): +${(full.avgPositiveEvents - typical.avgPositiveEvents).toFixed(3)} pos / +${(full.avgSpecialtyEvents - typical.avgSpecialtyEvents).toFixed(3)} total`,
      ].join('\n'),
    );

    expect(zero.avgSpecialtyEvents).toBe(0);
    expect(zero.avgGoals).toBeGreaterThanOrEqual(2.3);
    expect(zero.avgGoals).toBeLessThanOrEqual(3.4);

    expect(scarce.avgSpecialtyEvents).toBeGreaterThan(0.25);
    expect(scarce.avgSpecialtyEvents).toBeLessThan(1.0);

    expect(typical.avgSpecialtyEvents).toBeGreaterThanOrEqual(1.5);
    expect(typical.avgSpecialtyEvents).toBeLessThanOrEqual(2.4);

    expect(full.avgSpecialtyEvents).toBeGreaterThanOrEqual(3.2);
    expect(full.avgSpecialtyEvents).toBeLessThanOrEqual(4.4);
    expect(full.avgPositiveEvents - typical.avgPositiveEvents).toBeGreaterThanOrEqual(1.2);
    expect(full.avgGoals).toBeGreaterThanOrEqual(2.3);
    expect(full.avgGoals).toBeLessThanOrEqual(3.4);
    expect(full.avgPositiveEvents / Math.max(0.01, full.avgNegativeEvents)).toBeGreaterThanOrEqual(3.5);
    for (const code of ACTIVE_SPECIALTIES) {
      expect(full.seenCodes.has(code)).toBe(true);
    }

    expect(asymmetric.avgSpecialtyEvents).toBeGreaterThan(1.2);
    expect(asymmetric.avgSpecialtyEvents).toBeLessThan(3.2);
    expect(asymmetric.homeWinRate).toBeGreaterThan(asymmetric.awayWinRate);
  }, 60_000);
});
