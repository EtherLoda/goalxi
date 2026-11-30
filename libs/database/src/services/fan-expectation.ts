/**
 * 7-Tier Fan Season Expectation & Weekly Fan Growth Calculator.
 *
 * Pure module (no DB / NestJS dependencies), shared by `libs/database`,
 * `api`, and `orchestrator`.
 *
 * ## Design Summary
 *
 * 1. **Season Expectation (`1..7`)** represents what supporters expect from the
 *    club's league campaign this season:
 *      - Freshly claimed clubs start at level 1 (low expectations, very forgiving).
 *      - Staying in the same tier gradually raises expectations over time (up to
 *        level 6 by tenure, or level 7 after a title).
 *      - Promotion resets expectations down to level 2 (survival battle) so
 *        promoted clubs get breathing room in a harder division.
 *      - Relegation spikes expectations up to level 7 (title or bust) because
 *        supporters demand an immediate bounce-back.
 *
 * 2. **Weekly Fan Growth** separates club maturity from performance:
 *      - Small / new clubs (`fans / cap < 0.55`) get a strong organic newcomer
 *        tailwind that decays smoothly to 0 at 55% of cap — so new clubs grow
 *        rapidly even during tough seasons, and mature clubs carry NO harsh
 *        negative baseline penalty.
 *      - Performance vs. Season Expectation (60% league rank relative to target
 *        + 40% fan emotion) drives balanced, symmetric gains when outperforming
 *        expectations and moderate losses when underperforming.
 *      - At maturity, matching expectations yields ~0 net change (holds steady),
 *        outperforming slowly adds fans up toward the tier cap, and falling
 *        below expectations sheds fans at a fair, non-punishing rate.
 *      - Relegated clubs carrying fans above their new tier's cap experience a
 *        gentle over-cap pull so legacy fan bases normalize naturally over time.
 */

export type SeasonExpectationLevel = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export enum SeasonExpectationCode {
  REBUILDING = 'rebuilding',
  SURVIVAL = 'survival',
  SAFE_MID = 'safe_mid',
  MID_TABLE = 'mid_table',
  UPPER_HALF = 'upper_half',
  PROMOTION_PUSH = 'promotion_push',
  TITLE_OR_BUST = 'title_or_bust',
}

export interface SeasonExpectationTier {
  readonly level: SeasonExpectationLevel;
  readonly code: SeasonExpectationCode;
  readonly zh: string;
  readonly en: string;
  /** Neutral target rank in a 16-team league where satisfaction = 0. */
  readonly targetPosition: number;
}

export const SEASON_EXPECTATION_MIN: SeasonExpectationLevel = 1;
export const SEASON_EXPECTATION_MAX: SeasonExpectationLevel = 7;

/** Freshly claimed club starting expectation (very forgiving). */
export const INITIAL_SEASON_EXPECTATION: SeasonExpectationLevel = 1;
/** Freshly promoted club expectation (breathing room in the upper tier). */
export const PROMOTED_SEASON_EXPECTATION: SeasonExpectationLevel = 2;
/** Freshly relegated club expectation (fans demand an immediate return). */
export const RELEGATED_SEASON_EXPECTATION: SeasonExpectationLevel = 7;

export const SEASON_EXPECTATION_TIERS: readonly SeasonExpectationTier[] =
  Object.freeze([
    {
      level: 1,
      code: SeasonExpectationCode.REBUILDING,
      zh: '重建起步',
      en: 'Rebuilding',
      targetPosition: 15.5,
    },
    {
      level: 2,
      code: SeasonExpectationCode.SURVIVAL,
      zh: '保级为先',
      en: 'Survival Battle',
      targetPosition: 13.0,
    },
    {
      level: 3,
      code: SeasonExpectationCode.SAFE_MID,
      zh: '站稳中下',
      en: 'Stay Clear of Trouble',
      targetPosition: 10.5,
    },
    {
      level: 4,
      code: SeasonExpectationCode.MID_TABLE,
      zh: '稳居中游',
      en: 'Mid-Table Finish',
      targetPosition: 8.0,
    },
    {
      level: 5,
      code: SeasonExpectationCode.UPPER_HALF,
      zh: '跻身上游',
      en: 'Top-Half Finish',
      targetPosition: 5.5,
    },
    {
      level: 6,
      code: SeasonExpectationCode.PROMOTION_PUSH,
      zh: '冲击前列',
      en: 'Promotion Push',
      targetPosition: 3.0,
    },
    {
      level: 7,
      code: SeasonExpectationCode.TITLE_OR_BUST,
      zh: '志在夺冠',
      en: 'Title or Bust',
      targetPosition: 1.5,
    },
  ]);

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function clampSeasonExpectation(level: number): SeasonExpectationLevel {
  const safe = Number.isFinite(level)
    ? Math.round(level)
    : INITIAL_SEASON_EXPECTATION;
  return clamp(
    safe,
    SEASON_EXPECTATION_MIN,
    SEASON_EXPECTATION_MAX,
  ) as SeasonExpectationLevel;
}

