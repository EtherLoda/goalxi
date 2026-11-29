import {
  ACTIVE_SPECIALTIES,
  ActiveCoreSpecialty,
  SpecialtyTier,
} from '@goalxi/database';
import { MatchEngine } from '../src/engine/match.engine';
import { Team } from '../src/engine/classes/Team';
import { TacticalPlayer } from '../src/engine/types/simulation.types';
import { Player } from '../src/types/player.types';

const SLOTS = [
  'GK',
  'LB',
  'CBL',
  'CBR',
  'RB',
  'CML',
  'CM',
  'CMR',
  'CFL',
  'CF',
  'CFR',
] as const;

const FIVE_SLOT_PRESETS: Record<
  ActiveCoreSpecialty,
  { slots: number[]; label: string }
> = {
  AERIAL_THREAT: { slots: [0, 2, 3, 8, 9], label: 'GK/CBL/CBR/CFL/CF' },
  SPEEDSTER: { slots: [1, 4, 8, 9, 10], label: 'LB/RB/CFL/CF/CFR' },
  PLAYMAKER: { slots: [5, 6, 7, 8, 10], label: 'CML/CM/CMR/CFL/CFR' },
  WALL: { slots: [0, 1, 2, 3, 4], label: 'GK/LB/CBL/CBR/RB' },
  COMPOSED: { slots: [0, 2, 6, 9, 10], label: 'GK/CBL/CM/CF/CFR' },
  PHYSICAL_BEAST: { slots: [2, 3, 6, 8, 9], label: 'CBL/CBR/CM/CFL/CF' },
  DRIBBLER: { slots: [5, 7, 8, 9, 10], label: 'CML/CMR/CFL/CF/CFR' },
  TACKLER: { slots: [1, 2, 3, 5, 6], label: 'LB/CBL/CBR/CML/CM' },
  POACHER: { slots: [8, 9, 10, 5, 7], label: 'CFL/CF/CFR/CML/CMR' },
};

interface CliOptions {
  matches: number;
  tier: SpecialtyTier;
  skill: number;
}

function parseCliArgs(argv: string[]): CliOptions {
  let matches = 1000;
  let tier: SpecialtyTier = 'SILVER';
  let skill = 12;

  for (const arg of argv) {
    if (arg.startsWith('--matches=')) {
      const n = Number(arg.slice('--matches='.length));
      if (Number.isFinite(n) && n > 0) matches = Math.floor(n);
    } else if (arg.startsWith('--tier=')) {
      const t = arg.slice('--tier='.length).toUpperCase();
      if (t === 'BRONZE' || t === 'SILVER' || t === 'GOLD') tier = t;
    } else if (arg.startsWith('--skill=')) {
      const s = Number(arg.slice('--skill='.length));
      if (Number.isFinite(s) && s > 0) skill = s;
    }
  }

  return { matches, tier, skill };
}

function makePlayer(
  id: number,
  slot: string,
  skill: number,
  coreSpecialty: ActiveCoreSpecialty | null,
  coreSpecialtyTier: SpecialtyTier,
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
  specSlots: ReadonlyMap<number, ActiveCoreSpecialty>,
  tier: SpecialtyTier,
  skill: number,
): Team {
  const players: TacticalPlayer[] = SLOTS.map((slot, idx) => ({
    player: makePlayer(
      idOffset + idx,
      slot,
      skill,
      specSlots.get(idx) ?? null,
      tier,
    ),
    positionKey: slot,
    lineupSlotKey: slot,
  }));
  return new Team(name, players, 0, `${name}-id`);
}

interface ScenarioMetrics {
  homeWinRate: number;
  drawRate: number;
  awayWinRate: number;
  avgHomeGoals: number;
  avgAwayGoals: number;
  avgTotalGoals: number;
  avgGoalDiff: number;
  avgSpec: number;
  avgPos: number;
  avgNeg: number;
  avgA: number;
  avgB: number;
  avgC: number;
}

function runScenario(
  matches: number,
  homeSpecs: ReadonlyMap<number, ActiveCoreSpecialty>,
  awaySpecs: ReadonlyMap<number, ActiveCoreSpecialty>,
  tier: SpecialtyTier,
  skill: number,
  seedOffset: number,
): ScenarioMetrics {
  let homeWins = 0;
  let draws = 0;
  let awayWins = 0;
  let homeGoals = 0;
  let awayGoals = 0;
  let specEvents = 0;
  let posEvents = 0;
  let negEvents = 0;
  let countA = 0;
  let countB = 0;
  let countC = 0;

  for (let i = 0; i < matches; i++) {
    const home = makeTeam('Home', seedOffset + i * 30, homeSpecs, tier, skill);
    const away = makeTeam(
      'Away',
      seedOffset + 1_000_000 + i * 30,
      awaySpecs,
      tier,
      skill,
    );
    const engine = new MatchEngine(home, away);
    const events = engine.simulateMatch();

    homeGoals += engine.homeScore;
    awayGoals += engine.awayScore;
    if (engine.homeScore > engine.awayScore) homeWins++;
    else if (engine.awayScore > engine.homeScore) awayWins++;
    else draws++;

    for (const ev of events) {
      if (!ev.specialtyContributions || ev.specialtyContributions.length === 0) {
        continue;
      }
      specEvents++;
      const isNeg = ev.specialtyContributions.some((c) => c.isNegative);
      if (isNeg) {
        negEvents++;
        countC++;
      } else {
        posEvents++;
        const isSig = ev.specialtyContributions.some(
          (c) => c.kind === 'signature' && !c.isNegative,
        );
        const isOv = ev.specialtyContributions.some(
          (c) => c.kind === 'override' && !c.isNegative,
        );
        if (isSig) countA++;
        else if (isOv) countB++;
      }
    }
  }

  const avgHomeGoals = homeGoals / matches;
  const avgAwayGoals = awayGoals / matches;
  return {
    homeWinRate: homeWins / matches,
    drawRate: draws / matches,
    awayWinRate: awayWins / matches,
    avgHomeGoals,
    avgAwayGoals,
    avgTotalGoals: (homeGoals + awayGoals) / matches,
    avgGoalDiff: avgHomeGoals - avgAwayGoals,
    avgSpec: specEvents / matches,
    avgPos: posEvents / matches,
    avgNeg: negEvents / matches,
    avgA: countA / matches,
    avgB: countB / matches,
    avgC: countC / matches,
  };
}

