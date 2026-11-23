import {
  applyRatingDelta,
  buildAcademyWeeklyReport,
  intakeBoomSize,
  promotionRatingPoints,
  ratingFromPoints,
  ratingProgress,
  rollIntakeBoom,
  sellOnCut,
  sellOnExpirySeason,
  weeklyRatingDelta,
} from './youth-meta';


function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('academy rating (2026-11-23 rework)', () => {
  it('maps points to stars by threshold', () => {
    expect(ratingFromPoints(0)).toBe(1);
    expect(ratingFromPoints(49)).toBe(1);
    expect(ratingFromPoints(50)).toBe(2);
    expect(ratingFromPoints(149)).toBe(2);
    expect(ratingFromPoints(150)).toBe(3);
    expect(ratingFromPoints(300)).toBe(4);
    expect(ratingFromPoints(500)).toBe(5);
    expect(ratingFromPoints(9999)).toBe(5);
  });

  it('reports the progress window', () => {
    expect(ratingProgress(70)).toEqual({ floor: 50, next: 150 });
    expect(ratingProgress(550)).toEqual({ floor: 500, next: null });
  });

  it('decays 3 a week, adds 5 per win, no loss penalty', () => {
    expect(weeklyRatingDelta({ wins: 0, seniorApps: 0 })).toBe(-3);
    expect(weeklyRatingDelta({ wins: 1, seniorApps: 0 })).toBe(2);
  });

  it('caps graduate senior appearances at 5 a week', () => {
    expect(weeklyRatingDelta({ wins: 0, seniorApps: 3 })).toBe(0);
    expect(weeklyRatingDelta({ wins: 0, seniorApps: 12 })).toBe(2);
  });

  it('never goes below 0 or above the ceiling', () => {
    expect(applyRatingDelta(2, -3)).toEqual({ ratingPoints: 0, rating: 1, deltaPoints: -2 });
    expect(applyRatingDelta(598, 50).ratingPoints).toBe(600);
  });

  it('pays by potential level, two levels per step', () => {
    expect(promotionRatingPoints(11, 0)).toBe(5);
    expect(promotionRatingPoints(12, 0)).toBe(5);
    expect(promotionRatingPoints(13, 0)).toBe(15);
    expect(promotionRatingPoints(15, 0)).toBe(25);
    expect(promotionRatingPoints(17, 0)).toBe(35);
    expect(promotionRatingPoints(19, 0)).toBe(50);
    expect(promotionRatingPoints(20, 0)).toBe(50);
  });

  it('adds up to 10 for current ability', () => {
    expect(promotionRatingPoints(13, 50)).toBe(20);
    expect(promotionRatingPoints(19, 100)).toBe(60);
  });

  it('pays nothing at level 10 or below, ability included (anti-farming)', () => {
    expect(promotionRatingPoints(10, 100)).toBe(0);
    expect(promotionRatingPoints(0, 100)).toBe(0);
  });
});

describe('intake bumper year', () => {
  it('triggers below the 5% threshold', () => {
    expect(rollIntakeBoom(() => 0.04)).toBe(true);
    expect(rollIntakeBoom(() => 0.05)).toBe(false);
  });

  it('lands near 5% over a long run', () => {
    const random = mulberry32(7);
    let hits = 0;
    for (let i = 0; i < 20000; i += 1) if (rollIntakeBoom(random)) hits += 1;
    const rate = hits / 20000;
    expect(rate).toBeGreaterThan(0.035);
    expect(rate).toBeLessThan(0.065);
  });

  it('adds two or three elite candidates', () => {
    expect(intakeBoomSize(() => 0.4)).toBe(2);
    expect(intakeBoomSize(() => 0.6)).toBe(3);
  });
});

describe('sell-on clause', () => {
  it('expires three seasons after the sale', () => {
    expect(sellOnExpirySeason(2)).toBe(5);
  });

  it('takes 15% and rounds to whole cash', () => {
    expect(sellOnCut(1_000_000)).toBe(150_000);
    expect(sellOnCut(333)).toBe(50);
    expect(sellOnCut(0)).toBe(0);
    expect(sellOnCut(Number.NaN)).toBe(0);
    expect(sellOnCut(1000, 20)).toBe(200);
  });
});

describe('weekly report', () => {
  const base = {
    teamName: 'Riverside FC',
    season: 2,
    week: 4,
    reveals: 2,
    rating: 3,
    intakeBoom: false,
  };

  it('writes a Chinese report', () => {
    const { subject, body } = buildAcademyWeeklyReport({
      ...base,
      language: 'zh-CN',
      match: { opponent: 'Hill United', homeGoals: 2, awayGoals: 1 },
      training: [{ name: 'Wei Chen', skill: 'passing', tp: 12.5 }],
    });
    expect(subject).toContain('青训周报');
    expect(subject).toContain('S2 W4');
    expect(body).toContain('评级：3 星');
    expect(body).toContain('Hill United 2-1');
    expect(body).toContain('Wei Chen（passing +12.5 TP）');
    expect(body).toContain('新揭示：2 项');
    expect(body).toContain('例行招生');
  });

  it('writes an English report', () => {
    const { subject, body } = buildAcademyWeeklyReport({
      ...base,
      language: 'en',
      match: null,
      training: [],
      intakeBoom: true,
    });
    expect(subject).toContain('Academy report');
    expect(body).toContain('Rating: 3 stars');
    expect(body).toContain('none scheduled this week');
    expect(body).toContain('no player in a slot');
    expect(body).toContain('bumper year');
  });
});
