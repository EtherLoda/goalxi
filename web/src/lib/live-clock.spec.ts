import { computeCurrentInGameMinute, type LiveClockMatch } from './live-clock';

const KICKOFF = '2026-10-31T06:00:00.000Z';
const at = (minuteOffset: number) =>
  new Date(KICKOFF).getTime() + minuteOffset * 60_000;

const plain: LiveClockMatch = { scheduledAt: KICKOFF };

describe('computeCurrentInGameMinute', () => {
  it('sits on zero before kickoff', () => {
    expect(computeCurrentInGameMinute(plain, at(-5))).toBe(0);
  });

  it('counts first-half minutes one for one', () => {
    expect(computeCurrentInGameMinute(plain, at(0))).toBe(0);
    expect(computeCurrentInGameMinute(plain, at(1))).toBe(1);
    expect(computeCurrentInGameMinute(plain, at(32))).toBe(32);
  });

  it('keeps ticking through first-half injury time', () => {
    const match = { ...plain, firstHalfInjuryTime: 3 };
    expect(computeCurrentInGameMinute(match, at(46))).toBe(46);
    expect(computeCurrentInGameMinute(match, at(48))).toBe(48);
  });

  it('freezes on the whistle through the break', () => {
    const match = { ...plain, firstHalfInjuryTime: 3 };
    expect(computeCurrentInGameMinute(match, at(50))).toBe(48);
    expect(computeCurrentInGameMinute(match, at(59))).toBe(48);
  });

  it('rejoins the second half at minute 46, fifteen minutes behind the wall clock', () => {
    expect(computeCurrentInGameMinute(plain, at(60))).toBe(46);
    expect(computeCurrentInGameMinute(plain, at(61))).toBe(46);
    expect(computeCurrentInGameMinute(plain, at(75))).toBe(60);
  });

  it('freezes at full time for a match without extra time', () => {
    const match = { ...plain, secondHalfInjuryTime: 2 };
    expect(computeCurrentInGameMinute(match, at(120))).toBe(92);
    expect(computeCurrentInGameMinute(match, at(180))).toBe(92);
  });

  it('returns 0 for an unparsable kickoff', () => {
    expect(computeCurrentInGameMinute({ scheduledAt: 'not-a-date' }, at(20))).toBe(0);
  });
});
