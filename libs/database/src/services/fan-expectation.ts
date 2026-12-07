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

import {
  MARKETING_DIRECTOR_FANS_PER_TICK_PER_LEVEL,
  MARKETING_DIRECTOR_MAX_LEVEL,
} from '../constants/finance.constants';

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
/** Freshly relegated club expectation (mid-table target — avoids punishing young clubs that bounce back down). */
export const RELEGATED_SEASON_EXPECTATION: SeasonExpectationLevel = 4;
/** Maximum single-season upward expectation jump when staying in the same tier (except winning 1st place). */
export const MAX_STAY_EXPECTATION_STEP_UP = 2;
/** Neutral fan emotion reset anchor at the start of every new season. */
export const FAN_EMOTION_NEUTRAL = 50;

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
  const rawTarget = Math.max(tenureExp, finishExp, cooled);
  // Smooth upward ramp for young/rising clubs: cap non-title jumps to +2 tiers per season
  // so a single overachieving campaign doesn't thrust a fresh club straight from E1 to E5.
  const isTitleWinner = typeof pos === 'number' && Number.isFinite(pos) && pos === 1;
  const next = isTitleWinner
    ? rawTarget
    : Math.min(rawTarget, current + MAX_STAY_EXPECTATION_STEP_UP);
  return clampSeasonExpectation(next);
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
  /**
   * League matches played so far this season (0..30). When provided, early-season
   * standings noise is damped linearly until `rankFullReliabilityMatches` (6) games
   * have been played. Omit (or pass null/undefined) for full rank weight.
   */
  matchesPlayed?: number | null;
  /**
   * Active Marketing Director (`StaffRole.FINANCE_DIRECTOR`) level (0..5).
   * When `currentFans < cap`, recruits `level * 20` extra supporters per
   * semi-weekly tick (`level * 40` per week), subject to the tier cap.
   */
  marketingDirectorLevel?: number | null;
  /**
   * Settlement cadence in ticks per week.
   * `calculateFanSettlementChange` defaults to `FAN_SETTLEMENT_TICKS_PER_WEEK` (2);
   * `calculateWeeklyFanChange` defaults to 1 (full-week equivalent).
   */
  ticksPerWeek?: number;
}

export type FanSettlementChangeInput = WeeklyFanChangeInput;

/** Canonical fan settlement frequency: twice per week (Wed & Sat 12:00 UTC). */
export const FAN_SETTLEMENT_TICKS_PER_WEEK = 2;

/** Tuning constants for fan growth/decay (weekly-rate basis, scaled by `1 / ticksPerWeek`). */
export const FAN_GROWTH_CONSTANTS = {
  /** Default settlement ticks per week (Wed & Sat 12:00 UTC). */
  ticksPerWeek: FAN_SETTLEMENT_TICKS_PER_WEEK,
  /** Reference tier cap (L4 = 120k) for tier-proportional performance scaling. */
  capReference: 120_000,
  /** Sublinear exponent for tier-cap scaling (`L4=1.00, L3=1.20, L2=1.38, L1=1.62`). */
  capScaleExponent: 0.8,
  /** Ratio below which small/new clubs receive organic newcomer tailwind. */
  organicCutoffRatio: 0.5,
  /** Maximum weekly organic newcomer growth at ratio = 0. */
  organicMaxWeekly: 1050,
  /** Concavity exponent for organic newcomer decay. */
  organicDecayExponent: 1.35,
  /** Base weekly performance amplitude at ratio = 0 (at L4 reference cap). */
  perfBaseAmp: 700,
  /** Additional weekly performance amplitude at ratio = 1 (total 1200/wk at L4 cap). */
  perfMaturityAmp: 500,
  /** Minimum gain multiplier near cap so winning mature clubs still grow noticeably. */
  gainNearCapFloor: 0.3,
  /** Taper exponent for upward growth as fans approach cap. */
  gainTaperExponent: 0.35,
  /** Loss multiplier floor for very small clubs (protects newcomers). */
  lossSmallClubFloor: 0.3,
  /** Additional loss multiplier at full maturity (caps at 0.72 for fair, non-punishing losses). */
  lossMaturitySpan: 0.42,
  /** Weekly normalization rate applied to fans exceeding a relegated club's new tier cap. */
  overCapPullRate: 0.015,
  /** Rank spread (places from targetPosition) that saturates rank satisfaction at ±1. */
  rankSatisfactionSpread: 7.0,
  /** Maximum weight of league-rank satisfaction vs fan-emotion satisfaction. */
  rankWeight: 0.6,
  emotionWeight: 0.4,
  /** Number of league matches before league position reaches full `rankWeight`. */
  rankFullReliabilityMatches: 6,
  /**
   * Minimum rankScore floor for title-race / podium positions so defending
   * champions (exp=7, target=1.5) still attract fans while leading the league.
   */
  topRankFloor: {
    1: 0.55,
    2: 0.25,
    3: 0.05,
  } as Readonly<Record<number, number>>,
} as const;

/**
 * Compute the signed integer change in supporter count for a single settlement tick.
 *
 * Defaults to `ticksPerWeek = FAN_SETTLEMENT_TICKS_PER_WEEK` (2 ticks/week:
 * Wednesday & Saturday 12:00 UTC). Pure function — no DB or side effects.
 * Positive growth is clamped so it never exceeds `cap`.
 */
