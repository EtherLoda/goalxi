import {
  calculateFormTarget,
  calculateNewForm,
  FORM_TARGET_MAX,
  FORM_TARGET_MIN,
  selectPlayersForFormUpdate,
  FormUpdateInputs,
} from './condition-calculator';

const baseInputs = (
  overrides: Partial<FormUpdateInputs> = {},
): FormUpdateInputs => ({
  playerId: 1,
  currentForm: 3.0,
  recentMatchMinutes: 0,
  stamina: 6,
  maxStamina: 6,
  trained: false,
  levelsGained: 0,
  injured: false,
  composure: 15,
  experience: 100,
  ...overrides,
});

describe('condition-calculator', () => {
  describe('calculateFormTarget', () => {
    it('rewards 90+ recent minutes more than 45-89 and no minutes', () => {
      const none = calculateFormTarget(baseInputs({ recentMatchMinutes: 0 }));
      const rotated = calculateFormTarget(
        baseInputs({ recentMatchMinutes: 60 }),
      );
      const full = calculateFormTarget(baseInputs({ recentMatchMinutes: 90 }));

      expect(full).toBeGreaterThan(rotated);
      expect(rotated).toBeGreaterThan(none);
    });

    it('punishes low stamina and injury', () => {
      const fresh = calculateFormTarget(baseInputs());
      const tired = calculateFormTarget(
        baseInputs({ stamina: 2, maxStamina: 6 }),
      );
      const injured = calculateFormTarget(baseInputs({ injured: true }));

      expect(tired).toBeLessThan(fresh);
      expect(injured).toBeLessThan(fresh);
    });

    it('rewards training, with a small extra nudge for a level-up', () => {
      const rested = calculateFormTarget(baseInputs({ trained: false }));
      const trained = calculateFormTarget(baseInputs({ trained: true }));
      const levelled = calculateFormTarget(
        baseInputs({ trained: true, levelsGained: 1 }),
      );

      expect(trained).toBeGreaterThan(rested);
      expect(levelled).toBeGreaterThan(trained);
      // The level-up bonus is capped and deliberately small.
      expect(levelled - trained).toBeCloseTo(0.05, 5);
    });

    it('keeps the hidden target inside 2.0..5.2 and makes 5.0 reachable', () => {
      const best = calculateFormTarget(
        baseInputs({
          recentMatchMinutes: 180,
          stamina: 6,
          trained: true,
          levelsGained: 3,
          composure: 20,
          experience: 500,
        }),
      );
      const worst = calculateFormTarget(
        baseInputs({
          recentMatchMinutes: 0,
          stamina: 1,
          trained: false,
          injured: true,
        }),
      );

      expect(best).toBeGreaterThanOrEqual(5.0);
      expect(best).toBeLessThanOrEqual(FORM_TARGET_MAX);
      expect(worst).toBeGreaterThanOrEqual(FORM_TARGET_MIN);
    });

    it('lets full-match high-stamina starters reach top form even without a specialist coach slot', () => {
      const targets = Array.from({ length: 50 }, (_, i) => i + 1).map(
        (playerId) =>
          calculateFormTarget(
            baseInputs({
              playerId,
              recentMatchMinutes: 90,
              stamina: 5.8,
              maxStamina: 5.99,
              trained: false,
              injured: false,
            }),
          ),
      );
      // Average target should sit around 4.9 (4.7..5.1) instead of being
      // dragged down to ~4.3 by an artificial -0.15 untrained penalty.
      const avg = targets.reduce((s, v) => s + v, 0) / targets.length;
      expect(avg).toBeGreaterThanOrEqual(4.8);
      expect(Math.max(...targets)).toBeGreaterThanOrEqual(5.0);
    });
  });

  describe('calculateNewForm', () => {
    it('moves toward the target and stays inside the form band', () => {
      const next = calculateNewForm(
        baseInputs({
          currentForm: 2.0,
          recentMatchMinutes: 180,
          trained: true,
        }),
        () => 0.5,
      );

      expect(next).toBeGreaterThan(2.0);
      expect(next).toBeLessThanOrEqual(5.99);
      expect(next).toBeGreaterThanOrEqual(1.0);
    });

    it('always moves a selected player by at least 0.05', () => {
      const next = calculateNewForm(
        baseInputs({ currentForm: 3.0, recentMatchMinutes: 90 }),
        () => 0.5,
      );

      expect(Math.abs(next - 3.0)).toBeGreaterThanOrEqual(0.05);
    });

    it('is deterministic for a fixed random source', () => {
      const inputs = baseInputs({
        currentForm: 3.4,
        recentMatchMinutes: 45,
        trained: true,
      });
      const a = calculateNewForm(inputs, () => 0.42);
      const b = calculateNewForm(inputs, () => 0.42);
      expect(a).toBe(b);
    });
  });

  describe('selectPlayersForFormUpdate', () => {
    const candidate = (id: number, season: number, week: number) => ({
      id,
      formLastChangedSeason: season,
      formLastChangedWeek: week,
    });

    it('selects round(n / 3) players', () => {
      const players = Array.from({ length: 6 }, (_, i) =>
        candidate(i + 1, 2, 0),
      );
      const selected = selectPlayersForFormUpdate(players, 2, 1, {
        random: () => 0.5,
      });

      expect(selected).toHaveLength(2);
      expect(new Set(selected.map((p) => p.id)).size).toBe(2);
    });

    it('uses a different selection each call for a different random draw', () => {
      const players = Array.from({ length: 6 }, (_, i) =>
        candidate(i + 1, 1, 1),
      );
      const first = selectPlayersForFormUpdate(players, 2, 1, {
        random: () => 0.01,
      });
      const second = selectPlayersForFormUpdate(players, 2, 1, {
        random: () => 0.99,
      });

      expect(first.map((p) => p.id)).not.toEqual(second.map((p) => p.id));
    });

    it('biases the draw toward the player who has gone longest unchanged', () => {
      // Two players, one slot. With random() === 0 the first ticket is
      // always taken; the stale player must be first in the weighted
      // order because its weight is larger.
      const stale = candidate(1, 0, 0);
      const fresh = candidate(2, 2, 1);

      const selected = selectPlayersForFormUpdate([stale, fresh], 2, 2, {
        fraction: 1 / 3,
        random: () => 0,
      });

      expect(selected).toHaveLength(1);
      expect(selected[0].id).toBe(stale.id);
    });

    it('returns every player for a one-player squad', () => {
      const selected = selectPlayersForFormUpdate([candidate(1, 1, 1)], 1, 2);
      expect(selected).toHaveLength(1);
    });

    it('returns an empty array for an empty squad', () => {
      expect(selectPlayersForFormUpdate([], 1, 1)).toEqual([]);
    });
  });
});
