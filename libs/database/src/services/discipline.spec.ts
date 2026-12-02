import {
  applyMatchDiscipline,
  isDisciplinaryCardEvent,
} from './discipline';

describe('discipline rules', () => {
  it('leaves state untouched when no cards are received', () => {
    expect(
      applyMatchDiscipline(
        { activeYellowCards: 1, suspendedMatches: 0 },
        { yellowCards: 0, redCards: 0 },
      ),
    ).toEqual({ activeYellowCards: 1, suspendedMatches: 0 });
  });

  it('accumulates 1st and 2nd yellow cards without suspending', () => {
    const afterFirst = applyMatchDiscipline(
      { activeYellowCards: 0, suspendedMatches: 0 },
      { yellowCards: 1, redCards: 0 },
    );
    expect(afterFirst).toEqual({ activeYellowCards: 1, suspendedMatches: 0 });

    const afterSecond = applyMatchDiscipline(afterFirst, {
      yellowCards: 1,
      redCards: 0,
    });
    expect(afterSecond).toEqual({ activeYellowCards: 2, suspendedMatches: 0 });
  });

  it('converts 3 accumulated yellow cards into a 1-match suspension and resets yellows to 0', () => {
    const afterThird = applyMatchDiscipline(
      { activeYellowCards: 2, suspendedMatches: 0 },
      { yellowCards: 1, redCards: 0 },
    );
    expect(afterThird).toEqual({ activeYellowCards: 0, suspendedMatches: 1 });
  });

  it('suspends for 1 match on a direct red card while preserving prior yellow count', () => {
    expect(
      applyMatchDiscipline(
        { activeYellowCards: 1, suspendedMatches: 0 },
        { yellowCards: 0, redCards: 1 },
      ),
    ).toEqual({ activeYellowCards: 1, suspendedMatches: 1 });
  });

  it('suspends for 1 match on 2nd-yellow red card without double-counting the in-match yellow', () => {
    expect(
      applyMatchDiscipline(
        { activeYellowCards: 2, suspendedMatches: 0 },
        { yellowCards: 1, redCards: 1 },
      ),
    ).toEqual({ activeYellowCards: 2, suspendedMatches: 1 });
  });

  it('ignores forced injury exits emitted as red_card with reason=injury_no_sub', () => {
    expect(
      isDisciplinaryCardEvent({
        type: 'red_card',
        data: { reason: 'injury_no_sub' },
      }),
    ).toBeNull();
    expect(isDisciplinaryCardEvent({ type: 'red_card' })).toBe('red');
    expect(isDisciplinaryCardEvent({ type: 'yellow_card' })).toBe('yellow');
    expect(isDisciplinaryCardEvent({ type: 'goal' })).toBeNull();
  });
});
