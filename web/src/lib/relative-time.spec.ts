import { relativeTimeFrom } from './relative-time';

const NOW = new Date('2026-11-01T12:00:00Z');

describe('relativeTimeFrom', () => {
  it('keeps sub-hour gaps in minutes', () => {
    expect(relativeTimeFrom('2026-11-01T11:15:00Z', NOW, 'en-GB')).toBe(
      '45 minutes ago',
    );
  });

  it('switches to hours under a day', () => {
    expect(relativeTimeFrom('2026-11-01T06:00:00Z', NOW, 'en-GB')).toBe(
      '6 hours ago',
    );
  });

  it('switches to days under a month', () => {
    expect(relativeTimeFrom('2026-10-28T12:00:00Z', NOW, 'en-GB')).toBe(
      '4 days ago',
    );
  });

  it('prints a date once the gap is a month or more', () => {
    expect(relativeTimeFrom('2026-08-01T12:00:00Z', NOW, 'en-GB')).toBe(
      '1 Aug',
    );
  });

  it('localises the wording', () => {
    expect(relativeTimeFrom('2026-10-28T12:00:00Z', NOW, 'zh-CN')).toBe(
      '4天前',
    );
  });

  it('falls back to an empty string for junk input', () => {
    expect(relativeTimeFrom('not-a-date', NOW, 'en-GB')).toBe('');
  });
});
