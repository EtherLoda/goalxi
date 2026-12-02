import {
  conditionDots,
  conditionLabel,
  conditionLevel,
  conditionToneClass,
  formTier,
  formToneClass,
  staminaTier,
  staminaToneClass,
} from './condition-tone';

describe('unified 1-8 condition tiers', () => {
  it('maps 1..8 integers directly to SKILL_TIERS[1..8] labels in zh and en', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8].map((v) => conditionLabel(v, 'zh'))).toEqual([
      '糟糕',
      '差劲',
      '欠佳',
      '一般',
      '合格',
      '良好',
      '稳健',
      '优秀',
    ]);
    expect([1, 2, 3, 4, 5, 6, 7, 8].map((v) => conditionLabel(v, 'en'))).toEqual([
      'Terrible',
      'Poor',
      'Weak',
      'Average',
      'Passable',
      'Good',
      'Solid',
      'Excellent',
    ]);
  });

  it('rounds decimal squad averages and clamps out-of-range values into 1..8', () => {
    expect(conditionLevel(0)).toBe(1);
    expect(conditionLevel(-2)).toBe(1);
    expect(conditionLevel(4.4)).toBe(4);
    expect(conditionLevel(4.6)).toBe(5);
    expect(conditionLevel(9.9)).toBe(8);
    expect(conditionLevel(NaN)).toBe(4);
  });

  it.each([
    [1, 'bad'],
    [2, 'bad'],
    [3, 'poor'],
    [4, 'steady'],
    [5, 'steady'],
    [6, 'good'],
    [7, 'good'],
    [8, 'excellent'],
  ] as const)('level %s maps to tone band %s', (level, expected) => {
    expect(staminaTier(level)).toBe(expected);
    expect(formTier(level)).toBe(expected);
  });

  it('uses five distinct colour classes across 1..8', () => {
    const colours = new Set([1, 2, 3, 4, 5, 6, 7, 8].map((v) => conditionToneClass(v)));
    expect(colours.size).toBe(5);
    expect(staminaToneClass(4)).toBe('text-on-surface-variant');
    expect(formToneClass(5)).toBe('text-on-surface-variant');
  });

  it('scales 1..8 levels onto 1..5 compact dots monotonically', () => {
    const dots = [1, 2, 3, 4, 5, 6, 7, 8].map((v) => conditionDots(v));
    expect(dots[0]).toBe(1);
    expect(dots[7]).toBe(5);
    for (let i = 1; i < dots.length; i++) {
      expect(dots[i]).toBeGreaterThanOrEqual(dots[i - 1]);
    }
  });
});
