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
});
