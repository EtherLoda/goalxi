import { commentaryTooltipKeys } from './commentary-tooltip';

describe('commentaryTooltipKeys', () => {
  it('names a corner that was headed in as corner · header · goal', () => {
    expect(
      commentaryTooltipKeys({
        typeName: 'goal',
        data: { setPieceType: 'corner', finish: 'header', result: 'goal' },
      }),
    ).toEqual(['label.corner', 'finishNoun.header', 'outcome.goal']);
  });

  it('drops the finish for a corner that was cleared', () => {
    expect(
      commentaryTooltipKeys({
        typeName: 'corner',
        data: { setPieceType: 'corner', result: 'save' },
      }),
    ).toEqual(['label.corner', 'outcome.save']);
  });

  it('reads the shot out of the persisted sequence payload', () => {
    expect(
      commentaryTooltipKeys({
        typeName: 'save',
        data: {
          lane: 'center',
          sequence: { shot: { shotType: 'REBOUND' } },
        },
      }),
    ).toEqual(['lane.center', 'shotType.rebound', 'outcome.save']);
  });

  it('maps the legacy numeric shot type to its word', () => {
    expect(
      commentaryTooltipKeys({
        typeName: 'goal',
        data: { lane: 'left', shot: { shotType: '4' } },
      }),
    ).toEqual(['lane.left', 'shotType.long_shot', 'outcome.goal']);
  });

  it('names a penalty miss without a finish', () => {
    expect(
      commentaryTooltipKeys({
        typeName: 'penalty_miss',
        data: { setPieceType: 'penalty', result: 'miss' },
      }),
    ).toEqual(['label.penalty', 'outcome.miss']);
  });

  it('names an interception as a turnover, not a shot off target', () => {
    // Turnovers carry a lane for the duel that ended the move, but nothing
    // was struck at goal — the row is a tackle, not a miss.
    expect(
      commentaryTooltipKeys({
        typeName: 'turnover',
        data: { lane: 'center', via: 'intercept', playerName: 'Kang Gue-sung' },
      }),
    ).toEqual(['label.turnover']);
  });

  it('falls back to the event label for cards and substitutions', () => {
    expect(commentaryTooltipKeys({ typeName: 'yellow_card' })).toEqual(['label.yellow_card']);
    expect(commentaryTooltipKeys({ typeName: 'substitution' })).toEqual([
      'label.substitution',
    ]);
  });

  it('returns nothing for a type it has no label for', () => {
    expect(commentaryTooltipKeys({ typeName: 'snapshot' })).toEqual([]);
    expect(commentaryTooltipKeys({ typeName: 'something_new' })).toEqual([]);
  });
});
