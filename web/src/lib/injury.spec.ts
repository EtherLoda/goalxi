import { injurySeverityOf } from './injury';

describe('injurySeverityOf', () => {
  it('reads the tier from the simulator payload', () => {
    expect(injurySeverityOf({ injuryData: { severity: 'mild' } })).toBe('mild');
    expect(injurySeverityOf({ injuryData: { severity: 'severe' } })).toBe(
      'severe',
    );
  });

  it('falls back to the flat field older rows carried', () => {
    expect(injurySeverityOf({ severity: 'mild' })).toBe('mild');
    expect(injurySeverityOf({ severity: 'severe' })).toBe('severe');
  });

  it('folds the retired three-tier vocabulary', () => {
    // 'minor' was the play-on tier before the 2026-08-06 merge, and
    // 'moderate' was folded into 'severe'.
    expect(injurySeverityOf({ injuryData: { severity: 'minor' } })).toBe('mild');
    expect(injurySeverityOf({ injuryData: { severity: 'moderate' } })).toBe(
      'severe',
    );
  });

  it('prefers the nested field when both are present', () => {
    expect(
      injurySeverityOf({ severity: 'severe', injuryData: { severity: 'mild' } }),
    ).toBe('mild');
  });

  it('returns null for anything it cannot classify', () => {
    expect(injurySeverityOf(null)).toBeNull();
    expect(injurySeverityOf(undefined)).toBeNull();
    expect(injurySeverityOf({})).toBeNull();
    expect(injurySeverityOf({ injuryData: {} })).toBeNull();
    expect(injurySeverityOf({ severity: 2 })).toBeNull();
    expect(injurySeverityOf({ injuryData: { severity: 'unknown' } })).toBeNull();
  });
});
