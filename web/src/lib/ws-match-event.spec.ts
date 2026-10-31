import { mapWsEventToApiEvent } from './ws-match-event';

const base = {
  matchId: 'match-1',
  minute: 12,
  type: 'goal',
  teamId: 'team-a',
};

describe('mapWsEventToApiEvent', () => {
  it('forwards the classification tuple the highlights rail depends on', () => {
    const event = mapWsEventToApiEvent({
      ...base,
      id: 'evt-1',
      eventClassId: 3,
      outcomeId: 1,
      outcomeCode: 'GOAL',
    });

    expect(event.eventClassId).toBe(3);
    expect(event.outcomeId).toBe(1);
    expect(event.outcomeCode).toBe('GOAL');
  });

  it('keeps unknown classification as null instead of dropping the keys', () => {
    const event = mapWsEventToApiEvent({ ...base });
    expect(event).toHaveProperty('eventClassId', null);
    expect(event).toHaveProperty('outcomeId', null);
  });

  it('coerces the string ids the gateway sends', () => {
    const event = mapWsEventToApiEvent({
      ...base,
      playerId: '42',
      relatedPlayerId: '43',
    });
    expect(event.playerId).toBe(42);
    expect(event.relatedPlayerId).toBe(43);
  });

  it('treats a non-numeric player id as "no player"', () => {
    const event = mapWsEventToApiEvent({ ...base, playerId: 'not-a-number' });
    expect(event.playerId).toBeUndefined();
  });

  it('synthesises an id when the payload has none, so rows stay keyable', () => {
    const event = mapWsEventToApiEvent({ ...base, playerId: '7' });
    expect(event.id).toBe('goal-12-7-team-a');
  });
});
