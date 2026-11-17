import { isYouthEnabled, YOUTH_FEATURE_ENV } from './youth-feature';

describe('isYouthEnabled', () => {
  it('defaults to OFF when the variable is absent', () => {
    expect(isYouthEnabled({})).toBe(false);
    expect(isYouthEnabled({ OTHER: 'true' } as Record<string, string>)).toBe(false);
  });

  it.each(['true', 'TRUE', '1', ' True '])('treats %p as ON', (value) => {
    expect(isYouthEnabled({ [YOUTH_FEATURE_ENV]: value })).toBe(true);
  });

  it.each(['false', '0', 'yes', '', '  ', 'on'])('treats %p as OFF', (value) => {
    expect(isYouthEnabled({ [YOUTH_FEATURE_ENV]: value })).toBe(false);
  });
});
