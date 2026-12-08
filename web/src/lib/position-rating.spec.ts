import type { Player } from '@/lib/api';
import { calculateFullStaminaLaneStrengths } from './position-rating';

function makePlayer(overrides: Partial<Player> & { id: number }): Player {
  return {
    name: `Player ${overrides.id}`,
    age: 24,
    ageDays: 10,
    isYouth: false,
    isGoalkeeper: false,
    overall: 1000,
    pwi: 1000,
    pwiDisplay: '1,000',
    onTransfer: false,
    currentSkills: {
      physical: { pace: 10, strength: 10 },
      technical: { finishing: 10, passing: 10, dribbling: 10, defending: 10 },
      mental: { positioning: 10, composure: 10 },
      setPieces: { freeKicks: 10, penalties: 10 },
    },
    potentialSkills: {},
    potentialAbility: 1200,
    potentialLevel: 12,
    stamina: 3, // deliberately low stamina — preview must use 100% stamina
    form: 5,
    experience: 50,
    ...overrides,
  } as Player;
}

describe('calculateFullStaminaLaneStrengths', () => {
  it('returns all zeros for an empty lineup or GK-only lineup', () => {
    const gk = makePlayer({ id: 1, isGoalkeeper: true });
    const map = new Map<number, Player>([[1, gk]]);

    const empty = calculateFullStaminaLaneStrengths({}, map);
    const gkOnly = calculateFullStaminaLaneStrengths({ GK: 1 }, map);

    for (const res of [empty, gkOnly]) {
      expect(res).toEqual({
        left: { attack: 0, possession: 0, defense: 0 },
        center: { attack: 0, possession: 0, defense: 0 },
        right: { attack: 0, possession: 0, defense: 0 },
      });
    }
  });

  it('mirrors left and right lanes identically for symmetric wing placements', () => {
    const p1 = makePlayer({ id: 1 });
    const p2 = makePlayer({ id: 2 });
    const map = new Map<number, Player>([
      [1, p1],
      [2, p2],
    ]);

    const leftOnly = calculateFullStaminaLaneStrengths({ LW: 1, LB: 2 }, map);
    const rightOnly = calculateFullStaminaLaneStrengths({ RW: 1, RB: 2 }, map);

    expect(leftOnly.left).toEqual(rightOnly.right);
    expect(leftOnly.right).toEqual(rightOnly.left);
    expect(leftOnly.center).toEqual(rightOnly.center);
    expect(leftOnly.left.attack).toBeGreaterThan(leftOnly.right.attack);
  });

  it('ignores current stamina and scales with current form', () => {
    const lowForm = makePlayer({ id: 1, form: 2, stamina: 8 });
    const highForm = makePlayer({ id: 2, form: 8, stamina: 1 });
    const map = new Map<number, Player>([
      [1, lowForm],
      [2, highForm],
    ]);

    const lowRes = calculateFullStaminaLaneStrengths({ CM: 1 }, map);
    const highRes = calculateFullStaminaLaneStrengths({ CM: 2 }, map);

    expect(highRes.center.possession).toBeGreaterThan(lowRes.center.possession);
    expect(highRes.center.attack).toBeGreaterThan(lowRes.center.attack);
  });

  it('applies pitchWidth and teamTactic lane multipliers', () => {
    const players = Array.from({ length: 10 }, (_, idx) => makePlayer({ id: idx + 1 }));
    const map = new Map<number, Player>(players.map((p) => [p.id, p]));
    const lineup = {
      LB: 1,
      CBL: 2,
      CBR: 3,
      RB: 4,
      LM: 5,
      CML: 6,
      CMR: 7,
      RM: 8,
      CFL: 9,
      CFR: 10,
    };

    const balanced = calculateFullStaminaLaneStrengths(lineup, map, {
      pitchWidth: 'balanced',
      teamTactic: null,
    });
    const wide = calculateFullStaminaLaneStrengths(lineup, map, {
      pitchWidth: 'wide',
      teamTactic: null,
    });
    const narrow = calculateFullStaminaLaneStrengths(lineup, map, {
      pitchWidth: 'narrow',
      teamTactic: null,
    });
    const wingsTactic = calculateFullStaminaLaneStrengths(lineup, map, {
      pitchWidth: 'balanced',
      teamTactic: 'wings',
    });

    expect(wide.left.attack).toBeGreaterThan(balanced.left.attack);
    expect(wide.center.attack).toBeLessThan(balanced.center.attack);
    expect(narrow.center.possession).toBeGreaterThan(balanced.center.possession);
    expect(narrow.left.defense).toBeLessThan(balanced.left.defense);
    expect(wingsTactic.left.attack).toBeGreaterThan(balanced.left.attack);
    expect(wingsTactic.center.attack).toBeLessThan(balanced.center.attack);
  });

  it('applies injury penalties (minor = 0.95, severe = 0)', () => {
    const healthy1 = makePlayer({ id: 1 });
    const healthy2 = makePlayer({ id: 4 });
    const minor1 = makePlayer({ id: 2, injuryState: 'minor' });
    const minor2 = makePlayer({ id: 5, injuryState: 'minor' });
    const severe1 = makePlayer({ id: 3, injuryState: 'severe' });
    const severe2 = makePlayer({ id: 6, injuryState: 'severe' });
    const map = new Map<number, Player>([
      [1, healthy1],
      [2, minor1],
      [3, severe1],
      [4, healthy2],
      [5, minor2],
      [6, severe2],
    ]);

    const h = calculateFullStaminaLaneStrengths({ CF: 1, CAM: 4 }, map);
    const m = calculateFullStaminaLaneStrengths({ CF: 2, CAM: 5 }, map);
    const s = calculateFullStaminaLaneStrengths({ CF: 3, CAM: 6 }, map);

    expect(h.center.attack).toBeGreaterThan(0);
    expect(m.center.attack).toBeLessThan(h.center.attack);
    expect(m.center.attack).toBeGreaterThan(0);
    expect(s.center.attack).toBe(0);
  });

  it('applies matchAttitude and moraleLevel ONLY to attack & possession, leaving defense untouched', () => {
    const players = Array.from({ length: 10 }, (_, idx) => makePlayer({ id: idx + 1 }));
    const map = new Map<number, Player>(players.map((p) => [p.id, p]));
    const lineup = {
      LB: 1,
      CBL: 2,
      CBR: 3,
      RB: 4,
      LM: 5,
      CML: 6,
      CMR: 7,
      RM: 8,
      CFL: 9,
      CFR: 10,
    };

    const relaxed = calculateFullStaminaLaneStrengths(lineup, map, {
      matchAttitude: 'relaxed',
      moraleLevel: 5,
    });
    const normal = calculateFullStaminaLaneStrengths(lineup, map, {
      matchAttitude: 'normal',
      moraleLevel: 5,
    });
    const allOut = calculateFullStaminaLaneStrengths(lineup, map, {
      matchAttitude: 'all_out',
      moraleLevel: 5,
    });
    const lowMorale = calculateFullStaminaLaneStrengths(lineup, map, {
      matchAttitude: 'normal',
      moraleLevel: 2,
    });
    const highMorale = calculateFullStaminaLaneStrengths(lineup, map, {
      matchAttitude: 'normal',
      moraleLevel: 9,
    });

    for (const lane of ['left', 'center', 'right'] as const) {
      for (const phase of ['attack', 'possession'] as const) {
        expect(relaxed[lane][phase]).toBeLessThan(normal[lane][phase]);
        expect(allOut[lane][phase]).toBeGreaterThan(normal[lane][phase]);
        expect(lowMorale[lane][phase]).toBeLessThan(normal[lane][phase]);
        expect(highMorale[lane][phase]).toBeGreaterThan(normal[lane][phase]);
      }
      // Defense is strictly unaffected by morale & match attitude
      expect(relaxed[lane].defense).toBe(normal[lane].defense);
      expect(allOut[lane].defense).toBe(normal[lane].defense);
      expect(lowMorale[lane].defense).toBe(normal[lane].defense);
      expect(highMorale[lane].defense).toBe(normal[lane].defense);
    }
  });
});
