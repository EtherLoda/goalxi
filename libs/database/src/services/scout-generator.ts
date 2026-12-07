import { currentGameDay } from "../utils/game-clock";
import { GAME_SETTINGS } from "../constants/game.constants";
import {
  GenerateNameOptions,
  resolveGeneratedPlayerName,
} from "../constants/name-database";
import { PlayerAbility, ScoutCandidatePlayerData } from "../index";
import { rollSpecialty } from "./specialty-generator";
import {
  derivePotentialLevel,
  pickPotentialBand,
  POTENTIAL_BAND_STDDEV,
  PotentialGenerationBand,
  ScoutGenerationBand,
} from "./potential";

/**
 * Internal generation band for the legacy single-mean path (picks the
 * medium/low impact coefficients). Not a player-facing label.
 */
export type ScoutTier = ScoutGenerationBand;

/**
 * Two algorithms are supported:
 * - 'gaussian': potential skills are gaussian-distributed around `gaussianMean`
 *   with std-dev `gaussianStdDev`, per-position impact coefficients apply.
 *   Used by `ScoutsService.generatePlayerData` (the API-facing generator).
 * - 'uniform': potential ability (PA) is uniform in `paRange`; per-skill values
 *   are clamped to PA/5 ± 3. Used by the cron-driven `ScoutSchedulerService`.
 */
export type ScoutGenerationAlgorithm = "gaussian" | "uniform";

export interface ScoutGeneratorOptions {
  /** Optional override for `Math.random()` to make the generator testable. */
  random?: () => number;
  /** Optional fixed "now" for deterministic `birthday`/`joinedAt` in tests. */
  now?: () => Date;
  /** Probability distribution across tiers; weights are normalized automatically. */
  tierDistribution: Partial<Record<ScoutTier, number>>;
  /** Skill-generation algorithm. */
  algorithm: ScoutGenerationAlgorithm;
  /**
   * Gaussian only. When set, a band is drawn from these (mean + impact
   * coefficients) instead of using `gaussianMean` / `tierDistribution` /
   * `impactCoefficients`. Senior scouting passes `SENIOR_POTENTIAL_BANDS`
   * so candidates follow the same potential distribution as new senior
   * players (plan C).
   */
  potentialBands?: ReadonlyArray<PotentialGenerationBand>;
  /** Algorithm = 'gaussian' */
  gaussianMean?: number;
  gaussianStdDev?: number;
  /** Impact coefficients for medium/low-skill impact per tier (gaussian only). */
  impactCoefficients?: Partial<
    Record<ScoutTier, { medium: number; low: number }>
  >;
  /** Algorithm = 'uniform' */
  paRange?: [number, number];
  /** Current-skill ratio applied to potential. Default: [0.5, 0.8]. Ignored when `currentMean` is set. */
  currentRatio?: [number, number];
  /**
   * Fixed gaussian mean for current skills (decoupled from potential, still
   * clamped to `[1, min(potential, currentMax)]`). Used by youth scouting so
   * starting ability stays in a predictable band without spoiling hidden
   * potential fog.
   */
  currentMean?: number;
  /** Std-dev applied around `currentMean` or `potential * ratio` when generating current skills. Default: 1.5. */
  currentStdDev?: number;
  /** Optional hard ceiling for any single initial current skill (e.g. 8 for 15-16yo youth). */
  currentMax?: number;
  /** Exclude set pieces (freeKicks, penalties) from initial revealed skills. Default: true. */
  excludeSetPiecesFromReveal?: boolean;
  /** Pool of abilities the candidate may carry. */
  abilityPool: PlayerAbility[];
  /** Probability [0,1] of receiving one ability from the pool. */
  abilityChance: number;
  /** Number of revealed skill keys (split 50/50 between current & potential keys). */
  revealedSkillCount?: number;
  /** Outfield positions to pick from (non-GK only). */
  outfieldPositions: string[];
  /** Per-position impact buckets. Keys are position names. */
  positionSkillImpact: Record<
    string,
    { high: string[]; medium: string[]; low: string[] }
  >;
  /** Probability that the candidate is a goalkeeper. */
  goalkeeperChance?: number;
  /** Min / max age in years. */
  ageRange?: [number, number];
  /** Nationality pool + name provider, used to seed playerData.name. */
  pickRandomNationality: () => string;
  getRandomNameByNationality: (
    nationality: string,
    options?: GenerateNameOptions,
  ) => {
    firstName: string;
    lastName: string;
    fullName?: string;
    latinName?: string | null;
  };
}

