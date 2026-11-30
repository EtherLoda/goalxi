import { calculatePlayerWage, floorWageToHundreds } from './finance.constants';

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
