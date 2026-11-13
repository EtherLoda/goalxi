import { formTier, formToneClass, staminaTier, staminaToneClass } from './condition-tone';

describe('five-band condition tiers', () => {
  it.each([
    [0, 'bad'],
    [2.39, 'bad'],
    [2.4, 'poor'],
    [2.99, 'poor'],
    [3.0, 'steady'],
    [3.89, 'steady'],
    [3.9, 'good'],
    [4.59, 'good'],
    [4.6, 'excellent'],
    [5.99, 'excellent'],
  ] as const)('staminaTier(%s) is %s', (value, expected) => {
    expect(staminaTier(value)).toBe(expected);
  });

  it('puts form 3.0 in the middle band instead of poor', () => {
    expect(formTier(3.0)).toBe('steady');
    expect(formTier(2.99)).toBe('poor');
  });

  it('gives form the same five distinct bands', () => {
    const colours = new Set([
      formToneClass(4.8),
      formToneClass(4.0),
      formToneClass(3.0),
      formToneClass(2.5),
      formToneClass(1.0),
    ]);
    expect(colours.size).toBe(5);
  });

  it('keeps the middle band neutral for both stats', () => {
    expect(staminaToneClass(3.0)).toBe('text-on-surface-variant');
    expect(formToneClass(3.0)).toBe('text-on-surface-variant');
  });

  it('uses five distinct colours for stamina', () => {
    const colours = new Set([
      staminaToneClass(4.8),
      staminaToneClass(4.0),
      staminaToneClass(3.0),
      staminaToneClass(2.5),
      staminaToneClass(1.0),
    ]);
    expect(colours.size).toBe(5);
  });
});
