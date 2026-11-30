import * as fs from 'fs';
import * as path from 'path';
import { injuryChanceMultiplier } from './specialty.system';
import {
  getPhysicalBeastInjuryMultiplier,
  getPhysicalBeastLateDecayMultiplier,
} from './specialty-v3.config';
import { Player } from '../../types/player.types';

function playerWith(
  coreSpecialty: string | null,
  tier: 'DIAMOND' | 'GOLD' | 'SILVER' = 'GOLD',
): Player {
  return {
    id: 1,
    name: 'Test',
    position: 'CF',
    attributes: {
      pace: 10,
      strength: 10,
      positioning: 10,
      composure: 10,
      freeKicks: 10,
      penalties: 10,
      finishing: 10,
      passing: 10,
      dribbling: 10,
      defending: 10,
      coreSpecialty,
      coreSpecialtyTier: tier,
    },
    currentStamina: 3,
    form: 5,
    experience: 5,
    exactAge: [20, 0],
    overall: 50,
    injuryPenalty: 1.0,
  } as unknown as Player;
}

describe('Specialty v3 retained physical baselines & v2 aura cleanup tripwire', () => {
  it('PHYSICAL_BEAST reduces injury probability monotonically by tier', () => {
    expect(injuryChanceMultiplier(playerWith(null))).toBe(1.0);
    expect(injuryChanceMultiplier(playerWith('AERIAL_THREAT', 'DIAMOND'))).toBe(1.0);
    expect(getPhysicalBeastInjuryMultiplier(playerWith('PHYSICAL_BEAST', 'SILVER'))).toBe(0.92);
    expect(getPhysicalBeastInjuryMultiplier(playerWith('PHYSICAL_BEAST', 'GOLD'))).toBe(0.86);
    expect(getPhysicalBeastInjuryMultiplier(playerWith('PHYSICAL_BEAST', 'DIAMOND'))).toBe(0.78);
  });

  it('PHYSICAL_BEAST slows fitness decay from minute 60 onward only', () => {
    const diamondBeast = playerWith('PHYSICAL_BEAST', 'DIAMOND');
    expect(getPhysicalBeastLateDecayMultiplier(diamondBeast, 30)).toBe(1.0);
    expect(getPhysicalBeastLateDecayMultiplier(diamondBeast, 59)).toBe(1.0);
    expect(getPhysicalBeastLateDecayMultiplier(diamondBeast, 60)).toBe(0.55);
    expect(getPhysicalBeastLateDecayMultiplier(playerWith('PHYSICAL_BEAST', 'GOLD'), 75)).toBe(0.65);
    expect(getPhysicalBeastLateDecayMultiplier(playerWith('PHYSICAL_BEAST', 'SILVER'), 75)).toBe(0.75);
    expect(getPhysicalBeastLateDecayMultiplier(playerWith('SPEEDSTER', 'DIAMOND'), 75)).toBe(1.0);
  });

  it('v2 pooled/lane aura helpers are completely absent from Team.ts and match.engine.ts', () => {
    const repoRoot = path.resolve(__dirname, '../../../..');
    const teamSrc = fs.readFileSync(
      path.join(repoRoot, 'engine/src/engine/classes/Team.ts'),
      'utf8',
    );
    const engineSrc = fs.readFileSync(
      path.join(repoRoot, 'engine/src/engine/match.engine.ts'),
      'utf8',
    );

    const banned = [
      'teamSampledEventMultiplier',
      'teamProductEventMultiplier',
      'attackLaneMultiplier',
      'defenseLaneMultiplier',
      'commandDefenseMultiplier',
      'pushOffenseMultiplier',
      'pushDefenseMultiplier',
      'midfieldControlMultiplier',
    ];

    for (const sym of banned) {
      expect(teamSrc).not.toContain(`${sym}(`);
      expect(engineSrc).not.toContain(`${sym}(`);
    }
  });
});
