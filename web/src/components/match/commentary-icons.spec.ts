/**
 * `eventIcon` set-piece routing — a corner is a corner whether or not it
 * went in. Before this, a header from a corner drew the open-play football
 * while the corner that was cleared drew the flag, so the feed split one
 * delivery across two glyphs.
 *
 * The components are values, not markup, so the assertions compare identity.
 */

import {
  CornerIcon,
  FreeKickIcon,
  PenaltyIcon,
  eventIcon,
} from './commentary-icons';

describe('eventIcon set-piece routing', () => {
  it('keeps the flag for a corner that was cleared', () => {
    expect(eventIcon('CORNER', { setPieceType: 'corner', result: 'save' })).toBe(CornerIcon);
  });

  it('draws the flag, not the football, for a corner that was headed in', () => {
    const icon = eventIcon('GOAL', { setPieceType: 'corner', finish: 'header' });
    expect(icon).not.toBe(eventIcon('GOAL', { finish: 'header' }));
    expect(icon).not.toBe(CornerIcon);
  });

  it('routes both free-kick deliveries to the free-kick glyph', () => {
    expect(eventIcon('FREE_KICK', { setPieceType: 'indirect_free_kick' })).toBe(
      FreeKickIcon,
    );
    const direct = eventIcon('GOAL', { setPieceType: 'direct_free_kick' });
    expect(direct).not.toBe(FreeKickIcon);
    expect(direct).not.toBe(eventIcon('GOAL', { finish: 'direct' }));
  });

  it('routes a scored penalty to the spot glyph with an outcome badge', () => {
    const scored = eventIcon('GOAL', { setPieceType: 'penalty', finish: 'direct' });
    expect(scored).not.toBe(PenaltyIcon);
    expect(scored).not.toBe(eventIcon('GOAL', { finish: 'tap_in' }));
  });

  it('leaves a missed penalty on the plain spot glyph', () => {
    expect(eventIcon('PENALTY_MISS', { setPieceType: 'penalty' })).toBe(PenaltyIcon);
  });

  it('leaves open-play goals on the football', () => {
    const open = eventIcon('GOAL', { finish: 'tap_in' });
    expect(open).not.toBe(CornerIcon);
    expect(open).not.toBe(FreeKickIcon);
    expect(open).not.toBe(PenaltyIcon);
  });
});
