import { ACTIVE_SPECIALTIES, ActiveCoreSpecialty, EVENT_TWO_AXIS } from '@goalxi/database';
import { Player } from '../../types/player.types';
import { Team } from '../classes/Team';
import { MatchEngine } from '../match.engine';
import { TacticalPlayer } from '../types/simulation.types';
import { SpecialtyV3Budget } from './specialty-v3.budget';
import {
  getRoleFit,
  resolveRoleGroup,
} from './specialty-v3.config';
import { resolveWithCounterfactual } from './specialty-v3.resolver';

function mkPlayer(
  id: number,
  pos: string,
  coreSpecialty: string | null = null,
  tier: 'DIAMOND' | 'GOLD' | 'SILVER' = 'GOLD',
): Player {
  return {
    id,
    name: `P${id}`,
    position: pos,
    exactAge: [25, 0],
    attributes: {
      pace: 12,
      strength: 12,
      positioning: 12,
      composure: 12,
      freeKicks: 12,
      penalties: 12,
      finishing: 12,
      passing: 12,
      dribbling: 12,
      defending: 12,
      gk_reflexes: 12,
      gk_handling: 12,
      gk_aerial: 12,
      coreSpecialty,
      coreSpecialtyTier: tier,
    },
    currentStamina: 4,
    form: 5,
    experience: 10,
  };
}

function mkTeam(
  name: string,
  idBase: number,
  overrides: Record<number, { code: string | null; tier?: 'DIAMOND' | 'GOLD' | 'SILVER' }> = {},
): Team {
  const slots = ['GK', 'LB', 'CBL', 'CBR', 'RB', 'CML', 'CM', 'CMR', 'CFL', 'CF', 'CFR'];
  const players: TacticalPlayer[] = slots.map((slot, idx) => {
    const ov = overrides[idx];
    return {
      player: mkPlayer(idBase + idx, slot, ov?.code ?? null, ov?.tier ?? 'GOLD'),
      positionKey: slot,
      lineupSlotKey: slot,
    };
  });
  return new Team(name, players, 0, `${name}-id`);
}

describe('Specialty v3 · RoleGroup resolution', () => {
  it('maps CFL/CF/CFR, CML/CM/CMR, CBL/CB/CBR, and GK accurately', () => {
    expect(resolveRoleGroup('CFL')).toBe('ATT');
    expect(resolveRoleGroup('CF')).toBe('ATT');
    expect(resolveRoleGroup('CFR')).toBe('ATT');
    expect(resolveRoleGroup('LW')).toBe('ATT');
    expect(resolveRoleGroup('RW')).toBe('ATT');
    expect(resolveRoleGroup('AML')).toBe('ATT');
    expect(resolveRoleGroup('AM')).toBe('ATT');
    expect(resolveRoleGroup('AMR')).toBe('ATT');

    expect(resolveRoleGroup('CML')).toBe('MID');
    expect(resolveRoleGroup('CM')).toBe('MID');
    expect(resolveRoleGroup('CMR')).toBe('MID');
    expect(resolveRoleGroup('LM')).toBe('MID');
    expect(resolveRoleGroup('RM')).toBe('MID');
    expect(resolveRoleGroup('DML')).toBe('MID');
    expect(resolveRoleGroup('DM')).toBe('MID');
    expect(resolveRoleGroup('DMR')).toBe('MID');

    expect(resolveRoleGroup('CBL')).toBe('DEF');
    expect(resolveRoleGroup('CB')).toBe('DEF');
    expect(resolveRoleGroup('CBR')).toBe('DEF');
    expect(resolveRoleGroup('LB')).toBe('DEF');
    expect(resolveRoleGroup('RB')).toBe('DEF');
    expect(resolveRoleGroup('LWB')).toBe('DEF');
    expect(resolveRoleGroup('RWB')).toBe('DEF');

    expect(resolveRoleGroup('GK')).toBe('GK');
  });

  it('prefers lineupSlotKey when positionKey is folded', () => {
    expect(resolveRoleGroup('CF', 'CFL')).toBe('ATT');
    expect(resolveRoleGroup('CM', 'CMR')).toBe('MID');
    expect(resolveRoleGroup('CB', 'CBL')).toBe('DEF');
  });

  it('assigns non-zero fit for all 6 GK-compatible codes at GK and 0 for DRIBBLER/TACKLER/POACHER', () => {
    expect(getRoleFit('WALL', 'GK')).toBe(1.0);
    expect(getRoleFit('SPEEDSTER', 'GK')).toBe(1.0);
    expect(getRoleFit('AERIAL_THREAT', 'GK')).toBe(1.0);
    expect(getRoleFit('COMPOSED', 'GK')).toBe(1.0);
    expect(getRoleFit('PLAYMAKER', 'GK')).toBe(0.5);
    expect(getRoleFit('PHYSICAL_BEAST', 'GK')).toBe(0.5);

    expect(getRoleFit('DRIBBLER', 'GK')).toBe(0);
    expect(getRoleFit('TACKLER', 'GK')).toBe(0);
    expect(getRoleFit('POACHER', 'GK')).toBe(0);
  });
});