export function getSeasonExpectationTier(
  level: number,
): SeasonExpectationTier {
  const clamped = clampSeasonExpectation(level);
  return SEASON_EXPECTATION_TIERS[clamped - 1];
}

export interface ResolveStayExpectationInput {
  /** Current season expectation before rollover (1..7). */
  currentExpectation: number;
  /** Seasons spent consecutively in this tier AFTER incrementing (1+). */
  nextSeasonsInTier: number;
  /** Final league standing (1..16) from the season that just ended, if known. */
  lastSeasonPosition?: number | null;
}

/**
 * Compute next season's expectation (1..7) for a club staying in the same tier.
 *
 * Combines three forces:
 *   1. Tenure ramp: staying longer in a division steadily raises expectations
 *      (S1→1, S2→2, S3→3, S4-5→4, S6-7→5, S8+→6).
 *   2. Recent finish: strong finishes elevate expectations (1st→7, 2nd→6,
 *      3rd-5th→5, 6th-9th→4).
 *   3. Smooth cooling: if expectation was higher (e.g., a relegated giant at 7
 *      that failed to bounce back), it cools by at most 1 level per season.
 */
export function resolveNextSeasonExpectation(
  input: ResolveStayExpectationInput,
): SeasonExpectationLevel {
  const current = clampSeasonExpectation(input.currentExpectation);
  const seasons = Math.max(
    1,
    Math.floor(Number.isFinite(input.nextSeasonsInTier) ? input.nextSeasonsInTier : 1),
  );

  let tenureExp: SeasonExpectationLevel;
  if (seasons <= 1) tenureExp = 1;
  else if (seasons === 2) tenureExp = 2;
  else if (seasons === 3) tenureExp = 3;
  else if (seasons <= 5) tenureExp = 4;
  else if (seasons <= 7) tenureExp = 5;
  else tenureExp = 6;

  let finishExp: SeasonExpectationLevel = 1;
  const pos = input.lastSeasonPosition;
  if (typeof pos === 'number' && Number.isFinite(pos) && pos >= 1) {
    if (pos === 1) finishExp = 7;
    else if (pos === 2) finishExp = 6;
    else if (pos <= 5) finishExp = 5;
    else if (pos <= 9) finishExp = 4;
  }

  const cooled = Math.max(SEASON_EXPECTATION_MIN, current - 1);
  return clampSeasonExpectation(Math.max(tenureExp, finishExp, cooled));
}

export interface WeeklyFanChangeInput {
  /** Current total supporters. */
  currentFans: number;
  /** Per-tier hidden fan cap (from `getFanCap(tier)`). */
  cap: number;
  /** Current fan emotion (0..100, neutral = 50). */
  fanEmotion: number;
  /** Current season expectation level (1..7). Defaults to 4 (neutral) if omitted. */
  seasonExpectation?: number;
  /** Current league standing position (1..16). Omit or pass null/0 before matches begin. */
  leaguePosition?: number | null;
}

/** Tuning constants for weekly fan growth/decay. */
export const FAN_GROWTH_CONSTANTS = {
  /** Ratio below which small/new clubs receive organic newcomer tailwind. */
  organicCutoffRatio: 0.55,
  /** Maximum weekly organic newcomer growth at ratio = 0. */
  organicMaxWeekly: 1600,
  /** Concavity exponent for organic newcomer decay. */
  organicDecayExponent: 1.3,
  /** Base performance amplitude at ratio = 0 (weekly fans). */
  perfBaseAmp: 500,
  /** Additional performance amplitude at ratio = 1 (total 800/wk). */
  perfMaturityAmp: 300,
  /** Minimum gain multiplier near cap so winning mature clubs still grow noticeably. */
  gainNearCapFloor: 0.25,
  /** Taper exponent for upward growth as fans approach cap. */
  gainTaperExponent: 0.25,
  /** Loss multiplier floor for very small clubs (protects newcomers). */
  lossSmallClubFloor: 0.3,
  /** Additional loss multiplier at full maturity (caps at 0.75 for fair, non-punishing losses). */
  lossMaturitySpan: 0.45,
  /** Weekly normalization rate applied to fans exceeding a relegated club's new tier cap. */
  overCapPullRate: 0.02,
  /** Rank spread (places from targetPosition) that saturates rank satisfaction at ±1. */
  rankSatisfactionSpread: 7.0,
  /** Weight of league-rank satisfaction vs fan-emotion satisfaction. */
  rankWeight: 0.6,
  emotionWeight: 0.4,
} as const;