/** A complete scout candidate payload ready to be persisted in `scout_candidate.playerData`. */
export interface GeneratedScoutCandidate extends Omit<
  ScoutCandidatePlayerData,
  "revealedSkills" | "joinedAt" | "potentialRevealed" | "potentialLevel"
> {
  /** 0-20 potential level of the generated candidate. */
  potentialLevel: number;
  position: string;
  revealedSkills: string[];
  potentialRevealed: boolean;
  joinedAt: Date;
}

const SKILL_VALUE_MIN = 1;
const SKILL_VALUE_MAX = 20;
const SET_PIECE_KEYS = new Set(["freeKicks", "penalties"]);
/**
 * Probability that a generated candidate rolls high set-piece potential
 * (~11% for outfield, ~1% for GK → ~10% overall) so genuine free-kick and
 * penalty specialists (potential 14-20) still emerge without flooding the pool.
 */
const OUTFIELD_SET_PIECE_SPECIALIST_CHANCE = 0.11;
const GK_SET_PIECE_SPECIALIST_CHANCE = 0.01;

/**
 * Days per game-year — `GAME_SETTINGS.DAYS_PER_YEAR`.
 *
 * This used to be a local named `SKILL_VALUE_MAX_DAYS`, which is a
 * misnomer for what it is (it has nothing to do with `SKILL_VALUE_MAX`)
 * and, being a literal `112`, meant that compressing the season to 11
 * weeks made every generated scout candidate land at age 23 instead of
 * 16.
 */
const DAYS_PER_YEAR = GAME_SETTINGS.DAYS_PER_YEAR;

/**
 * Pure generator — no I/O, no DB. Produces a deterministic given a fixed
 * `random` source. Used by both the API-facing `ScoutsService` and the
 * cron-driven `ScoutSchedulerService`.
 */
