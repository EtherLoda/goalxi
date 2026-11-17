const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));

/**
 * RFC 0002 M3 — academy meta maths. Pure functions only: rating progress,
 * intake bumper years, promises and the weekly report text. No I/O, so the
 * order stays testable without a database.
 */

export const YOUTH_RATING_MIN = 1;
export const YOUTH_RATING_MAX = 5;
export const YOUTH_RATING_POINTS_PER_STAR = 100;
export const YOUTH_RATING_SEASON_CAP = 1;

/** 0.2 stars per promotion, 0.01 per start, 0.05 per win, -0.1 per breach. */
export const RATING_POINTS_PER_PROMOTION = 20;
export const RATING_POINTS_PER_START = 1;
export const RATING_POINTS_PER_WIN = 5;
export const RATING_POINTS_PER_BREACH = -10;

export interface AcademySeasonCounters {
  promotions: number;
  starterApps: number;
  wins: number;
  breaches: number;
}

export interface AcademyRatingResult {
  ratingPoints: number;
  rating: number;
  deltaPoints: number;
}

export function ratingPointsFromRating(rating: number): number {
  return clamp(Math.round(rating), YOUTH_RATING_MIN, YOUTH_RATING_MAX) * YOUTH_RATING_POINTS_PER_STAR;
}

export function ratingFromPoints(points: number): number {
  return clamp(Math.round(points / YOUTH_RATING_POINTS_PER_STAR), YOUTH_RATING_MIN, YOUTH_RATING_MAX);
}

/**
 * Season-end rating update. The raw formula can move more than a star in a
 * dream season; the design caps the visible move at one star per season, so
 * the points delta is clamped to +/-100 before it is added.
 */
export function evaluateAcademyRating(
  ratingPoints: number,
  counters: AcademySeasonCounters,
): AcademyRatingResult {
  const raw =
    counters.promotions * RATING_POINTS_PER_PROMOTION +
    counters.starterApps * RATING_POINTS_PER_START +
    counters.wins * RATING_POINTS_PER_WIN +
    counters.breaches * RATING_POINTS_PER_BREACH;
  const deltaPoints = clamp(raw, -YOUTH_RATING_SEASON_CAP * 100, YOUTH_RATING_SEASON_CAP * 100);
  const next = clamp(
    ratingPoints + deltaPoints,
    YOUTH_RATING_MIN * YOUTH_RATING_POINTS_PER_STAR,
    YOUTH_RATING_MAX * YOUTH_RATING_POINTS_PER_STAR,
  );
  return { ratingPoints: next, rating: ratingFromPoints(next), deltaPoints };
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

export const PROMISE_DEFAULT_APPS = 10;
export const PROMISE_MIN_APPS = 5;

export interface PromiseView {
  type: 'appearances' | 'promotion';
  target: number;
  progress: number;
  status: 'open' | 'fulfilled' | 'broken' | 'cancelled';
}

export function promisePercent(promise: PromiseView): number {
  if (promise.type === 'promotion') return promise.status === 'fulfilled' ? 100 : 0;
  if (promise.target <= 0) return 0;
  return Math.min(100, Math.round((promise.progress / promise.target) * 100));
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
  promotions: number;
  promises: PromiseView[];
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
    lines.push('本周晋升：' + input.promotions + ' 人');
    if (input.promises.length > 0) {
      lines.push(
        '承诺：' +
          input.promises
            .map((p) =>
              p.type === 'appearances'
                ? '出场 ' + p.progress + '/' + p.target
                : '晋升 ' + (p.status === 'fulfilled' ? '已兑现' : '进行中'),
            )
            .join('、'),
      );
    }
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
  lines.push('Promotions: ' + input.promotions);
  if (input.promises.length > 0) {
    lines.push(
      'Promises: ' +
        input.promises
          .map((p) =>
            p.type === 'appearances'
              ? 'appearances ' + p.progress + '/' + p.target
              : 'promotion ' + (p.status === 'fulfilled' ? 'fulfilled' : 'in progress'),
          )
          .join(', '),
    );
  }
  lines.push(input.intakeBoom ? 'Intake: bumper year — worth a close look.' : 'Intake: a normal year.');
  return { subject: 'Academy report · S' + input.season + ' W' + input.week, body: lines.join('\n') };
}
