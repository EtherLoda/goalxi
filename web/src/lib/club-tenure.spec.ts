import { DAYS_PER_SEASON, splitClubTenure } from './club-tenure';

describe('splitClubTenure', () => {
  it('handles zero, negative, and non-finite inputs safely', () => {
    expect(splitClubTenure(0)).toEqual({ seasons: 0, days: 0, totalDays: 0 });
    expect(splitClubTenure(-5)).toEqual({ seasons: 0, days: 0, totalDays: 0 });
    expect(splitClubTenure(Number.NaN)).toEqual({ seasons: 0, days: 0, totalDays: 0 });
  });

  it('keeps durations under one season in days only', () => {
    expect(splitClubTenure(15)).toEqual({ seasons: 0, days: 15, totalDays: 15 });
    expect(splitClubTenure(DAYS_PER_SEASON - 1)).toEqual({
      seasons: 0,
      days: 76,
      totalDays: 76,
    });
  });

  it('splits durations of one or more seasons into seasons and leftover days', () => {
    expect(splitClubTenure(DAYS_PER_SEASON)).toEqual({
      seasons: 1,
      days: 0,
      totalDays: 77,
    });
    expect(splitClubTenure(168)).toEqual({
      seasons: 2,
      days: 14,
      totalDays: 168,
    });
  });
});
