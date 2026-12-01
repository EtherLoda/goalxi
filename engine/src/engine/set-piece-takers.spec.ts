import { Team } from './classes/Team';
import { MatchEngine } from './match.engine';
import { TacticalPlayer } from './types/simulation.types';
import { Player } from '../types/player.types';

function makePlayer(
  id: number,
  positionKey: string,
  attrs: { freeKicks?: number; penalties?: number; composure?: number },
): TacticalPlayer {
  const player: Player = {
    id,
    name: `P${id}`,
    position: positionKey,
    currentStamina: 3,
    form: 3,
    experience: 30,
    exactAge: [22, 0],
    overall: 50,
    attributes: {
      pace: 10,
      strength: 10,
      finishing: 10,
      passing: 10,
      dribbling: 10,
      defending: 10,
      positioning: 10,
      composure: attrs.composure ?? 10,
      freeKicks: attrs.freeKicks ?? 10,
      penalties: attrs.penalties ?? 10,
      gk_reflexes: 10,
      gk_handling: 10,
      gk_aerial: 10,
      gk_positioning: 10,
    },
  } as unknown as Player;

  return {
    player,
    positionKey,
    entryMinute: 0,
    isSentOff: false,
    yellowCards: 0,
  };
}

describe('Team set-piece taker selection & fallback', () => {
  it('defaults to best eligible outfielder by actual formula without AM/CM bias', () => {
    const team = new Team('Test FC', [
      makePlayer(1, 'GK', { freeKicks: 20, penalties: 20, composure: 20 }),
      makePlayer(2, 'CM', { freeKicks: 11, penalties: 11, composure: 10 }),
      makePlayer(3, 'CF', { freeKicks: 14, penalties: 15, composure: 12 }),
      makePlayer(4, 'LB', { freeKicks: 16, penalties: 8, composure: 10 }),
    ]);

    // GK is never selected for in-play set pieces even with 20s
    expect((team.getBestSetPieceTaker('free_kick')?.player as Player).id).toBe(4);
    expect((team.getBestSetPieceTaker('corner')?.player as Player).id).toBe(4);
    expect((team.getBestSetPieceTaker('penalty')?.player as Player).id).toBe(3);
  });

  it('honours designated takers while on the pitch', () => {
    const team = new Team('Test FC', [
      makePlayer(1, 'GK', { freeKicks: 5, penalties: 5 }),
      makePlayer(2, 'CM', { freeKicks: 9, penalties: 9 }),
      makePlayer(3, 'CF', { freeKicks: 16, penalties: 16 }),
    ]);
    team.freeKickTakerId = 2;
    team.penaltyTakerId = 2;

    expect((team.getBestSetPieceTaker('free_kick')?.player as Player).id).toBe(2);
    expect((team.getBestSetPieceTaker('corner')?.player as Player).id).toBe(2);
    expect((team.getBestSetPieceTaker('penalty')?.player as Player).id).toBe(2);
  });

  it('falls back to best on-pitch player when designated taker is substituted off', () => {
    const team = new Team('Test FC', [
      makePlayer(1, 'GK', { freeKicks: 5, penalties: 5 }),
      makePlayer(2, 'CM', { freeKicks: 12, penalties: 12 }),
      makePlayer(3, 'CF', { freeKicks: 14, penalties: 14 }),
    ]);
    team.freeKickTakerId = 2;
    team.penaltyTakerId = 2;

    expect((team.getBestSetPieceTaker('free_kick')?.player as Player).id).toBe(2);

    // Sub off #2 for #99 who has even higher freeKicks (17) but lower penalties (10)
    team.substitutePlayer(
      2,
      makePlayer(99, 'SUB', { freeKicks: 17, penalties: 10, composure: 10 }),
    );

    expect((team.getBestSetPieceTaker('free_kick')?.player as Player).id).toBe(99);
    expect((team.getBestSetPieceTaker('penalty')?.player as Player).id).toBe(3);
  });

  it('falls back to best remaining player when designated taker is sent off', () => {
    const team = new Team('Test FC', [
      makePlayer(1, 'GK', { freeKicks: 5, penalties: 5 }),
      makePlayer(2, 'CM', { freeKicks: 18, penalties: 18 }),
      makePlayer(3, 'CF', { freeKicks: 13, penalties: 15 }),
    ]);
    team.freeKickTakerId = 2;
    team.penaltyTakerId = 2;

    team.sendOffPlayer(2);

    expect((team.getBestSetPieceTaker('free_kick')?.player as Player).id).toBe(3);
    expect((team.getBestSetPieceTaker('penalty')?.player as Player).id).toBe(3);
  });

  it('orders penalty shootout kickers with designated first, outfielders descending, and GK last', () => {
    const team = new Team('Test FC', [
      makePlayer(1, 'GK', { penalties: 19, composure: 19 }),
      makePlayer(2, 'CB', { penalties: 6, composure: 8 }),
      makePlayer(3, 'CM', { penalties: 10, composure: 10 }),
      makePlayer(4, 'CF', { penalties: 16, composure: 14 }),
    ]);
    team.penaltyTakerId = 3;

    const order = team
      .getOrderedPenaltyShootoutKickers()
      .map((p) => (p.player as Player).id);
    expect(order).toEqual([3, 4, 2, 1]);
  });

  it('weights GK aerial command heavily for corner/indirect FK defense', () => {
    const lowAerial = new Team('Low', [
      makePlayer(1, 'GK', { composure: 10 }),
    ]);
    (lowAerial.players[0].player as Player).attributes.gk_aerial = 4;

    const highAerial = new Team('High', [
      makePlayer(1, 'GK', { composure: 10 }),
    ]);
    (highAerial.players[0].player as Player).attributes.gk_aerial = 18;

    expect(highAerial.getGoalkeeperAerialSetPieceRating()).toBeCloseTo(
      lowAerial.getGoalkeeperAerialSetPieceRating() + 14 * 0.4,
      5,
    );
  });

  it('routes both center and flank fouls to direct & indirect free kicks with zone-specific odds', () => {
    const makeSquad = (name: string, baseId: number) =>
      new Team(name, [
        makePlayer(baseId, 'GK', {}),
        makePlayer(baseId + 1, 'CB', {}),
        makePlayer(baseId + 2, 'CM', {}),
        makePlayer(baseId + 3, 'CF', {}),
      ]);

    const sampleLane = (lane: 'center' | 'left', n = 2000) => {
      const att = makeSquad('Att', 10);
      const def = makeSquad('Def', 20);
      const engine = new MatchEngine(att, def);
      (engine as any).currentLane = lane;
      for (let i = 0; i < n; i++) {
        (engine as any).resolveSetPieceFromFoul(def, att);
      }
      const events = (engine as any).events as Array<{ data?: { setPieceType?: string } }>;
      const counts = { penalty: 0, direct: 0, indirect: 0 };
      for (const e of events) {
        if (e.data?.setPieceType === 'penalty') counts.penalty++;
        if (e.data?.setPieceType === 'direct_free_kick') counts.direct++;
        if (e.data?.setPieceType === 'indirect_free_kick') counts.indirect++;
      }
      return counts;
    };

    const center = sampleLane('center');
    expect(center.penalty).toBeGreaterThan(60);
    expect(center.direct).toBeGreaterThan(center.indirect);
    expect(center.indirect).toBeGreaterThan(25);

    const flank = sampleLane('left');
    expect(flank.penalty).toBe(0);
    expect(flank.indirect).toBeGreaterThan(flank.direct);
    expect(flank.direct).toBeGreaterThan(20);
  });
});
