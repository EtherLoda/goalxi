/**
 * 1000-match Monte Carlo benchmark: 4-2-3-1 vs 4-2-3-1 (OVR 12, Home vs Away).
 *
 * Usage (from workspace root):
 *   pnpm --dir engine exec ts-node -r tsconfig-paths/register ../scripts/sim-4231-benchmark.ts
 * Optional env overrides:
 *   MATCHES=1000 OVR=12
 */
import {
  BenchConfig,
  MatchAttitude,
  calculateEffectiveMorale,
  calculateHomeMoraleBonus,
  resolveMoraleModifiers,
} from '@goalxi/database';
import { MatchEngine } from '../engine/src/engine/match.engine';
import { Team } from '../engine/src/engine/classes/Team';
import {
  Lane,
  TacticalPlayer,
} from '../engine/src/engine/types/simulation.types';
import { Player } from '../engine/src/types/player.types';
import { InjurySystem } from '../engine/src/engine/systems/injury.system';
import { AttributeCalculator } from '../engine/src/engine/utils/attribute-calculator';

const MATCHES = Number(process.env.MATCHES ?? 1000);
const BASE_OVR = Number(process.env.OVR ?? 12);
const HOME_OVR = Number(process.env.HOME_OVR ?? BASE_OVR);
const AWAY_OVR = Number(process.env.AWAY_OVR ?? BASE_OVR);
const ATTENDANCE = 6000;
const FAN_EMOTION = 50;

const FORMATION_4231 = [
  'GK',
  'LB',
  'CBL',
  'CBR',
  'RB',
  'DML',
  'DMR',
  'AM',
  'LW',
  'CF',
  'RW',
] as const;

const LANES: readonly Lane[] = ['left', 'center', 'right'] as const;
const SHOT_TYPES = [
  'NORMAL',
  'REBOUND',
  'HEADER',
  'ONE_ON_ONE',
  'LONG_SHOT',
] as const;
const ATTACK_TYPES = [
  'SHORT_PASS',
  'DRIBBLE',
  'CROSS',
  'THROUGH_PASS',
  'LONG_SHOT',
] as const;
const SET_PIECE_TYPES = [
  'corner',
  'indirect_free_kick',
  'direct_free_kick',
  'penalty',
] as const;

type Side = 'home' | 'away';

function createPlayer(id: number, name: string, pos: string, ovr: number): Player {
  return {
    id,
    name,
    position: pos,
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
      freeKicks: ovr,
      penalties: ovr,
      gk_reflexes: ovr,
      gk_handling: ovr,
      gk_aerial: ovr,
    },
    currentStamina: 3.0,
    form: 5,
    experience: 10,
  };
}

function create4231WithBench(
  teamName: string,
  teamId: string,
  idOffset: number,
  ovr: number,
): {
  team: Team;
  benchMap: Map<number, TacticalPlayer>;
  benchConfig: BenchConfig;
} {
  const starters: TacticalPlayer[] = FORMATION_4231.map((slot, idx) => ({
    player: createPlayer(idOffset + idx + 1, `${teamName}_${slot}`, slot, ovr),
    positionKey: slot,
    lineupSlotKey: slot,
  }));

  const benchDefs: Array<[keyof BenchConfig, string]> = [
    ['goalkeeper', 'GK'],
    ['centerBack', 'CB'],
    ['fullback', 'LB'],
    ['centralMidfield', 'DM'],
    ['winger', 'LW'],
    ['forward', 'CF'],
  ];

  const benchMap = new Map<number, TacticalPlayer>();
  const benchConfig = {} as BenchConfig;

  benchDefs.forEach(([key, pos], idx) => {
    const pid = idOffset + 50 + idx;
    benchConfig[key] = pid;
    benchMap.set(pid, {
      player: createPlayer(pid, `${teamName}_SUB_${pos}`, pos, ovr),
      positionKey: pos,
    });
  });

  const team = new Team(teamName, starters, 0, teamId);
  return { team, benchMap, benchConfig };
}

