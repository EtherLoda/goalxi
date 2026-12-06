import {
  applyMotherClubWageDiscount,
  calculatePlayerWage,
  calculatePlayerWageFromSkills,
  floorWageToHundreds,
  MOTHER_CLUB_WAGE_DISCOUNT,
} from './finance.constants';

const OUTFIELD_KEYS = [
  'pace',
  'strength',
  'finishing',
  'passing',
  'dribbling',
  'defending',
  'positioning',
  'composure',
  'freeKicks',
  'penalties',
];

describe('floorWageToHundreds', () => {
  it('rounds down, never up', () => {
    // The reference case: 5,475 is quoted as 5,400.
    expect(floorWageToHundreds(5475)).toBe(5400);
    expect(floorWageToHundreds(5499.9)).toBe(5400);
    expect(floorWageToHundreds(5400)).toBe(5400);
    expect(floorWageToHundreds(5500)).toBe(5500);
  });
});

describe('calculatePlayerWage', () => {
  it('always quotes a whole-hundred wage', () => {
    for (const skill of [8, 12, 16, 18]) {
      const wage = calculatePlayerWage(
        OUTFIELD_KEYS.map(() => skill),
        OUTFIELD_KEYS,
      );
      expect(wage % 100).toBe(0);
      expect(wage).toBeGreaterThanOrEqual(2000);
    }
  });

  it('keeps peak positional wages (3x18 + rest 14) balanced within 1.35x across CB, CM, ST, Winger and GK', () => {
    const calc = (entries: Record<string, number>) =>
      calculatePlayerWage(Object.values(entries), Object.keys(entries));

    const cb = calc({ defending: 18, strength: 18, positioning: 18, pace: 14, composure: 14, passing: 14, finishing: 14, dribbling: 14 });
    const cm = calc({ passing: 18, dribbling: 18, positioning: 18, composure: 14, defending: 14, strength: 14, finishing: 14, pace: 14 });
    const st = calc({ finishing: 18, pace: 18, positioning: 18, dribbling: 14, strength: 14, composure: 14, passing: 14, defending: 14 });
    const winger = calc({ pace: 18, dribbling: 18, finishing: 18, passing: 14, strength: 14, positioning: 14, defending: 14, composure: 14 });
    const gk = calc({ gk_reflexes: 18, gk_handling: 18, gk_aerial: 18, gk_positioning: 14, composure: 14, pace: 14, strength: 14 });

    const all = [cb, cm, st, winger, gk];
    const min = Math.min(...all);
    const max = Math.max(...all);
    expect(max / min).toBeLessThan(1.35);
    expect(min).toBeGreaterThan(130_000);
    expect(max).toBeLessThan(200_000);
  });
});

describe('calculatePlayerWageFromSkills', () => {
  it('returns minimum wage 2000 for low-skill outfield players', () => {
    const wage = calculatePlayerWageFromSkills(
      {
        physical: { pace: 3, strength: 4 },
        technical: { passing: 5, defending: 3, dribbling: 3, finishing: 4 },
        mental: { composure: 3, positioning: 5 },
        setPieces: { freeKicks: 5, penalties: 3 },
      },
      false,
    );
    expect(wage).toBe(2000);
  });

  it('computes skill-proportional wage for stronger outfield players', () => {
    const wage = calculatePlayerWageFromSkills(
      {
        physical: { pace: 11, strength: 9 },
        technical: { passing: 7, defending: 10, dribbling: 4, finishing: 6 },
        mental: { composure: 8, positioning: 12 },
        setPieces: { freeKicks: 6, penalties: 4 },
      },
      false,
    );
    expect(wage).toBe(12500);
  });

  it('uses GK weights including gk_positioning for goalkeepers', () => {
    const skills = {
      physical: { pace: 6, strength: 8 },
      technical: { reflexes: 14, handling: 13, aerial: 12 },
      mental: { composure: 10, positioning: 14 },
      setPieces: { freeKicks: 3, penalties: 3 },
    };
    const expected = calculatePlayerWage(
      [6, 8, 14, 13, 12, 14, 10, 3, 3],
      [
        'pace',
        'strength',
        'gk_reflexes',
        'gk_handling',
        'gk_aerial',
        'gk_positioning',
        'composure',
        'freeKicks',
        'penalties',
      ],
    );
    expect(calculatePlayerWageFromSkills(skills, true)).toBe(expected);
    expect(calculatePlayerWageFromSkills(skills)).toBe(expected);
  });

  it('falls back to 2000 for null or empty skills', () => {
    expect(calculatePlayerWageFromSkills(null, false)).toBe(2000);
    expect(calculatePlayerWageFromSkills({}, false)).toBe(2000);
  });

  it('applies fixed -10% mother-club discount while preserving 2000 floor and whole-hundred rounding', () => {
    expect(MOTHER_CLUB_WAGE_DISCOUNT).toBe(0.1);
    expect(applyMotherClubWageDiscount(12500, false)).toBe(12500);
    expect(applyMotherClubWageDiscount(12500, true)).toBe(11200);
    expect(applyMotherClubWageDiscount(100000, true)).toBe(90000);
    expect(applyMotherClubWageDiscount(2100, true)).toBe(2000);
    expect(applyMotherClubWageDiscount(2000, true)).toBe(2000);

    const skills = {
      physical: { pace: 11, strength: 9 },
      technical: { passing: 7, defending: 10, dribbling: 4, finishing: 6 },
      mental: { composure: 8, positioning: 12 },
      setPieces: { freeKicks: 6, penalties: 4 },
    };
    expect(calculatePlayerWageFromSkills(skills, false)).toBe(12500);
    expect(
      calculatePlayerWageFromSkills(skills, false, { isMotherClub: false }),
    ).toBe(12500);
    expect(
      calculatePlayerWageFromSkills(skills, false, { isMotherClub: true }),
    ).toBe(11200);
  });
});
