import {
  MatchAttitude,
  NEUTRAL_MORALE_MODIFIERS,
  resolveMoraleModifiers,
} from '@goalxi/database';
import { Team } from './classes/Team';
import { Player } from '../types/player.types';

function makePlayer(id: number, ovr: number, isGK: boolean): Player {
  return {
    id,
    name: `P${id}`,
    position: isGK ? 'GK' : 'CM',
    exactAge: [25, 0],
    attributes: isGK
      ? {
          finishing: 10,
          composure: ovr,
          positioning: ovr,
          strength: ovr,
          pace: ovr,
          dribbling: 10,
          passing: 10,
          defending: 10,
          freeKicks: 10,
          penalties: 10,
          gk_reflexes: ovr,
          gk_handling: ovr,
          gk_aerial: ovr,
        }
      : {
          finishing: ovr,
          composure: ovr,
          positioning: ovr,
          strength: ovr,
          pace: ovr,
          dribbling: ovr,
          passing: ovr,
          defending: ovr,
          freeKicks: ovr,
          penalties: ovr,
          gk_reflexes: 10,
          gk_handling: 10,
          gk_aerial: 10,
        },
    currentStamina: 4.5,
    form: 5,
    experience: 10,
  };
}

const SLOTS = [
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

function buildTeam(name: string, ovr: number, baseId: number): Team {
  return new Team(
    name,
    SLOTS.map((p, i) => ({
      player: makePlayer(baseId + i, ovr, p === 'GK'),
      positionKey: p,
    })),
  );
}

describe('Team morale wiring', () => {
  it('leaves snapshots identical when morale is neutral', () => {
    const neutral = buildTeam('A', 12, 100);
    const explicit = buildTeam('B', 12, 200);
    explicit.morale = resolveMoraleModifiers(5.5, MatchAttitude.NORMAL);

    expect(explicit.morale).toEqual(NEUTRAL_MORALE_MODIFIERS);

    neutral.updateSnapshot(0);
    explicit.updateSnapshot(0);

    expect(explicit.getSnapshot()).toEqual(neutral.getSnapshot());
  });

  it('scales ONLY attack & possession lanes by attackPossMult, leaving defense and GK untouched', () => {
    const base = buildTeam('Base', 12, 300);
    const boosted = buildTeam('Boost', 12, 400);
    const mods = resolveMoraleModifiers(10.5, MatchAttitude.ALL_OUT);
    boosted.morale = mods;

    base.updateSnapshot(0);
    boosted.updateSnapshot(0);

    const bSnap = base.getSnapshot()!;
    const hSnap = boosted.getSnapshot()!;

    // Attack and possession scale by attackPossMult
    expect(
      hSnap.laneStrengths.center.attack / bSnap.laneStrengths.center.attack,
    ).toBeCloseTo(mods.attackPossMult, 1);
    expect(
      hSnap.laneStrengths.right.possession / bSnap.laneStrengths.right.possession,
    ).toBeCloseTo(mods.attackPossMult, 1);

    // Defense (all 3 lanes) and GK save rating are strictly untouched by morale
    expect(hSnap.laneStrengths.left.defense).toBe(bSnap.laneStrengths.left.defense);
    expect(hSnap.laneStrengths.center.defense).toBe(
      bSnap.laneStrengths.center.defense,
    );
    expect(hSnap.laneStrengths.right.defense).toBe(
      bSnap.laneStrengths.right.defense,
    );
    expect(hSnap.gkRating).toBe(bSnap.gkRating);
  });

  it('does NOT alter stamina decay across RELAXED / NORMAL / ALL_OUT attitudes', () => {
    const normal = buildTeam('Norm', 12, 500);
    const allOut = buildTeam('AllOut', 12, 600);
    const relaxed = buildTeam('Relaxed', 12, 700);

    allOut.morale = resolveMoraleModifiers(5.5, MatchAttitude.ALL_OUT);
    relaxed.morale = resolveMoraleModifiers(5.5, MatchAttitude.RELAXED);

    for (let m = 0; m < 45; m++) {
      normal.updateCondition(1, false);
      allOut.updateCondition(1, false);
      relaxed.updateCondition(1, false);
    }

    expect(allOut.playerFitness[1]).toBe(normal.playerFitness[1]);
    expect(relaxed.playerFitness[1]).toBe(normal.playerFitness[1]);
  });
});
