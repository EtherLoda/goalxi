const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));

/**
 * RFC 0002 M3 — academy meta maths. Pure functions only: the weekly rating,
 * intake bumper years and the weekly report text. No I/O, so the
 * order stays testable without a database.
 */

/* ------------------------------------------------------------------ */
/* Academy rating (2026-11-23 rework: weekly, threshold based)          */
/* ------------------------------------------------------------------ */

export const YOUTH_RATING_MIN = 1;
export const YOUTH_RATING_MAX = 5;

/** Points needed for each star: ★1 0, ★2 50, ★3 150, ★4 300, ★5 500. */
export const YOUTH_RATING_THRESHOLDS: Readonly<Record<number, number>> = Object.freeze({
  1: 0,
  2: 50,
  3: 150,
  4: 300,
  5: 500,
});

/**
 * Hard ceiling on stored points. Above the ★5 line so a five-star academy
 * has a cushion against the weekly decay instead of dropping a star the
 * first quiet week.
 */
export const YOUTH_RATING_POINTS_MAX = 600;

/** Every academy loses this many points each weekly tick. */
export const RATING_DECAY_PER_WEEK = 3;
/** A youth-match win. Losses cost nothing (decision 2026-11-23). */
export const RATING_POINTS_PER_WIN = 5;
/** One senior appearance by an academy graduate... */
export const RATING_POINTS_PER_SENIOR_APP = 1;
/** ...capped per week so a graduate-heavy first team cannot lock ★5. */
export const RATING_SENIOR_APPS_WEEKLY_CAP = 5;

/**
 * Promotion bonus by the graduate's 0-20 potential level (P9,
 * docs/design/potential-level-plan.md §6.2). `[minLevel, points]`,
 * descending; level 10 and below earns nothing so a manager cannot farm
 * rating by promoting low-potential players in bulk.
 */
export const PROMOTION_POINTS_BY_LEVEL: ReadonlyArray<readonly [number, number]> =
  Object.freeze([
    [19, 50],
    [17, 35],
    [15, 25],
    [13, 15],
    [11, 5],
  ]);
/** Extra 0-10 points for the ability he already has when promoted. */
export const RATING_PROMOTION_ABILITY_MAX = 10;

/** Potential share of the promotion bonus; 0 at level 10 and below. */
export function promotionPotentialPoints(potentialLevel: number): number {
  for (const [minLevel, points] of PROMOTION_POINTS_BY_LEVEL) {
    if (potentialLevel >= minLevel) return points;
  }
  return 0;
}

export function clampRatingPoints(points: number): number {
  return Math.round(clamp(points, 0, YOUTH_RATING_POINTS_MAX));
}

/** Highest star whose threshold the points have reached. */
export function ratingFromPoints(points: number): number {
  const value = clampRatingPoints(points);
  for (let star = YOUTH_RATING_MAX; star > YOUTH_RATING_MIN; star -= 1) {
    if (value >= YOUTH_RATING_THRESHOLDS[star]) return star;
  }
  return YOUTH_RATING_MIN;
}

/** Progress bar inputs for the UI: this star's floor and the next star's line. */
export function ratingProgress(points: number): { floor: number; next: number | null } {
  const star = ratingFromPoints(points);
  return {
    floor: YOUTH_RATING_THRESHOLDS[star],
    next: star >= YOUTH_RATING_MAX ? null : YOUTH_RATING_THRESHOLDS[star + 1],
  };
}

/** Roster capacity per star (unchanged rule: ★4 18, ★5 20, else 16). */
export function academyCapacity(rating: number): number {
  return rating >= 5 ? 20 : rating >= 4 ? 18 : 16;
}

export interface WeeklyRatingInput {
  /** Youth-match wins this tick (0 or 1: one match a week). */
  wins: number;
  /** Senior appearances by graduates since the last tick (capped here). */
  seniorApps: number;
}

export interface AcademyRatingResult {
  ratingPoints: number;
  rating: number;
  deltaPoints: number;
}

/** Weekly tick: -3 decay, +5 per win, +1 per graduate senior appearance (max 5). */
export function weeklyRatingDelta(input: WeeklyRatingInput): number {
  const apps = Math.min(
    RATING_SENIOR_APPS_WEEKLY_CAP,
    Math.max(0, Math.floor(input.seniorApps)),
  );
  return (
    -RATING_DECAY_PER_WEEK +
    Math.max(0, input.wins) * RATING_POINTS_PER_WIN +
    apps * RATING_POINTS_PER_SENIOR_APP
  );
}