function fmtSigned(val: number, decimals: number, suffix = ''): string {
  const sign = val >= 0 ? '+' : '';
  return `${sign}${val.toFixed(decimals)}${suffix}`;
}

function main(): void {
  const opts = parseCliArgs(process.argv.slice(2));
  const startMs = Date.now();
  const emptyMap = new Map<number, ActiveCoreSpecialty>();

  console.log(
    `\n=== Specialty v3 · 5 Same-Spec vs 0-Spec Benchmark (matches=${opts.matches}/group, tier=${opts.tier}, skill=${opts.skill}) ===`,
  );

  const baseline = runScenario(
    opts.matches,
    emptyMap,
    emptyMap,
    opts.tier,
    opts.skill,
    10_000,
  );

  const rows: Array<{
    name: string;
    slots: string;
    m: ScenarioMetrics;
    isBaseline?: boolean;
  }> = [{ name: '0 vs 0 (Baseline)', slots: '-', m: baseline, isBaseline: true }];

  ACTIVE_SPECIALTIES.forEach((code, idx) => {
    const preset = FIVE_SLOT_PRESETS[code];
    const homeSpecs = new Map<number, ActiveCoreSpecialty>();
    for (const s of preset.slots) {
      homeSpecs.set(s, code);
    }
    const m = runScenario(
      opts.matches,
      homeSpecs,
      emptyMap,
      opts.tier,
      opts.skill,
      (idx + 2) * 2_000_000,
    );
    rows.push({
      name: `5x ${code}`,
      slots: preset.label,
      m,
    });
  });

  console.log('');
  console.log(
    '| Scenario | Slots | Win% (dWin) | Draw% | Loss% (dLoss) | GF (dGF) | GA (dGA) | GD (dGD) | Total (dTot) | avgSpec (+pos/-neg \\| A/B/C) |',
  );
  console.log(
    '| :--- | :--- | :--- | :---: | :--- | :--- | :--- | :--- | :--- | :--- |',
  );

  for (const r of rows) {
    const { m, isBaseline } = r;
    const winStr = isBaseline
      ? `${(m.homeWinRate * 100).toFixed(1)}%`
      : `${(m.homeWinRate * 100).toFixed(1)}% (${fmtSigned((m.homeWinRate - baseline.homeWinRate) * 100, 1, 'pp')})`;
    const drawStr = `${(m.drawRate * 100).toFixed(1)}%`;
    const lossStr = isBaseline
      ? `${(m.awayWinRate * 100).toFixed(1)}%`
      : `${(m.awayWinRate * 100).toFixed(1)}% (${fmtSigned((m.awayWinRate - baseline.awayWinRate) * 100, 1, 'pp')})`;
    const gfStr = isBaseline
      ? m.avgHomeGoals.toFixed(3)
      : `${m.avgHomeGoals.toFixed(3)} (${fmtSigned(m.avgHomeGoals - baseline.avgHomeGoals, 3)})`;
    const gaStr = isBaseline
      ? m.avgAwayGoals.toFixed(3)
      : `${m.avgAwayGoals.toFixed(3)} (${fmtSigned(m.avgAwayGoals - baseline.avgAwayGoals, 3)})`;
    const gdStr = isBaseline
      ? fmtSigned(m.avgGoalDiff, 3)
      : `${fmtSigned(m.avgGoalDiff, 3)} (${fmtSigned(m.avgGoalDiff - baseline.avgGoalDiff, 3)})`;
    const totStr = isBaseline
      ? m.avgTotalGoals.toFixed(3)
      : `${m.avgTotalGoals.toFixed(3)} (${fmtSigned(m.avgTotalGoals - baseline.avgTotalGoals, 3)})`;
    const specStr = `${m.avgSpec.toFixed(3)} (+${m.avgPos.toFixed(3)}/-${m.avgNeg.toFixed(3)} | ${m.avgA.toFixed(2)}/${m.avgB.toFixed(2)}/${m.avgC.toFixed(2)})`;

    console.log(
      `| ${r.name} | ${r.slots} | ${winStr} | ${drawStr} | ${lossStr} | ${gfStr} | ${gaStr} | ${gdStr} | ${totStr} | ${specStr} |`,
    );
  }

  const elapsedSec = ((Date.now() - startMs) / 1000).toFixed(2);
  console.log(`\nCompleted ${rows.length * opts.matches} matches in ${elapsedSec}s.`);
}

main();
