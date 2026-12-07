import type { PlayerSkills } from "../entities/player.entity";

/**
 * The single source of truth for how potential is turned into a number
 * and a label.
 *
 * ## Why this file exists
 *
 * Both of these were computed in several places at once, and the copies
 * had drifted:
 *
 *   - `api/src/api/player/player.service.ts` had a private
 *     `calculatePotentialAbility`
 *   - `api/src/utils/player-generator.ts` exported a second one
 *   - `libs/database/src/services/team-onboarding-generator.ts` had a
 *     third, explicitly commented as a "mirror" of the first
 *
 * The two group copies differed from the generator copy in one way that
 * mattered: **the generator copy scaled goalkeepers by 120 and the other
 * two used 140 for everyone.** A keeper's best possible raw score is
 * `2x20 physical + 3x20 technical + 2x20x0.4 mental + 2x20x0.1 setPieces
 * = 120`, so dividing by 140 capped every goalkeeper at
 * `120/140 = 85.7` — no keeper could ever be rated above 86 potential,
 * however good. The two copies that omitted the branch were
 * `PlayerService` (used when a manager edits a player) and
 * `team-onboarding-generator` (used for every generated team).
 *
 * ## One player-facing scale
 *
 * Potential is shown as a 0-20 level on the same scale and labels as
 * skills (`derivePotentialLevel`, docs/design/potential-level-plan.md).
 * The five-band `PotentialTier` (LOW / REGULAR / HIGH_PRO / ELITE /
 * LEGEND) was removed on 2026-11-23.
 *
 * `PlayerTier` in `api/src/utils/player-generator.ts` and
 * {@link ScoutGenerationBand} below are internal generation knobs only;
 * neither ever reaches the API.
 */

/**
 * Internal band names for the legacy single-mean scout path (the founding
 * youth squad). They pick medium/low impact coefficients and nothing
 * else; they are never shown to players.
 */
export type ScoutGenerationBand =
  | "LEGEND"
  | "ELITE"
  | "HIGH_PRO"
  | "REGULAR"
  | "LOW";

/**
 * How often each band is drawn when generating a prospect.
 *
 * This literal was copy-pasted verbatim into three call sites
 * (`scouts.service`, `scout-scheduler.service`,
 * `senior-scout-generator`). They drifted apart in every OTHER field of
 * the same call — different `algorithm`, different PA range — which is
 * exactly what happens when only one field is shared by copy-paste
 * rather than by reference.
 */
export const DEFAULT_TIER_DISTRIBUTION: Readonly<
  Record<ScoutGenerationBand, number>
> = Object.freeze({
  LEGEND: 0.005,
  ELITE: 0.015,
  HIGH_PRO: 0.05,
  REGULAR: 0.43,
  LOW: 0.5,
});

/** PA is reported on this scale; anything below the floor is clamped. */
export const PA_MIN = 5;
export const PA_MAX = 100;

/** How many of a player's strongest skills define his potential. */
export const POTENTIAL_TOP_SKILL_COUNT = 4;

/** Highest value on the 0-20 skill scale; potential levels share it. */
export const POTENTIAL_LEVEL_MAX = 20;

/** Skill groups that count toward potential. Set pieces are excluded. */
const POTENTIAL_SKILL_GROUPS = ["physical", "technical", "mental"] as const;

/**
 * A player's strongest non-set-piece skills, highest first.
 *
 * Ties are broken by skill key so the same player always yields the same
 * list (transfer compare matches on these skills, so the order must be
 * stable across calls).
 */
export function topSkillEntries(
  skills: PlayerSkills | null | undefined,
  count: number = POTENTIAL_TOP_SKILL_COUNT,
): Array<[string, number]> {
  if (!skills) return [];
  const entries: Array<[string, number]> = [];
  for (const group of POTENTIAL_SKILL_GROUPS) {
    const block = (skills as unknown as Record<string, unknown>)[group];
    if (!block || typeof block !== "object") continue;
    for (const [key, value] of Object.entries(block as Record<string, unknown>)) {
      if (typeof value === "number" && Number.isFinite(value)) {
        entries.push([key, value]);
      }
    }
  }
  entries.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return entries.slice(0, count);
}

/** Mean of the strongest {@link POTENTIAL_TOP_SKILL_COUNT} skills, 0-20. */
export function topSkillAverage(
  skills: PlayerSkills | null | undefined,
): number {
  const top = topSkillEntries(skills);
  if (top.length === 0) return 0;
  return top.reduce((sum, [, v]) => sum + v, 0) / top.length;
}

/**
 * Potential ability (0-100) from a player's potential skills.
 *
 * `PA = mean(top 4 non-set-piece potential skills) / 20 × 100`.
 *
 * The previous formula summed every skill (weak ones and set pieces
 * included), so a striker's low defending ceiling dragged his potential
 * down and PA 100 was unreachable. Potential now means "how good can his
 * strengths get", on the same scale as the skills themselves.
 *
 * @param skills the player's potential skill block. `null`/undefined
 *   yields {@link PA_MIN} rather than throwing, because this runs on
 *   partially-populated JSONB during generation and on imported rows.
 * @param _isGoalkeeper kept for call-site compatibility. Keepers and
 *   outfielders now share one formula: both take their four strongest
 *   skills, so there is no separate ceiling to pick.
 */