export function applyRatingDelta(ratingPoints: number, delta: number): AcademyRatingResult {
  const next = clampRatingPoints(ratingPoints + delta);
  return { ratingPoints: next, rating: ratingFromPoints(next), deltaPoints: next - ratingPoints };
}

/**
 * Promotion bonus, paid once at promotion: the potential-level points plus
 * up to 10 for current ability. `currentAbility` is on the PA scale (top-4
 * current skills / 20 × 100).
 *
 * A graduate whose potential earns nothing (level ≤ 10) earns nothing at
 * all — otherwise the ability bonus alone would still reward bulk
 * promotion of weak players.
 */
export function promotionRatingPoints(potentialLevel: number, currentAbility: number): number {
  const potential = promotionPotentialPoints(potentialLevel);
  if (potential === 0) return 0;
  const ability = Math.round(
    clamp(currentAbility, 0, 100) / 100 * RATING_PROMOTION_ABILITY_MAX,
  );
  return potential + ability;
}

export const YOUTH_INTAKE_BOOM_CHANCE = 0.05;

export function rollIntakeBoom(random: () => number = Math.random): boolean {
  return random() < YOUTH_INTAKE_BOOM_CHANCE;
}

/** A bumper year adds 2 or 3 elite candidates on top of the normal pool. */
export function intakeBoomSize(random: () => number = Math.random): number {
  return random() < 0.5 ? 2 : 3;
}

export const YOUTH_SELL_ON_PCT = 15;
export const YOUTH_SELL_ON_SEASONS = 3;

export function sellOnExpirySeason(season: number): number {
  return season + YOUTH_SELL_ON_SEASONS;
}

export function sellOnCut(amount: number, pct = YOUTH_SELL_ON_PCT): number {
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  return Math.max(0, Math.round((amount * pct) / 100));
}

export interface WeeklyReportMatch {
  opponent: string;
  homeGoals: number;
  awayGoals: number;
}

export interface WeeklyReportTraining {
  name: string;
  skill: string;
  tp: number;
}

export interface AcademyWeeklyReportInput {
  teamName: string;
  season: number;
  week: number;
  language: string;
  match: WeeklyReportMatch | null;
  training: WeeklyReportTraining[];
  reveals: number;
  intakeBoom: boolean;
  rating: number;
}

export function buildAcademyWeeklyReport(input: AcademyWeeklyReportInput): {
  subject: string;
  body: string;
} {
  const zh = (input.language || 'en').toLowerCase().startsWith('zh');
  const lines: string[] = [];
  if (zh) {
    lines.push('学院周报 · S' + input.season + ' W' + input.week);
    lines.push('评级：' + input.rating + ' 星');
    if (input.match) {
      lines.push(
        '青训赛：' +
          input.match.opponent +
          ' ' +
          input.match.homeGoals +
          '-' +
          input.match.awayGoals,
      );
    } else {
      lines.push('青训赛：本周没有安排');
    }
    if (input.training.length === 0) {
      lines.push('训练：本周没有球员进入名额');
    } else {
      lines.push(
        '训练：' +
          input.training.map((t) => t.name + '（' + t.skill + ' +' + t.tp.toFixed(1) + ' TP）').join('、'),
      );
    }
    lines.push('新揭示：' + input.reveals + ' 项');
    lines.push(input.intakeBoom ? '本周招生：招生大年，值得认真看。' : '本周招生：例行招生。');
    return { subject: '青训周报 · S' + input.season + ' W' + input.week, body: lines.join('\n') };
  }
  lines.push('Academy report · S' + input.season + ' W' + input.week);
  lines.push('Rating: ' + input.rating + ' stars');
  if (input.match) {
    lines.push(
      'Youth match: ' + input.match.opponent + ' ' + input.match.homeGoals + '-' + input.match.awayGoals,
    );
  } else {
    lines.push('Youth match: none scheduled this week');
  }
  if (input.training.length === 0) {
    lines.push('Training: no player in a slot this week');
  } else {
    lines.push(
      'Training: ' +
        input.training.map((t) => t.name + ' (' + t.skill + ' +' + t.tp.toFixed(1) + ' TP)').join(', '),
    );
  }
  lines.push('New reveals: ' + input.reveals);
  lines.push(input.intakeBoom ? 'Intake: bumper year — worth a close look.' : 'Intake: a normal year.');
  return { subject: 'Academy report · S' + input.season + ' W' + input.week, body: lines.join('\n') };
}
