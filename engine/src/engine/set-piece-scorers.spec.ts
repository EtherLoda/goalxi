/**
 * Set pieces are deliveries, not shots.
 *
 * A corner used to be credited to the player who took it, which produced
 * "Bo Han's corner curls in off the post" every few matches. The engine now
 * picks somebody in the box to finish the delivery and names the taker
 * separately (`takerName` / `playerName` / `finish`). This spec pins that
 * arrangement down, plus the invariant that every goal on the scoreboard is
 * also on some player's stat line — set pieces never passed through
 * `recordAttackSequence`, so they used to be missing from it entirely.
 */
import { MatchEngine } from './match.engine';
import { Team } from './classes/Team';
import { Player } from '../types/player.types';
import { AttributeCalculator } from './utils/attribute-calculator';

function mkP(id: number, ovr: number, isGK: boolean): Player {
  return {
    id,
    name: `P${id}`,
    position: isGK ? 'GK' : 'CM',
    exactAge: [25, 0],
    attributes: {
      finishing: isGK ? 30 : ovr,
      composure: ovr,
      positioning: ovr,
      strength: ovr,
      pace: ovr,
      dribbling: isGK ? 20 : ovr,
      passing: isGK ? 20 : ovr,
      defending: isGK ? 30 : ovr,
      freeKicks: ovr,
      penalties: isGK ? 30 : ovr,
      gk_reflexes: isGK ? ovr : 30,
      gk_handling: isGK ? ovr : 30,
      gk_aerial: isGK ? ovr : 30,
    },
    currentStamina: 3,
    form: 5,
    experience: 10,
  } as unknown as Player;
}

const FORM = [
  'GK',
  'LB',
  'CB',
  'CB',
  'RB',
  'CM',
  'CM',
  'AM',
  'LW',
  'CF',
  'RW',
] as const;

let TEAM_COUNTER = 0;
function mkTeam(name: string, ovr: number): Team {
  const baseId = ++TEAM_COUNTER * 100;
  return new Team(
    name,
    FORM.map((p, i) => ({
      player: mkP(baseId + i, ovr, p === 'GK'),
      positionKey: p,
    })),
  );
}

interface GoalEvent {
  type: string;
  playerId?: number;
  data?: Record<string, unknown>;
}

describe('set-piece scorers', () => {
  beforeEach(() => AttributeCalculator.clearCache());

  it('credits the player in the box, not the taker', () => {
    const MATCHES = 80;
    let cornerGoals = 0;
    let cornerByTaker = 0;
    let indirectGoals = 0;
    let indirectByTaker = 0;
    let directByTaker = 0;
    let penaltyByTaker = 0;
    const finishes = new Set<string>();

    for (let m = 0; m < MATCHES; m++) {
      AttributeCalculator.clearCache();
      const engine = new MatchEngine(mkTeam('H', 12), mkTeam('A', 12));
      const events = engine.simulateMatch() as unknown as GoalEvent[];

      for (const event of events) {
        if (event.type !== 'goal') continue;
        const data = event.data ?? {};
        const setPiece =
          typeof data.setPieceType === 'string' ? data.setPieceType : undefined;
        if (!setPiece) continue;
        if (typeof data.finish === 'string') finishes.add(data.finish);
        const scoredByTaker = data.takerId === event.playerId;

        if (setPiece === 'corner') {
          cornerGoals++;
          if (scoredByTaker) cornerByTaker++;
        } else if (setPiece === 'indirect_free_kick') {
          indirectGoals++;
          if (scoredByTaker) indirectByTaker++;
        } else if (setPiece === 'direct_free_kick') {
          if (scoredByTaker) directByTaker++;
        } else if (setPiece === 'penalty') {
          if (scoredByTaker) penaltyByTaker++;
        }
      }
    }

    // Somebody has to score from corners at all, or the rest is vacuous.
    expect(cornerGoals).toBeGreaterThan(0);
    // A delivery is a pass: the taker only scores the occasional ball that
    // beats everybody on its way in (directChance = 2%).
    expect(cornerByTaker / cornerGoals).toBeLessThan(0.25);
    // An indirect free kick legally has to be touched by somebody else.
    expect(indirectGoals).toBeGreaterThan(0);
    expect(indirectByTaker).toBe(0);
    // Both of these are shots, so the taker is the scorer by definition.
    expect(directByTaker).toBeGreaterThan(0);
    expect(penaltyByTaker).toBeGreaterThan(0);
    // The verb the commentary prints must be one it has copy for.
    for (const finish of finishes) {
      expect(['header', 'volley', 'tap_in', 'direct']).toContain(finish);
    }
  }, 600000);

  it('also puts set-piece goals on the scorer’s stat line', () => {
    const MATCHES = 8;
    for (let m = 0; m < MATCHES; m++) {
      AttributeCalculator.clearCache();
      const engine = new MatchEngine(mkTeam('H', 12), mkTeam('A', 12));
      engine.simulateMatch();
      const score = engine.homeScore + engine.awayScore;
      const goalsOnSheets = engine
        .getPlayerMatchStats()
        .reduce((sum, stat) => sum + stat.goals, 0);
      expect(goalsOnSheets).toBe(score);
    }
  }, 600000);
});