export function calculatePotentialAbility(
  skills: PlayerSkills | null | undefined,
  _isGoalkeeper: boolean,
): number {
  if (!skills) return PA_MIN;
  const pa = Math.round((topSkillAverage(skills) / POTENTIAL_LEVEL_MAX) * PA_MAX);
  return Math.min(PA_MAX, Math.max(PA_MIN, pa));
}

/**
 * Player-facing potential level, 0-20 — the same scale and labels as
 * skills (`SKILL_TIERS` in `skill-tier.ts`). "Potential 12" means his four
 * strongest skills can average 12.
 */
export function derivePotentialLevel(
  skills: PlayerSkills | null | undefined,
): number {
  const level = Math.floor(topSkillAverage(skills));
  return Math.min(POTENTIAL_LEVEL_MAX, Math.max(0, level));
}

/** Same level, from a PA already computed with the new formula. */
export function potentialLevelFromPA(pa: number): number {
  const level = Math.floor((pa / PA_MAX) * POTENTIAL_LEVEL_MAX + 1e-9);
  return Math.min(POTENTIAL_LEVEL_MAX, Math.max(0, level));
}

/**
 * One generation band: how often it is drawn, the mean of a player's
 * `high`-impact potential skills, and the discount applied to his
 * `medium` / `low` skills.
 */
export interface PotentialGenerationBand {
  readonly name: string;
  readonly weight: number;
  readonly mean: number;
  readonly medium: number;
  readonly low: number;
}

/** Std-dev of each potential skill around its band mean. */
export const POTENTIAL_BAND_STDDEV = 2;

/**
 * Plan C (docs/design/potential-level-plan.md §3) — the single source of
 * truth for how potential is distributed among new senior players AND
 * senior scout candidates (scout level only changes how many draws a club
 * gets, never what is drawn). Weights sum to 100.
 *
 * Resulting potential level: peak at 12-13, ~7% at 16+, <1% at 18+.
 */
export const SENIOR_POTENTIAL_BANDS: ReadonlyArray<PotentialGenerationBand> =
  Object.freeze([
    { name: "LEGEND", weight: 0.5, mean: 18.8, medium: 0.85, low: 0.5 },
    { name: "WORLD_CLASS", weight: 2.5, mean: 16.8, medium: 0.88, low: 0.55 },
    { name: "SUPERSTAR", weight: 6, mean: 15.8, medium: 0.9, low: 0.6 },
    { name: "STAR", weight: 11, mean: 14.8, medium: 0.92, low: 0.7 },
    { name: "REGULAR", weight: 22, mean: 12.8, medium: 0.95, low: 0.8 },
    { name: "ROTATION", weight: 22, mean: 11.8, medium: 0.97, low: 0.85 },
    { name: "BACKUP", weight: 15, mean: 10.8, medium: 0.98, low: 0.9 },
    { name: "PROSPECT", weight: 13, mean: 8.8, medium: 0.99, low: 0.95 },
    { name: "FRINGE", weight: 6, mean: 6.8, medium: 0.99, low: 0.98 },
    { name: "AMATEUR", weight: 2, mean: 4.8, medium: 1.0, low: 1.0 },
  ]);

/**
 * Youth academy scout intake potential bands.
 *
 * Shifts the bulk (~80% middle/lower bands) up by ~+1 compared with
 * {@link SENIOR_POTENTIAL_BANDS} so scouted youth candidates center around
 * 11-13 skill potential (average ~12.1) instead of 10-12, while keeping the
 * rare top tiers (16+ total potential ~8.5%) scarce.
 */
export const YOUTH_POTENTIAL_BANDS: ReadonlyArray<PotentialGenerationBand> =
  Object.freeze([
    { name: "LEGEND", weight: 0.5, mean: 18.8, medium: 0.85, low: 0.5 },
    { name: "WORLD_CLASS", weight: 2.5, mean: 16.8, medium: 0.88, low: 0.55 },
    { name: "SUPERSTAR", weight: 6, mean: 15.8, medium: 0.9, low: 0.6 },
    { name: "STAR", weight: 12, mean: 14.8, medium: 0.92, low: 0.7 },
    { name: "REGULAR", weight: 27, mean: 13.5, medium: 0.96, low: 0.84 },
    { name: "ROTATION", weight: 26, mean: 12.5, medium: 0.97, low: 0.88 },
    { name: "BACKUP", weight: 15, mean: 11.5, medium: 0.98, low: 0.92 },
    { name: "PROSPECT", weight: 8, mean: 9.8, medium: 0.99, low: 0.95 },
    { name: "FRINGE", weight: 2.5, mean: 8.2, medium: 0.99, low: 0.98 },
    { name: "AMATEUR", weight: 0.5, mean: 6.5, medium: 1.0, low: 1.0 },
  ]);

/** Draw one band by weight. */
export function pickPotentialBand(
  bands: ReadonlyArray<PotentialGenerationBand> = SENIOR_POTENTIAL_BANDS,
  random: () => number = Math.random,
): PotentialGenerationBand {
  const total = bands.reduce((sum, b) => sum + b.weight, 0);
  let roll = random() * total;
  for (const band of bands) {
    roll -= band.weight;
    if (roll < 0) return band;
  }
  return bands[bands.length - 1];
}

/**
 * The two ceilings, exported for specs that assert keepers are not
 * capped. Exposed rather than inlined so a test can state the expected
 * maximum without restating the arithmetic.
 */
export const PA_CEILING = {
  outfield: PA_MAX,
  goalkeeper: PA_MAX,
} as const;