interface LaneAgg {
  attempts: number;
  pushSuccess: number;
  pushProbSum: number;
  midfieldBattles: number;
  midfieldProbSum: number;
  shots: number;
  goals: number;
  saves: number;
  misses: number;
  blocks: number;
}

function emptyLaneAgg(): LaneAgg {
  return {
    attempts: 0,
    pushSuccess: 0,
    pushProbSum: 0,
    midfieldBattles: 0,
    midfieldProbSum: 0,
    shots: 0,
    goals: 0,
    saves: 0,
    misses: 0,
    blocks: 0,
  };
}

interface ShotAgg {
  attempts: number;
  goals: number;
  saves: number;
  misses: number;
  blocks: number;
}

interface AttackAgg {
  attempts: number;
  shots: number;
  goals: number;
}

interface SetPieceAgg {
  count: number;
  goals: number;
}

function pct(num: number, den: number): string {
  return den > 0 ? `${((num / den) * 100).toFixed(2)}%` : '0.00%';
}

function perMatch(val: number, matches: number): string {
  return (val / matches).toFixed(3);
}

function main() {
  const t0 = Date.now();
  const homeBonus = calculateHomeMoraleBonus({
    isNeutralVenue: false,
    fanEmotion: FAN_EMOTION,
    attendance: ATTENDANCE,
  });
  const homeEffMorale = calculateEffectiveMorale(5.5, homeBonus);
  const homeMoraleMods = resolveMoraleModifiers(
    homeEffMorale,
    MatchAttitude.NORMAL,
  );
  const awayMoraleMods = resolveMoraleModifiers(5.5, MatchAttitude.NORMAL);

  let homeWins = 0;
  let draws = 0;
  let awayWins = 0;
  let homeGoalsTotal = 0;
  let awayGoalsTotal = 0;
  let homeCleanSheets = 0;
  let awayCleanSheets = 0;
  let over25Matches = 0;
  let bttsMatches = 0;
  const scorelines = new Map<string, number>();

  let possessionHomeSum = 0;
  let possessionAwaySum = 0;

  const laneStats: Record<Side, Record<Lane, LaneAgg>> = {
    home: { left: emptyLaneAgg(), center: emptyLaneAgg(), right: emptyLaneAgg() },
    away: { left: emptyLaneAgg(), center: emptyLaneAgg(), right: emptyLaneAgg() },
  };

  const shotTypeAgg: Record<string, Record<Side | 'total', ShotAgg>> = {};
  for (const st of SHOT_TYPES) {
    shotTypeAgg[st] = {
      home: { attempts: 0, goals: 0, saves: 0, misses: 0, blocks: 0 },
      away: { attempts: 0, goals: 0, saves: 0, misses: 0, blocks: 0 },
      total: { attempts: 0, goals: 0, saves: 0, misses: 0, blocks: 0 },
    };
  }

  const attackTypeAgg: Record<string, AttackAgg> = {};
  for (const at of ATTACK_TYPES) {
    attackTypeAgg[at] = { attempts: 0, shots: 0, goals: 0 };
  }

  const setPieceAgg: Record<string, Record<Side | 'total', SetPieceAgg>> = {};
  for (const sp of SET_PIECE_TYPES) {
    setPieceAgg[sp] = {
      home: { count: 0, goals: 0 },
      away: { count: 0, goals: 0 },
      total: { count: 0, goals: 0 },
    };
  }

  const setPieceStatsCheck = { corner: 0, indirect: 0, direct: 0, penalty: 0 };
  let openPlayGoalsCheck = 0;
  let setPieceGoalsCheck = 0;

  const fouls: Record<Side, number> = { home: 0, away: 0 };
  const tackles: Record<Side, number> = { home: 0, away: 0 };
  const interceptions: Record<Side, number> = { home: 0, away: 0 };
  const interceptTurnovers: Record<Side, number> = { home: 0, away: 0 };
  const injuries: Record<Side, { total: number; mild: number; severe: number }> = {
    home: { total: 0, mild: 0, severe: 0 },
    away: { total: 0, mild: 0, severe: 0 },
  };
  const cards: Record<Side, { yellow: number; red: number; secondYellow: number }> = {
    home: { yellow: 0, red: 0, secondYellow: 0 },
    away: { yellow: 0, red: 0, secondYellow: 0 },
  };
  const subsByInjury: Record<Side, number> = { home: 0, away: 0 };
  const severeDays: number[] = [];
  const severeValues: number[] = [];
  const severeByType: Record<string, number> = {};

  AttributeCalculator.clearCache();
  for (let m = 0; m < MATCHES; m++) {
    const home = create4231WithBench('Home', 'home-team', 1000, HOME_OVR);
    const away = create4231WithBench('Away', 'away-team', 2000, AWAY_OVR);
    home.team.morale = { ...homeMoraleMods };
    away.team.morale = { ...awayMoraleMods };

    const substitutePlayers = new Map<number, TacticalPlayer>([
      ...home.benchMap,
      ...away.benchMap,
    ]);

    const engine = new MatchEngine(
      home.team,
      away.team,
      [],
      [],
      substitutePlayers,
      home.benchConfig,
      away.benchConfig,
      'cloudy',
      undefined,
      undefined,
      undefined,
      ATTENDANCE,
    );

    const events = engine.simulateMatch();
    const stats = engine.getMatchStats();
    const lc = (engine as any).laneCounters as Record<
      Side,
      Record<
        Lane,
        {
          attempts: number;
          pushSuccess: number;
          pushProbabilitySum: number;
          midfieldProbabilitySum: number;
          midfieldBattles: number;
        }
      >
    >;

    const hg = stats.summary.homeScore;
    const ag = stats.summary.awayScore;
    homeGoalsTotal += hg;
    awayGoalsTotal += ag;
    if (hg > ag) homeWins++;
    else if (hg < ag) awayWins++;
    else draws++;
    if (ag === 0) homeCleanSheets++;
    if (hg === 0) awayCleanSheets++;
    if (hg + ag >= 3) over25Matches++;
    if (hg > 0 && ag > 0) bttsMatches++;

    const scoreKey = `${hg}-${ag}`;
    scorelines.set(scoreKey, (scorelines.get(scoreKey) ?? 0) + 1);

    possessionHomeSum += stats.possessionStats.home;
    possessionAwaySum += stats.possessionStats.away;
    fouls.home += stats.foulStats.home;
    fouls.away += stats.foulStats.away;
    tackles.home += stats.teamCounters.home.tackles;
    tackles.away += stats.teamCounters.away.tackles;
    interceptions.home += stats.teamCounters.home.interceptions;
    interceptions.away += stats.teamCounters.away.interceptions;

    for (const side of ['home', 'away'] as const) {
      for (const lane of LANES) {
        const src = lc[side][lane];
        const dst = laneStats[side][lane];
        dst.attempts += src.attempts;
        dst.pushSuccess += src.pushSuccess;
        dst.pushProbSum += src.pushProbabilitySum;
        dst.midfieldBattles += src.midfieldBattles;
        dst.midfieldProbSum += src.midfieldProbabilitySum;
      }
    }

    for (const row of stats.shotTypeStats) {
      const target = shotTypeAgg[row.type]?.total;
      if (target) {
        target.attempts += row.attempts;
        target.goals += row.goals;
        target.saves += row.saves;
        target.misses += row.misses;
        target.blocks += row.blocks;
      }
    }

    for (const row of stats.attackTypeStats) {
      const target = attackTypeAgg[row.type];
      if (target) {
        target.attempts += row.attempts;
        target.shots += row.shots;
        target.goals += row.goals;
      }
    }

    const spStats = engine.getSetPieceStats();
    for (const [, v] of spStats) {
      setPieceStatsCheck.corner += v.corners;
      setPieceStatsCheck.direct += v.freeKicks;
      setPieceStatsCheck.indirect += v.indirectFreeKicks;
      setPieceStatsCheck.penalty += v.penalties;
    }

    const yellowPlayers = new Set<number>();

    for (const ev of events) {
      const side: Side | null =
        ev.teamName === 'Home' ? 'home' : ev.teamName === 'Away' ? 'away' : null;
      if (!side) continue;

      if (ev.data?.sequence?.shot && ev.data?.lane) {
        const lane = ev.data.lane as Lane;
        const shot = ev.data.sequence.shot;
        const dst = laneStats[side][lane];
        dst.shots++;
        if (shot.result === 'goal') {
          dst.goals++;
          openPlayGoalsCheck++;
        } else if (shot.result === 'save') dst.saves++;
        else if (shot.result === 'miss') dst.misses++;
        else if (shot.result === 'blocked') dst.blocks++;

        const stAgg = shotTypeAgg[shot.shotType]?.[side];
        if (stAgg) {
          stAgg.attempts++;
          if (shot.result === 'goal') stAgg.goals++;
          else if (shot.result === 'save') stAgg.saves++;
          else if (shot.result === 'miss') stAgg.misses++;
          else if (shot.result === 'blocked') stAgg.blocks++;
        }
      }

      if (ev.data?.setPieceType) {
        const spType = ev.data.setPieceType as string;
        const bucket = setPieceAgg[spType];
        if (bucket) {
          bucket[side].count++;
          bucket.total.count++;
          if (ev.type === 'goal') {
            bucket[side].goals++;
            bucket.total.goals++;
            setPieceGoalsCheck++;
          }
        }
      }

      if (ev.type === 'turnover' && ev.data?.via === 'intercept') {
        interceptTurnovers[side]++;
      }

      if (ev.type === 'injury') {
        injuries[side].total++;
        const sev = ev.data?.injuryData?.severity;
        if (sev === 'mild') {
          injuries[side].mild++;
        } else if (sev === 'severe') {
          injuries[side].severe++;
          const days =
            ev.data?.estimatedRecoveryDays ??
            ev.data?.injuryData?.estimatedRecoveryDays;
          const val =
            ev.data?.injuryValue ?? ev.data?.injuryData?.injuryValue;
          const iType = ev.data?.injuryData?.injuryType ?? 'other';
          if (typeof days === 'number') severeDays.push(days);
          if (typeof val === 'number') severeValues.push(val);
          severeByType[iType] = (severeByType[iType] ?? 0) + 1;
        }
      }

      if (ev.type === 'substitution' && ev.data?.reason === 'injury') {
        subsByInjury[side]++;
      }

      if (ev.type === 'yellow_card') {
        cards[side].yellow++;
        if (ev.playerId) yellowPlayers.add(ev.playerId);
      }
      if (ev.type === 'red_card') {
        cards[side].red++;
        if (ev.playerId && yellowPlayers.has(ev.playerId)) {
          cards[side].secondYellow++;
        }
      }
    }
  }

  // Sanity checks
  const totalGoals = homeGoalsTotal + awayGoalsTotal;
  if (openPlayGoalsCheck + setPieceGoalsCheck !== totalGoals) {
    throw new Error(
      `Goal mismatch: openPlay(${openPlayGoalsCheck}) + setPiece(${setPieceGoalsCheck}) !== total(${totalGoals})`,
    );
  }
  if (
    setPieceAgg.corner.total.count !== setPieceStatsCheck.corner ||
    setPieceAgg.indirect_free_kick.total.count !== setPieceStatsCheck.indirect ||
    setPieceAgg.direct_free_kick.total.count !== setPieceStatsCheck.direct ||
    setPieceAgg.penalty.total.count !== setPieceStatsCheck.penalty
  ) {
    throw new Error('Set-piece event counts disagree with engine.getSetPieceStats()');
  }

  const elapsedSec = ((Date.now() - t0) / 1000).toFixed(2);
  const totalPoss = possessionHomeSum + possessionAwaySum;
  const homeAttTotal = LANES.reduce((s, l) => s + laneStats.home[l].attempts, 0);
  const awayAttTotal = LANES.reduce((s, l) => s + laneStats.away[l].attempts, 0);
  const allAttTotal = homeAttTotal + awayAttTotal;

  console.log(`\n==================== 4-2-3-1 vs 4-2-3-1 (Home OVR=${HOME_OVR} vs Away OVR=${AWAY_OVR}, N=${MATCHES}, ${elapsedSec}s) ====================`);
  console.log(
    `Home Morale Bonus: +${homeBonus.toFixed(3)} -> Effective Morale=${homeEffMorale.toFixed(3)} ` +
      `(laneMult=${homeMoraleMods.laneMult.toFixed(4)}, convMult=${homeMoraleMods.conversionMult.toFixed(4)}) | Away=Neutral(1.0)`,
  );

  console.log('\n[1] Match Outcomes & Scoring');
  console.log(
    `Home Win: ${homeWins} (${pct(homeWins, MATCHES)}) | Draw: ${draws} (${pct(draws, MATCHES)}) | Away Win: ${awayWins} (${pct(awayWins, MATCHES)})`,
  );
  console.log(
    `Avg Goals -> Home: ${perMatch(homeGoalsTotal, MATCHES)} | Away: ${perMatch(awayGoalsTotal, MATCHES)} | Total: ${perMatch(totalGoals, MATCHES)} | Home-Away Diff: ${((homeGoalsTotal - awayGoalsTotal) / MATCHES).toFixed(3)}`,
  );
  console.log(
    `Open-Play Goals: ${openPlayGoalsCheck} (${perMatch(openPlayGoalsCheck, MATCHES)}/match, ${pct(openPlayGoalsCheck, totalGoals)}) | ` +
      `Set-Piece Goals: ${setPieceGoalsCheck} (${perMatch(setPieceGoalsCheck, MATCHES)}/match, ${pct(setPieceGoalsCheck, totalGoals)})`,
  );
  console.log(
    `Home Clean Sheet: ${pct(homeCleanSheets, MATCHES)} | Away Clean Sheet: ${pct(awayCleanSheets, MATCHES)} | Over 2.5 Goals: ${pct(over25Matches, MATCHES)} | BTTS: ${pct(bttsMatches, MATCHES)}`,
  );
  const topScores = [...scorelines.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([s, c]) => `${s}: ${c} (${pct(c, MATCHES)})`)
    .join(', ');
  console.log(`Top 8 Scorelines: ${topScores}`);

  console.log('\n[2] Possession & Midfield Duels');
  const homeMidWins = LANES.reduce((s, l) => s + laneStats.home[l].midfieldBattles, 0);
  const awayMidWins = LANES.reduce((s, l) => s + laneStats.away[l].midfieldBattles, 0);
  const homeMidProbAvg =
    LANES.reduce((s, l) => s + laneStats.home[l].midfieldProbSum, 0) /
    Math.max(1, homeMidWins);
  const awayMidProbAvg =
    LANES.reduce((s, l) => s + laneStats.away[l].midfieldProbSum, 0) /
    Math.max(1, awayMidWins);
  console.log(
    `Possession Share -> Home: ${pct(possessionHomeSum, totalPoss)} (${perMatch(possessionHomeSum, MATCHES)}) | ` +
      `Away: ${pct(possessionAwaySum, totalPoss)} (${perMatch(possessionAwaySum, MATCHES)}) | ` +
      `Ratio (H/A): ${(possessionHomeSum / possessionAwaySum).toFixed(4)}`,
  );
  console.log(
    `Midfield Battles Won -> Home: ${perMatch(homeMidWins, MATCHES)} (model P=${(homeMidProbAvg * 100).toFixed(2)}%) | ` +
      `Away: ${perMatch(awayMidWins, MATCHES)} (model P=${(awayMidProbAvg * 100).toFixed(2)}%)`,
  );

  console.log('\n[3] Open-Play Opportunities & 3-Lane Breakdown');
  console.log(
    `Avg Open-Play Attempts -> Home: ${perMatch(homeAttTotal, MATCHES)} | Away: ${perMatch(awayAttTotal, MATCHES)} | Total: ${perMatch(allAttTotal, MATCHES)}`,
  );
  console.log(
    'Lane   | Side  | Attempts/M | Lane Share | PushSucc% (Model%) | Shots/M | Goals/M | Goal/Opp% | Goal/Shot%',
  );
  for (const lane of LANES) {
    for (const side of ['home', 'away'] as const) {
      const st = laneStats[side][lane];
      const sideTotal = side === 'home' ? homeAttTotal : awayAttTotal;
      console.log(
        `${lane.padEnd(6)} | ${side.padEnd(5)} | ${perMatch(st.attempts, MATCHES).padStart(10)} | ` +
          `${pct(st.attempts, sideTotal).padStart(10)} | ` +
          `${pct(st.pushSuccess, st.attempts).padStart(8)} (${((st.pushProbSum / st.attempts) * 100).toFixed(2)}%) | ` +
          `${perMatch(st.shots, MATCHES).padStart(7)} | ${perMatch(st.goals, MATCHES).padStart(7)} | ` +
          `${pct(st.goals, st.attempts).padStart(9)} | ${pct(st.goals, st.shots).padStart(10)}`,
      );
    }
    const h = laneStats.home[lane];
    const a = laneStats.away[lane];
    const att = h.attempts + a.attempts;
    const succ = h.pushSuccess + a.pushSuccess;
    const pSum = h.pushProbSum + a.pushProbSum;
    const sh = h.shots + a.shots;
    const gl = h.goals + a.goals;
    console.log(
      `${lane.padEnd(6)} | TOTAL | ${perMatch(att, MATCHES).padStart(10)} | ` +
        `${pct(att, allAttTotal).padStart(10)} | ` +
        `${pct(succ, att).padStart(8)} (${((pSum / att) * 100).toFixed(2)}%) | ` +
        `${perMatch(sh, MATCHES).padStart(7)} | ${perMatch(gl, MATCHES).padStart(7)} | ` +
        `${pct(gl, att).padStart(9)} | ${pct(gl, sh).padStart(10)}`,
    );
  }

  console.log('\n[4] Shot Types (Open-Play)');
  const totalShotsAll = SHOT_TYPES.reduce((s, t) => s + shotTypeAgg[t].total.attempts, 0);
  console.log(
    `Total Open-Play Shots/M: ${perMatch(totalShotsAll, MATCHES)} (Home: ${perMatch(SHOT_TYPES.reduce((s, t) => s + shotTypeAgg[t].home.attempts, 0), MATCHES)}, Away: ${perMatch(SHOT_TYPES.reduce((s, t) => s + shotTypeAgg[t].away.attempts, 0), MATCHES)})`,
  );
  console.log(
    'ShotType    | Total/M | Share% | Home/M | Away/M | Goals/M | Goal%  | Save%  | Miss%  | Block%',
  );
  for (const st of SHOT_TYPES) {
    const t = shotTypeAgg[st].total;
    const h = shotTypeAgg[st].home;
    const a = shotTypeAgg[st].away;
    console.log(
      `${st.padEnd(11)} | ${perMatch(t.attempts, MATCHES).padStart(7)} | ${pct(t.attempts, totalShotsAll).padStart(6)} | ` +
        `${perMatch(h.attempts, MATCHES).padStart(6)} | ${perMatch(a.attempts, MATCHES).padStart(6)} | ` +
        `${perMatch(t.goals, MATCHES).padStart(7)} | ${pct(t.goals, t.attempts).padStart(6)} | ` +
        `${pct(t.saves, t.attempts).padStart(6)} | ${pct(t.misses, t.attempts).padStart(6)} | ${pct(t.blocks, t.attempts).padStart(6)}`,
    );
  }

  console.log('\n[5] Attack Types (Supplementary)');
  const totalAttTypes = ATTACK_TYPES.reduce((s, t) => s + attackTypeAgg[t].attempts, 0);
  console.log('AttackType   | Total/M | Share% | Shots/M | Shot/Att% | Goals/M | Goal/Shot%');
  for (const at of ATTACK_TYPES) {
    const r = attackTypeAgg[at];
    console.log(
      `${at.padEnd(12)} | ${perMatch(r.attempts, MATCHES).padStart(7)} | ${pct(r.attempts, totalAttTypes).padStart(6)} | ` +
        `${perMatch(r.shots, MATCHES).padStart(7)} | ${pct(r.shots, r.attempts).padStart(9)} | ` +
        `${perMatch(r.goals, MATCHES).padStart(7)} | ${pct(r.goals, r.shots).padStart(10)}`,
    );
  }

  console.log('\n[6] Set Pieces & Penalties');
  console.log(
    'SetPiece           | Home/M | Away/M | Total/M | Goals/M | HomeGoal% | AwayGoal% | TotalGoal%',
  );
  for (const sp of SET_PIECE_TYPES) {
    const h = setPieceAgg[sp].home;
    const a = setPieceAgg[sp].away;
    const t = setPieceAgg[sp].total;
    console.log(
      `${sp.padEnd(18)} | ${perMatch(h.count, MATCHES).padStart(6)} | ${perMatch(a.count, MATCHES).padStart(6)} | ` +
        `${perMatch(t.count, MATCHES).padStart(7)} | ${perMatch(t.goals, MATCHES).padStart(7)} | ` +
        `${pct(h.goals, h.count).padStart(9)} | ${pct(a.goals, a.count).padStart(9)} | ${pct(t.goals, t.count).padStart(10)}`,
    );
  }

  console.log('\n[7] Discipline, Defense & Injuries (Per Match)');
  console.log(
    `Fouls         -> Home: ${perMatch(fouls.home, MATCHES)} | Away: ${perMatch(fouls.away, MATCHES)} | Total: ${perMatch(fouls.home + fouls.away, MATCHES)}`,
  );
  console.log(
    `Yellow Cards  -> Home: ${perMatch(cards.home.yellow, MATCHES)} | Away: ${perMatch(cards.away.yellow, MATCHES)} | Total: ${perMatch(cards.home.yellow + cards.away.yellow, MATCHES)}`,
  );
  console.log(
    `Red Cards     -> Home: ${perMatch(cards.home.red, MATCHES)} (2ndY=${cards.home.secondYellow}) | Away: ${perMatch(cards.away.red, MATCHES)} (2ndY=${cards.away.secondYellow}) | Total: ${perMatch(cards.home.red + cards.away.red, MATCHES)}`,
  );
  console.log(
    `Interceptions -> Home: ${perMatch(interceptions.home, MATCHES)} | Away: ${perMatch(interceptions.away, MATCHES)} | Total: ${perMatch(interceptions.home + interceptions.away, MATCHES)}`,
  );
  console.log(
    `Tackles       -> Home: ${perMatch(tackles.home, MATCHES)} | Away: ${perMatch(tackles.away, MATCHES)} | Total: ${perMatch(tackles.home + tackles.away, MATCHES)}`,
  );
  console.log(
    `Injuries      -> Home: ${perMatch(injuries.home.total, MATCHES)} (mild=${perMatch(injuries.home.mild, MATCHES)}, severe=${perMatch(injuries.home.severe, MATCHES)}) | ` +
      `Away: ${perMatch(injuries.away.total, MATCHES)} (mild=${perMatch(injuries.away.mild, MATCHES)}, severe=${perMatch(injuries.away.severe, MATCHES)}) | ` +
      `Total: ${perMatch(injuries.home.total + injuries.away.total, MATCHES)}`,
  );
  console.log(
    `Injury Subs   -> Home: ${perMatch(subsByInjury.home, MATCHES)} | Away: ${perMatch(subsByInjury.away, MATCHES)} | Total: ${perMatch(subsByInjury.home + subsByInjury.away, MATCHES)}`,
  );

  console.log('\n[8] Severe Injury Recovery Duration Breakdown');
  const sevTotal = severeDays.length;
  const sumDays = severeDays.reduce((a, b) => a + b, 0);
  const sumVals = severeValues.reduce((a, b) => a + b, 0);
  const minDays = sevTotal > 0 ? Math.min(...severeDays) : 0;
  const maxDays = sevTotal > 0 ? Math.max(...severeDays) : 0;
  const minVal = sevTotal > 0 ? Math.min(...severeValues) : 0;
  const maxVal = sevTotal > 0 ? Math.max(...severeValues) : 0;

  const summarizeBuckets = (daysArr: number[]) => {
    const n = daysArr.length;
    const w1 = daysArr.filter((d) => d <= 7).length;
    const w2 = daysArr.filter((d) => d >= 8 && d <= 14).length;
    const w3 = daysArr.filter((d) => d >= 15 && d <= 21).length;
    const w4 = daysArr.filter((d) => d > 21).length;
    return (
      `<=7d (1周内): ${w1} (${pct(w1, n)}) | ` +
      `8-14d (1-2周): ${w2} (${pct(w2, n)}) | ` +
      `15-21d (2-3周): ${w3} (${pct(w3, n)}) | ` +
      `>21d (3周+): ${w4} (${pct(w4, n)})`
    );
  };

  console.log(
    `Total Severe: ${sevTotal} (${pct(sevTotal, injuries.home.total + injuries.away.total)} of all injuries) | ` +
      `Avg Days (Age 25, Doc 0): ${sevTotal > 0 ? (sumDays / sevTotal).toFixed(2) : '0'}d (range ${minDays}-${maxDays}d) | ` +
      `Avg Value: ${sevTotal > 0 ? (sumVals / sevTotal).toFixed(1) : '0'} (range ${minVal}-${maxVal})`,
  );
  console.log(`Buckets (Age 25, Doc 0): ${summarizeBuckets(severeDays)}`);

  const dayCounts = new Map<number, number>();
  for (const d of severeDays) dayCounts.set(d, (dayCounts.get(d) ?? 0) + 1);
  const dayLine = [...dayCounts.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([d, c]) => `${d}d: ${c} (${pct(c, sevTotal)})`)
    .join(' | ');
  console.log(`Per-Day Dist (Age 25, Doc 0): ${dayLine}`);

  const typeLine = Object.entries(severeByType)
    .sort((a, b) => b[1] - a[1])
    .map(([t, c]) => `${t}: ${c} (${pct(c, sevTotal)})`)
    .join(' | ');
  console.log(`Severe Types: ${typeLine}`);

  console.log('Age Sensitivity (same simulated severe injuryValues, Doc 0):');
  for (const age of [20, 25, 30, 34]) {
    const agedDays = severeValues.map((v) =>
      InjurySystem.estimateRecoveryDays(v, age, 0),
    );
    const avgD =
      agedDays.length > 0
        ? (agedDays.reduce((a, b) => a + b, 0) / agedDays.length).toFixed(2)
        : '0';
    console.log(`  Age ${age} (avg ${avgD}d): ${summarizeBuckets(agedDays)}`);
  }
}

main();
