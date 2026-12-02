import { coachLevelColorClass, coachLevelLabel } from './coach-level';

describe('coachLevelLabel', () => {
  it('maps engine levels 1-5 to Lv1-Lv5', () => {
    expect(coachLevelLabel(5)).toBe('Lv5');
    expect(coachLevelLabel(4)).toBe('Lv4');
    expect(coachLevelLabel(3)).toBe('Lv3');
    expect(coachLevelLabel(2)).toBe('Lv2');
    expect(coachLevelLabel(1)).toBe('Lv1');
  });

  it('falls back to Lv1 for out-of-range levels (defensive)', () => {
    expect(coachLevelLabel(0)).toBe('Lv1');
    expect(coachLevelLabel(6)).toBe('Lv1');
    expect(coachLevelLabel(-1)).toBe('Lv1');
    expect(coachLevelLabel(99)).toBe('Lv1');
  });
});

describe('coachLevelColorClass', () => {
  it('returns the colour matching the level', () => {
    expect(coachLevelColorClass(5)).toBe('text-orange-400');
    expect(coachLevelColorClass(4)).toBe('text-purple-400');
    expect(coachLevelColorClass(3)).toBe('text-blue-400');
    expect(coachLevelColorClass(2)).toBe('text-green-400');
    expect(coachLevelColorClass(1)).toBe('text-on-surface');
  });

  it('falls back to the Lv1 colour for out-of-range levels', () => {
    expect(coachLevelColorClass(0)).toBe('text-on-surface');
    expect(coachLevelColorClass(99)).toBe('text-on-surface');
  });
});