/**
 * Compute the weekly integer change in supporter count.
 *
 * Pure function — no DB or side effects. Returns the signed integer delta
 * (already clamped so positive growth does not exceed `cap`).
 */
export function calculateWeeklyFanChange(input: WeeklyFanChangeInput): number {
  const cap = Number.isFinite(input.cap) && input.cap > 0 ? input.cap : 120_000;
  const fans =
    Number.isFinite(input.currentFans) && input.currentFans >= 0
      ? input.currentFans
      : 0;
  const emotion = clamp(
    Number.isFinite(input.fanEmotion) ? input.fanEmotion : 50,
    0,
    100,
  );
  const tier = getSeasonExpectationTier(input.seasonExpectation ?? 4);

  const ratio = Math.max(0, fans / cap);
  const rc = Math.min(1, ratio);

  // 1. Satisfaction S ∈ [-1, +1] relative to Season Expectation
  const emoScore = clamp((emotion - 50) / 50, -1, 1);
  let satisfaction: number;
  const pos = input.leaguePosition;
  if (typeof pos === 'number' && Number.isFinite(pos) && pos >= 1 && pos <= 16) {
    const rankScore = clamp(
      (tier.targetPosition - pos) / FAN_GROWTH_CONSTANTS.rankSatisfactionSpread,
      -1,
      1,
    );
    satisfaction =
      FAN_GROWTH_CONSTANTS.rankWeight * rankScore +
      FAN_GROWTH_CONSTANTS.emotionWeight * emoScore;
  } else {
    satisfaction = emoScore;
  }

  // 2. Organic newcomer tailwind (smoothly vanishes by 55% of cap; never negative)
  const organic =
    ratio < FAN_GROWTH_CONSTANTS.organicCutoffRatio
      ? FAN_GROWTH_CONSTANTS.organicMaxWeekly *
        Math.pow(
          1 - ratio / FAN_GROWTH_CONSTANTS.organicCutoffRatio,
          FAN_GROWTH_CONSTANTS.organicDecayExponent,
        )
      : 0;

  // 3. Expectation-driven performance delta (fair & nearly symmetric at high maturity)
  const baseAmp =
    FAN_GROWTH_CONSTANTS.perfBaseAmp +
    FAN_GROWTH_CONSTANTS.perfMaturityAmp * rc;
  let perfDelta: number;
  if (satisfaction >= 0) {
    const headroom = Math.max(0, 1 - rc);
    const gainMult =
      fans >= cap
        ? 0
        : Math.max(
            FAN_GROWTH_CONSTANTS.gainNearCapFloor,
            Math.pow(headroom, FAN_GROWTH_CONSTANTS.gainTaperExponent),
          );
    perfDelta = satisfaction * baseAmp * gainMult;
  } else {
    const lossMult =
      FAN_GROWTH_CONSTANTS.lossSmallClubFloor +
      FAN_GROWTH_CONSTANTS.lossMaturitySpan * rc;
    perfDelta = satisfaction * baseAmp * lossMult;
  }

  // 4. Gentle over-cap pull for relegated clubs carrying fans above the new tier cap
  const overCapDrag =
    fans > cap ? -(fans - cap) * FAN_GROWTH_CONSTANTS.overCapPullRate : 0;

  let delta = Math.round(organic + perfDelta + overCapDrag);

  // Prevent upward growth from pushing past the tier cap (while allowing
  // clubs already above cap to decay smoothly back down).
  if (delta > 0) {
    if (fans >= cap) {
      delta = 0;
    } else if (fans + delta > cap) {
      delta = Math.max(0, cap - fans);
    }
  }

  return delta;
}