export function generateScoutCandidate(
  options: ScoutGeneratorOptions,
): GeneratedScoutCandidate {
  const rand = options.random ?? Math.random;
  const now = options.now ?? (() => new Date());

  const isGoalkeeper = rand() < (options.goalkeeperChance ?? 0.1);
  const nationality = options.pickRandomNationality();
  const ageRange = options.ageRange ?? [15, 16];
  const ageYears =
    ageRange[0] + Math.floor(rand() * (ageRange[1] - ageRange[0] + 1));
  const resolvedName = resolveGeneratedPlayerName(
    options.getRandomNameByNationality(nationality, { random: rand }),
  );
  // Game-world age in days: age in years × DAYS_PER_YEAR + jitter within
  // the year. Jitter keeps two same-age candidates from sharing a birthday,
  // which would make their age-derived wage step-ups coincide exactly.
  const daysAlive =
    ageYears * DAYS_PER_YEAR + Math.floor(rand() * DAYS_PER_YEAR);
  // Place creation day so the player is `daysAlive` days old as of "now".
  const createdDay = currentGameDay(new Date(now())) - daysAlive;

  const position = isGoalkeeper ? "GK" : pick(options.outfieldPositions, rand);
  const impact = options.positionSkillImpact[position];
  const keys = isGoalkeeper
    ? [
        "pace",
        "strength",
        "reflexes",
        "handling",
        "aerial",
        "positioning",
        "composure",
        "freeKicks",
        "penalties",
      ]
    : [
        "pace",
        "strength",
        "finishing",
        "passing",
        "dribbling",
        "defending",
        "positioning",
        "composure",
        "freeKicks",
        "penalties",
      ];

  const band =
    options.algorithm === "gaussian" && options.potentialBands?.length
      ? pickPotentialBand(options.potentialBands, rand)
      : null;
  const targetTier = band ? null : pickTier(options.tierDistribution, rand);
  const coeffs = band
    ? { medium: band.medium, low: band.low }
    : (options.impactCoefficients?.[targetTier as ScoutTier] ?? {
        medium: 0.9,
        low: 0.8,
      });

  const potential: Record<string, number> = {};
  const current: Record<string, number> = {};

  if (options.algorithm === "gaussian") {
    const mean = band ? band.mean : (options.gaussianMean ?? 15);
    const stdDev = band
      ? POTENTIAL_BAND_STDDEV
      : (options.gaussianStdDev ?? 2);

    // ~10% of candidates overall roll high set-piece potential (14-20):
    // either freeKicks, penalties, or both, while the remaining ~90% keep
    // modest set-piece ceilings.
    const spSpecialistChance = isGoalkeeper
      ? GK_SET_PIECE_SPECIALIST_CHANCE
      : OUTFIELD_SET_PIECE_SPECIALIST_CHANCE;
    const isSetPieceSpecialist = rand() < spSpecialistChance;
    const spFocusRoll = isSetPieceSpecialist ? rand() : -1;
    const highFreeKicks = isSetPieceSpecialist && spFocusRoll < 0.7; // 30% FK-only + 40% both
    const highPenalties = isSetPieceSpecialist && spFocusRoll >= 0.3; // 30% PEN-only + 40% both

    for (const k of keys) {
      if (SET_PIECE_KEYS.has(k)) {
        const isHighSp =
          (k === "freeKicks" && highFreeKicks) ||
          (k === "penalties" && highPenalties);
        if (isHighSp) {
          potential[k] = round2(
            clamp(gaussianRandom(16.0, 1.8, rand), 14, SKILL_VALUE_MAX),
          );
        } else if (isSetPieceSpecialist) {
          potential[k] = round2(
            clamp(gaussianRandom(10.0, 2.0, rand), 6, 15),
          );
        } else {
          const spMean = isGoalkeeper ? 4.5 : 6.5;
          const spStdDev = isGoalkeeper ? 1.5 : 2.0;
          const spMax = isGoalkeeper ? 9 : 13;
          potential[k] = round2(
            clamp(
              gaussianRandom(spMean, spStdDev, rand),
              SKILL_VALUE_MIN,
              spMax,
            ),
          );
        }
        continue;
      }
      let m: number;
      if (impact.low.includes(k)) m = mean * coeffs.low;
      else if (impact.high.includes(k)) m = mean;
      else m = mean * coeffs.medium;
      potential[k] = round2(
        clamp(
          gaussianRandom(m, stdDev, rand),
          SKILL_VALUE_MIN,
          SKILL_VALUE_MAX,
        ),
      );
    }
    // Current skills: either a fixed gaussian mean (decoupled from potential
    // to preserve fog-of-war) or a ratio of potential, always capped at
    // potential and optional `currentMax`. Both values are rounded to 2dp so
    // the invariant `current ≤ potential` survives JSON serialization.
    const ratio = options.currentRatio ?? [0.5, 0.8];
    const currentStdDev = options.currentStdDev ?? 1.5;
    for (const k of keys) {
      const meanCurrent =
        options.currentMean !== undefined
          ? options.currentMean
          : potential[k] * (ratio[0] + rand() * (ratio[1] - ratio[0]));
      const cap =
        options.currentMax !== undefined
          ? Math.min(potential[k], options.currentMax)
          : potential[k];
      current[k] = round2(
        clamp(
          gaussianRandom(meanCurrent, currentStdDev, rand),
          SKILL_VALUE_MIN,
          cap,
        ),
      );
    }
  } else {
    // uniform: pick PA in paRange, then derive per-skill from PA/5 ± 3.
    const paRange = options.paRange ?? [40, 90];
    const pa = paRange[0] + Math.floor(rand() * (paRange[1] - paRange[0] + 1));
    const targetAvg = pa / 5;
    const ratio = options.currentRatio ?? [0.35, 0.45];
    for (const k of keys) {
      const potVal = clamp(
        targetAvg + (rand() * 6 - 3),
        SKILL_VALUE_MIN,
        SKILL_VALUE_MAX,
      );
      potential[k] = round2(potVal);
      const curVal = clamp(
        potential[k] * (ratio[0] + rand() * (ratio[1] - ratio[0])),
        SKILL_VALUE_MIN,
        potential[k],
      );
      current[k] = round2(curVal);
    }
  }

  // 4 revealed skills: 2 + 2 (exclude set pieces by default so scout reports
  // surface core outfield / GK attributes instead of freeKicks / penalties).
  const revealedCount = options.revealedSkillCount ?? 4;
  const revealPool =
    (options.excludeSetPiecesFromReveal ?? true)
      ? keys.filter((k) => !SET_PIECE_KEYS.has(k))
      : keys;
  const revealedSkills = pickRevealedSkills(revealPool, revealedCount, rand);

  // v2 specialty — single roll decides (a) whether the candidate has
  // any specialty (50% No) and (b) which code + tier. Tier is
  // independent of attributes (random 5/15/30 distribution). The
  // old `abilityPool` / `abilityChance` options are kept in the
  // interface for backwards compat with existing callers but are no
  // longer consulted at generation time. v2.4+ is position-aware:
  // GK candidates roll from the 2-code GK pool, outfield from the
  // 10-code outfield pool — the two are disjoint.
  const specialtyRoll = rollSpecialty(rand, isGoalkeeper);
  const coreSpecialty = specialtyRoll?.code ?? null;
  const coreSpecialtyTier = specialtyRoll?.tier;

  // Legacy v1 single-ability shape — kept for the migration window.
  // Mirrors `coreSpecialty` when present. New callers should read
  // `coreSpecialty` instead.
  const abilities = coreSpecialty
    ? ([coreSpecialty] as unknown as PlayerAbility[])
    : undefined;

  // 30% chance that potential tier is revealed
  const potentialRevealed = rand() < 0.3;

  const [currentSkills, potentialSkills] = buildSkillStructures(
    current,
    potential,
    isGoalkeeper,
  );

  return {
    name: resolvedName.name,
    latinName: resolvedName.latinName,
    createdDay,
    nationality,
    isGoalkeeper,
    position,
    currentSkills: currentSkills as ScoutCandidatePlayerData["currentSkills"],
    potentialSkills:
      potentialSkills as ScoutCandidatePlayerData["potentialSkills"],
    coreSpecialty,
    coreSpecialtyTier,
    abilities,
    potentialLevel: derivePotentialLevel(
      potentialSkills as unknown as Parameters<typeof derivePotentialLevel>[0],
    ),
    potentialRevealed,
    revealedSkills,
    joinedAt: now(),
  };
}

