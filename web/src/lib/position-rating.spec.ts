import type { Player } from '@/lib/api';
import { calculateFullStaminaSlotRating } from './position-rating';

function makePlayer(overrides: Partial<Player> = {}): Player {
  return {
    id: 1,
    teamId: 't-1',
    name: 'Test Player',
    age: 22,
    ageDays: 10,
    isYouth: false,
    isGoalkeeper: false,
    overall: 820,
    pwi: 820,
    pwiDisplay: '820',
    onTransfer: false,
    potentialAbility: 50,
    potentialLevel: 10,
    experience: 1,
    form: 4,
    stamina: 4,
    currentWage: 1000,
    currentInjuryValue: 0,
    injuryType: null,
    injuryState: null,
    injuredAt: null,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    currentSkills: {
      physical: { pace: 4, strength: 10 },
      technical: { passing: 5, defending: 9, dribbling: 4, finishing: 2 },
      mental: { composure: 5, positioning: 9 },
      setPieces: { freeKicks: 2, penalties: 4 },
    },
    potentialSkills: {
      physical: { pace: 6, strength: 11 },
      technical: { passing: 6, defending: 11, dribbling: 6, finishing: 4 },
      mental: { composure: 7, positioning: 10 },
      setPieces: { freeKicks: 4, penalties: 6 },
    },
    ...overrides,
  } as Player;
}

describe('calculateFullStaminaSlotRating', () => {
  it('matches engine minute-0 (100% stamina) star rating for an outfield defender', () => {
    const wenZhao = makePlayer({ id: 100000523, name: 'Wen Zhao' });
    // CB fit = 37, native form 4 (1..8+ -> 0.55..1.00, >=8 is 100%) / exp 1 multiplier = 0.864 => contribution 31.968 => 6.25
    expect(calculateFullStaminaSlotRating(wenZhao, 'CB')).toBe(6.25);
    expect(calculateFullStaminaSlotRating(wenZhao, 'CBL')).toBe(6.25);
    expect(calculateFullStaminaSlotRating(wenZhao, 'CBR')).toBe(6.25);

    // Out of position as CF or GK drops noticeably
    expect(calculateFullStaminaSlotRating(wenZhao, 'CF')).toBeLessThan(6.25);
    expect(calculateFullStaminaSlotRating(wenZhao, 'GK')).toBeLessThan(3);
  });

  it('ignores current stamina because tactics preview always assumes 100% stamina', () => {
    const lowStamina = makePlayer({ stamina: 1 });
    const highStamina = makePlayer({ stamina: 8 });
    expect(calculateFullStaminaSlotRating(lowStamina, 'CB')).toBe(
      calculateFullStaminaSlotRating(highStamina, 'CB'),
    );
  });

  it('folds multi-slot families identically to engine SLOT_KEY_NORMALIZER', () => {
    const player = makePlayer();
    expect(calculateFullStaminaSlotRating(player, 'CML')).toBe(
      calculateFullStaminaSlotRating(player, 'CM'),
    );
    expect(calculateFullStaminaSlotRating(player, 'CMR')).toBe(
      calculateFullStaminaSlotRating(player, 'CM'),
    );
    expect(calculateFullStaminaSlotRating(player, 'CFL')).toBe(
      calculateFullStaminaSlotRating(player, 'CF'),
    );
    expect(calculateFullStaminaSlotRating(player, 'CFR')).toBe(
      calculateFullStaminaSlotRating(player, 'CF'),
    );
  });

  it('computes goalkeeper slot rating using GK skills and minor injury penalty', () => {
    const keeper = makePlayer({
      isGoalkeeper: true,
      form: 8,
      experience: 100,
      currentSkills: {
        physical: { pace: 5, strength: 5 },
        technical: { reflexes: 15, handling: 14, aerial: 12 },
        mental: { positioning: 13, composure: 11 },
        setPieces: { freeKicks: 1, penalties: 1 },
      },
    });
    const healthy = calculateFullStaminaSlotRating(keeper, 'GK');
    expect(healthy).toBeGreaterThan(14);

    const minorInjured = makePlayer({
      ...keeper,
      injuryState: 'minor',
    });
    expect(calculateFullStaminaSlotRating(minorInjured, 'GK')).toBeLessThan(healthy);
  });
});