export function calculateFanSettlementChange(
  input: FanSettlementChangeInput,
): number {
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
  const ticksPerWeek =
    typeof input.ticksPerWeek === 'number' &&
    Number.isFinite(input.ticksPerWeek) &&
    input.ticksPerWeek > 0
      ? input.ticksPerWeek
      : FAN_GROWTH_CONSTANTS.ticksPerWeek;

  const ratio = Math.max(0, fans / cap);
  const rc = Math.min(1, ratio);

  // 1. Satisfaction S ∈ [-1, +1] relative to Season Expectation
  const emoScore = clamp((emotion - 50) / 50, -1, 1);
  let satisfaction: number;
  const pos = input.leaguePosition;
  if (typeof pos === 'number' && Number.isFinite(pos) && pos >= 1 && pos <= 16) {
    let rankScore = clamp(
      (tier.targetPosition - pos) / FAN_GROWTH_CONSTANTS.rankSatisfactionSpread,
      -1,
      1,
    );
    const podiumFloor = FAN_GROWTH_CONSTANTS.topRankFloor[Math.round(pos)];
    if (podiumFloor !== undefined) {
      rankScore = Math.max(rankScore, podiumFloor);
    }

    const played = input.matchesPlayed;
    const rankReliability =
      typeof played === 'number' && Number.isFinite(played)
        ? clamp(played / FAN_GROWTH_CONSTANTS.rankFullReliabilityMatches, 0, 1)
        : 1;
    const effectiveRankWeight = FAN_GROWTH_CONSTANTS.rankWeight * rankReliability;
    const effectiveEmotionWeight = 1 - effectiveRankWeight;

    satisfaction =
      effectiveRankWeight * rankScore + effectiveEmotionWeight * emoScore;
  } else {
    satisfaction = emoScore;
  }

  // 2. Organic newcomer tailwind (smoothly vanishes by 50% of cap; never negative)
  const organicWeekly =
    ratio < FAN_GROWTH_CONSTANTS.organicCutoffRatio
      ? FAN_GROWTH_CONSTANTS.organicMaxWeekly *
        Math.pow(
          1 - ratio / FAN_GROWTH_CONSTANTS.organicCutoffRatio,
          FAN_GROWTH_CONSTANTS.organicDecayExponent,
        )
      : 0;

  // 3. Tier-scaled expectation-driven performance delta
  const capScale = Math.pow(
    cap / FAN_GROWTH_CONSTANTS.capReference,
    FAN_GROWTH_CONSTANTS.capScaleExponent,
  );
  const baseAmpWeekly =
    (FAN_GROWTH_CONSTANTS.perfBaseAmp +
      FAN_GROWTH_CONSTANTS.perfMaturityAmp * rc) *
    capScale;
  let perfDeltaWeekly: number;
  if (satisfaction >= 0) {
    const headroom = Math.max(0, 1 - rc);
    const gainMult =
      fans >= cap
        ? 0
        : Math.max(
            FAN_GROWTH_CONSTANTS.gainNearCapFloor,
            Math.pow(headroom, FAN_GROWTH_CONSTANTS.gainTaperExponent),
          );
    perfDeltaWeekly = satisfaction * baseAmpWeekly * gainMult;
  } else {
    const lossMult =
      FAN_GROWTH_CONSTANTS.lossSmallClubFloor +
      FAN_GROWTH_CONSTANTS.lossMaturitySpan * rc;
    perfDeltaWeekly = satisfaction * baseAmpWeekly * lossMult;
  }

  // 4. Gentle over-cap pull for relegated clubs carrying fans above the new tier cap
  const overCapDragWeekly =
    fans > cap ? -(fans - cap) * FAN_GROWTH_CONSTANTS.overCapPullRate : 0;

  // 5. Marketing Director fan recruitment (+20/tick/lv = +40/week/lv; inactive at/above cap)
  const rawMarketingLevel = input.marketingDirectorLevel;
  const marketingLevel =
    typeof rawMarketingLevel === 'number' && Number.isFinite(rawMarketingLevel)
      ? clamp(Math.floor(rawMarketingLevel), 0, MARKETING_DIRECTOR_MAX_LEVEL)
      : 0;
  const marketingWeekly =
    fans < cap && marketingLevel > 0
      ? marketingLevel *
        MARKETING_DIRECTOR_FANS_PER_TICK_PER_LEVEL *
        FAN_SETTLEMENT_TICKS_PER_WEEK
      : 0;

  let delta = Math.round(
    (organicWeekly + perfDeltaWeekly + overCapDragWeekly + marketingWeekly) /
      ticksPerWeek,
  );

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

/**
 * Compute the full-week equivalent integer change in supporter count (`ticksPerWeek = 1`).
 * Retained for weekly-rate diagnostics and backward-compatible callers; live
 * semi-weekly settlement uses `calculateFanSettlementChange` (`ticksPerWeek = 2`).
 */
export function calculateWeeklyFanChange(input: WeeklyFanChangeInput): number {
  return calculateFanSettlementChange({
    ...input,
    ticksPerWeek: input.ticksPerWeek ?? 1,
  });
}