describe('Specialty v3 · Budget & Counterfactual CRN', () => {
  it('Michaelis-Menten saturation scales smoothly from scarce to full-spec without exploding', () => {
    const budget = new SpecialtyV3Budget();
    const zeroW = budget.computeEffectiveWeight(
      mkTeam('A', 100).players,
      mkTeam('B', 200).players,
    );
    expect(zeroW).toBe(0);
    expect(budget.getProactivePerMomentProb(zeroW, 45, 20)).toBe(0);

    const scarceW = budget.computeEffectiveWeight(
      mkTeam('A', 100, { 9: { code: 'POACHER', tier: 'GOLD' } }).players,
      mkTeam('B', 200).players,
    );
    expect(scarceW).toBeCloseTo(1.0, 5);

    const fullSpec: Record<number, { code: string; tier: 'DIAMOND' }> = {};
    for (let i = 1; i <= 10; i++) fullSpec[i] = { code: 'SPEEDSTER', tier: 'DIAMOND' };
    fullSpec[0] = { code: 'WALL', tier: 'DIAMOND' };
    const fullW = budget.computeEffectiveWeight(
      mkTeam('A', 100, fullSpec).players,
      mkTeam('B', 200, fullSpec).players,
    );
    expect(fullW).toBeGreaterThan(25);
    expect(budget.getProactivePerMomentProb(fullW, 50, 20)).toBeLessThanOrEqual(0.45);
  });

  it('enforces per-player cooldown and max caps', () => {
    const budget = new SpecialtyV3Budget();
    expect(budget.canPlayerTriggerProactive(10, 15)).toBe(true);
    budget.recordProactiveTrigger(10, 15);
    expect(budget.canPlayerTriggerProactive(10, 17)).toBe(false); // within 5m cooldown
    expect(budget.canPlayerTriggerProactive(10, 20)).toBe(true);
    budget.recordProactiveTrigger(10, 20);
    expect(budget.canPlayerTriggerProactive(10, 40)).toBe(false); // max 2/player
  });

  it('CRN marks decisive ONLY when the single random draw falls between pBase and pWithSpec', () => {
    const profile = { baseline: 0.5, sensitivity: 1.48, convexity: 2.0 };
    // Boosted win: base 100 vs 100 (p=0.5), boosted 140 vs 100 (p≈0.635)
    const flipped = resolveWithCounterfactual(100, 100, 140, 100, profile, () => 0.55);
    expect(flipped.won).toBe(true);
    expect(flipped.decisive).toBe(true);
    expect(flipped.flippedToWin).toBe(true);

    // Already won without specialty (u=0.20 < pBase=0.50) -> NOT decisive
    const alreadyWon = resolveWithCounterfactual(100, 100, 140, 100, profile, () => 0.20);
    expect(alreadyWon.won).toBe(true);
    expect(alreadyWon.decisive).toBe(false);

    // Still lost even with specialty (u=0.80 >= pWithSpec) -> NOT decisive
    const stillLost = resolveWithCounterfactual(100, 100, 140, 100, profile, () => 0.80);
    expect(stillLost.won).toBe(false);
    expect(stillLost.decisive).toBe(false);
  });
});

describe('Specialty v3 · MatchEngine integration smoke', () => {
  it('produces visible specialty events for all 9 universal codes and GK roles with valid EVENT_TWO_AXIS types', () => {
    const seenCodes = new Set<string>();
    const seenGkCodes = new Set<string>();
    const gkSpecList: ActiveCoreSpecialty[] = [
      'WALL',
      'SPEEDSTER',
      'AERIAL_THREAT',
      'COMPOSED',
      'PLAYMAKER',
      'PHYSICAL_BEAST',
    ];

    for (let m = 0; m < 120; m++) {
      const homeOv: Record<number, { code: string; tier: 'DIAMOND' }> = {
        0: { code: gkSpecList[m % gkSpecList.length], tier: 'DIAMOND' },
      };
      const awayOv: Record<number, { code: string; tier: 'DIAMOND' }> = {
        0: { code: gkSpecList[(m + 3) % gkSpecList.length], tier: 'DIAMOND' },
      };
      for (let i = 1; i <= 10; i++) {
        homeOv[i] = {
          code: ACTIVE_SPECIALTIES[(m + i) % ACTIVE_SPECIALTIES.length],
          tier: 'DIAMOND',
        };
        awayOv[i] = {
          code: ACTIVE_SPECIALTIES[(m + i + 4) % ACTIVE_SPECIALTIES.length],
          tier: 'DIAMOND',
        };
      }
      const home = mkTeam('Home', 1000 + m * 30, homeOv);
      const away = mkTeam('Away', 2000 + m * 30, awayOv);
      const engine = new MatchEngine(home, away);
      const events = engine.simulateMatch();

      for (const ev of events) {
        if (ev.type !== 'snapshot' && ev.type !== 'tactical_change') {
          expect(EVENT_TWO_AXIS[ev.type]).toBeDefined();
        }
        if (ev.specialtyContributions) {
          for (const c of ev.specialtyContributions) {
            seenCodes.add(c.specialtyCode);
            // GK players have id = 1000 + m*30 + 0 or 2000 + m*30 + 0
            if (c.role === 'gk' || (c.playerId - 1000) % 30 === 0) {
              seenGkCodes.add(c.specialtyCode);
            }
          }
        }
      }
    }

    for (const code of ACTIVE_SPECIALTIES) {
      expect(seenCodes.has(code)).toBe(true);
    }
    expect(seenGkCodes.size).toBeGreaterThanOrEqual(5);
  });
});