// ---------- helpers (kept private to this module) ----------

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function round2(v: number): number {
  return parseFloat(v.toFixed(2));
}

function gaussianRandom(
  mean: number,
  stdDev: number,
  rand: () => number,
): number {
  let u = 0;
  let v = 0;
  while (u === 0) u = rand();
  while (v === 0) v = rand();
  const z = Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
  return mean + z * stdDev;
}

function pick<T>(arr: readonly T[], rand: () => number): T {
  return arr[Math.floor(rand() * arr.length)];
}

function pickTier(
  distribution: Partial<Record<ScoutTier, number>>,
  rand: () => number,
): ScoutTier {
  const entries = Object.entries(distribution) as [ScoutTier, number][];
  const total = entries.reduce((s, [, w]) => s + w, 0);
  if (total <= 0) return "LOW";
  const r = rand() * total;
  let acc = 0;
  for (const [tier, weight] of entries) {
    acc += weight;
    if (r < acc) return tier;
  }
  return entries[entries.length - 1][0];
}

function randomBirthdayForAge(
  age: number,
  rand: () => number,
  now: () => Date = () => new Date(),
): Date {
  // Kept for backward-compat with existing callers, but unused now that we
  // store `createdDay` instead of a Date. Returns a Date that is `age` real
  // years before `now()`.
  const nowDate = now();
  const yearAgo = new Date(
    nowDate.getFullYear() - age,
    nowDate.getMonth(),
    nowDate.getDate(),
  );
  const offset = Math.floor(rand() * 365) * 24 * 60 * 60 * 1000;
  return new Date(yearAgo.getTime() - offset);
}

function pickRevealedSkills(
  keys: readonly string[],
  count: number,
  rand: () => number,
): string[] {
  // Unbiased Fisher-Yates shuffle
  const shuffled = [...keys];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled.slice(0, count);
}

function buildSkillStructures(
  current: Record<string, number>,
  potential: Record<string, number>,
  isGoalkeeper: boolean,
): [
  ScoutCandidatePlayerData["currentSkills"],
  ScoutCandidatePlayerData["potentialSkills"],
] {
  const technical = isGoalkeeper
    ? {
        reflexes: current.reflexes,
        handling: current.handling,
        aerial: current.aerial,
      }
    : {
        finishing: current.finishing,
        passing: current.passing,
        dribbling: current.dribbling,
        defending: current.defending,
      };
  const potentialTechnical = isGoalkeeper
    ? {
        reflexes: potential.reflexes,
        handling: potential.handling,
        aerial: potential.aerial,
      }
    : {
        finishing: potential.finishing,
        passing: potential.passing,
        dribbling: potential.dribbling,
        defending: potential.defending,
      };

  return [
    {
      physical: { pace: current.pace, strength: current.strength },
      technical,
      mental: {
        positioning: current.positioning,
        composure: current.composure,
      },
      setPieces: { freeKicks: current.freeKicks, penalties: current.penalties },
    } as ScoutCandidatePlayerData["currentSkills"],
    {
      physical: { pace: potential.pace, strength: potential.strength },
      technical: potentialTechnical,
      mental: {
        positioning: potential.positioning,
        composure: potential.composure,
      },
      setPieces: {
        freeKicks: potential.freeKicks,
        penalties: potential.penalties,
      },
    } as ScoutCandidatePlayerData["potentialSkills"],
  ];
}
