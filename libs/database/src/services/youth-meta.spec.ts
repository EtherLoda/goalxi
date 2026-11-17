import {
  AcademySeasonCounters,
  RATING_POINTS_PER_BREACH,
  buildAcademyWeeklyReport,
  evaluateAcademyRating,
  intakeBoomSize,
  promisePercent,
  ratingFromPoints,
  ratingPointsFromRating,
  rollIntakeBoom,
  sellOnCut,
  sellOnExpirySeason,
} from './youth-meta';

const counters = (over: Partial<AcademySeasonCounters> = {}): AcademySeasonCounters => ({
  promotions: 0,
  starterApps: 0,
  wins: 0,
  breaches: 0,
  ...over,
});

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

describe('academy rating', () => {
  it('maps a star rating to points and back', () => {
    expect(ratingPointsFromRating(3)).toBe(300);
    expect(ratingPointsFromRating(0)).toBe(100);
    expect(ratingPointsFromRating(9)).toBe(500);
    expect(ratingFromPoints(240)).toBe(2);
    expect(ratingFromPoints(250)).toBe(3);
    expect(ratingFromPoints(500)).toBe(5);
  });

  it('adds promotions, starts and wins', () => {
    // 3*20 + 10*1 + 4*5
    const result = evaluateAcademyRating(300, counters({ promotions: 3, starterApps: 10, wins: 4 }));
    expect(result.deltaPoints).toBe(90);
    expect(result.ratingPoints).toBe(390);
    expect(result.rating).toBe(4);
  });

  it('caps the visible move at one star per season', () => {
    const up = evaluateAcademyRating(300, counters({ promotions: 20 }));
    expect(up.deltaPoints).toBe(100);
    expect(up.ratingPoints).toBe(400);
    const down = evaluateAcademyRating(300, counters({ breaches: 10 }));
    expect(down.deltaPoints).toBe(-100);
    expect(down.ratingPoints).toBe(200);
  });

  it('never leaves the 100..500 band', () => {
    expect(evaluateAcademyRating(120, counters({ breaches: 10 })).ratingPoints).toBe(100);
    expect(evaluateAcademyRating(480, counters({ promotions: 20 })).ratingPoints).toBe(500);
  });

  it('penalises a broken promise only through the breach counter', () => {
    expect(RATING_POINTS_PER_BREACH).toBe(-10);
    expect(evaluateAcademyRating(300, counters({ breaches: 2 })).deltaPoints).toBe(-20);
  });

  it('is monotonic in the counters', () => {
    const low = evaluateAcademyRating(300, counters({ wins: 1 })).ratingPoints;
    const high = evaluateAcademyRating(300, counters({ wins: 6 })).ratingPoints;
    expect(high).toBeGreaterThan(low);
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

describe('promise progress', () => {
  it('reads appearances as a percentage', () => {
    expect(promisePercent({ type: 'appearances', target: 10, progress: 5, status: 'open' })).toBe(50);
    expect(promisePercent({ type: 'appearances', target: 4, progress: 9, status: 'open' })).toBe(100);
    expect(promisePercent({ type: 'appearances', target: 0, progress: 9, status: 'open' })).toBe(0);
  });

  it('treats a promotion promise as binary', () => {
    expect(promisePercent({ type: 'promotion', target: 1, progress: 0, status: 'open' })).toBe(0);
    expect(promisePercent({ type: 'promotion', target: 1, progress: 1, status: 'fulfilled' })).toBe(100);
  });
});

describe('weekly report', () => {
  const base = {
    teamName: 'Riverside FC',
    season: 2,
    week: 4,
    reveals: 2,
    promotions: 1,
    rating: 3,
    intakeBoom: false,
  };

  it('writes a Chinese report', () => {
    const { subject, body } = buildAcademyWeeklyReport({
      ...base,
      language: 'zh-CN',
      match: { opponent: 'Hill United', homeGoals: 2, awayGoals: 1 },
      training: [{ name: 'Wei Chen', skill: 'passing', tp: 12.5 }],
      promises: [{ type: 'appearances', target: 10, progress: 4, status: 'open' }],
    });
    expect(subject).toContain('青训周报');
    expect(subject).toContain('S2 W4');
    expect(body).toContain('评级：3 星');
    expect(body).toContain('Hill United 2-1');
    expect(body).toContain('Wei Chen（passing +12.5 TP）');
    expect(body).toContain('新揭示：2 项');
    expect(body).toContain('出场 4/10');
    expect(body).toContain('例行招生');
  });

  it('writes an English report', () => {
    const { subject, body } = buildAcademyWeeklyReport({
      ...base,
      language: 'en',
      match: null,
      training: [],
      promises: [],
      intakeBoom: true,
    });
    expect(subject).toContain('Academy report');
    expect(body).toContain('Rating: 3 stars');
    expect(body).toContain('none scheduled this week');
    expect(body).toContain('no player in a slot');
    expect(body).toContain('bumper year');
  });
});
