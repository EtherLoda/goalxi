export class ConditionSystem {
  // --- Status (Sigmoid) constants ---
  // Status/form curve: exponential saturation from form 1 to 8.0 (native 1-8.99 scale).
  // 1 -> 0.55, 5.0 -> ~0.894, >= 8.0 (8 优秀) -> 1.00.
  private static readonly FORM_MIN = 1.0;
  private static readonly FORM_PEAK = 8.0;
  private static readonly FORM_FLOOR = 0.55;
  private static readonly FORM_CURVE_A = 0.25;

  /** form 1..8+ -> 0.55..1.00, exponential saturation; >= 8.0 is 100%. */
  private static statusCurve(status: number): number {
    const safe = Number.isFinite(status) ? status : 4.5;
    const clamped = Math.max(
      ConditionSystem.FORM_MIN,
      Math.min(ConditionSystem.FORM_PEAK, safe),
    );
    const span = ConditionSystem.FORM_PEAK - ConditionSystem.FORM_MIN;
    const pct =
      (1 - Math.exp(-ConditionSystem.FORM_CURVE_A * (clamped - ConditionSystem.FORM_MIN))) /
      (1 - Math.exp(-ConditionSystem.FORM_CURVE_A * span));
    return ConditionSystem.FORM_FLOOR + (1 - ConditionSystem.FORM_FLOOR) * pct;
  }

  // --- Fitness (Exponential Decay) constants ---
  private static readonly F_R_FREE = 0.3;
  private static readonly F_LAMBDA = 2.0;

  // --- Experience (Exp) Base + Hyperbolic Saturation constants ---
  // expFactor = 1 + E_BASE_BONUS + (E_LIMIT_BONUS * exp) / (exp + E_GROWTH_K)
  //   exp=0  -> 1 + E_BASE_BONUS                 (rookie / 0 XP gets the base bonus)
  //   exp=INF -> 1 + E_BASE_BONUS + E_LIMIT_BONUS  (cap)
  // Half-saturation point: exp = E_GROWTH_K, factor = 1 + BASE + LIMIT/2.
  //
  // The 3% base bonus means a brand-new player (L0, 0 XP) already gets a
  // small but non-zero performance lift; the saturation curve then carries
  // the rest of the bonus smoothly through the playing career so L20+
  // veterans still feel the difference (rather than all hitting the ceiling
  // at L5). Total cap = 3% + 22% = 25%.
  private static readonly E_BASE_BONUS = 0.03;
  private static readonly E_LIMIT_BONUS = 0.22;
  private static readonly E_GROWTH_K = 100.0;

  // --- Penalty specific constant (cap = 50% = 2x the general cap) ---
  // Same shape as the general multiplier, with PENALTY_E_LIMIT = 2x
  // E_LIMIT_BONUS, so the cap stays at 50% (3% base + 47% limit). Keeping
  // the same base across both multiplier paths means a rookie's penalty
  // bonus equals their general bonus (3%), not 0% — consistent rookie feel.
  private static readonly PENALTY_E_LIMIT = 0.47;

  /**
   * Shared exp-factor formula. Pure: no `this` access, safe to inline.
   * Returns 1 + base + (limit * exp) / (exp + k).
   */
  private static expFactor(exp: number, base: number, limit: number, k: number): number {
    if (!Number.isFinite(exp)) return 1 + base;
    const clamped = Math.max(0, exp);
    return 1 + base + (limit * clamped) / (clamped + k);
  }

  /**
   * Compute raw fitness factor (unrounded) from current vs starting stamina.
   * Clamps non-positive startFit and negative currentFit safely so low-stamina
   * players remain monotonically penalized down to the natural exp(-1.4) ~= 0.247 floor.
   */
  private static computeFitnessFactor(
    currentFit: number,
    startFit: number,
  ): number {
    if (!Number.isFinite(startFit) || startFit <= 0) {
      return Math.exp(-this.F_LAMBDA * (1 - this.F_R_FREE));
    }
    const safeCurrent = Number.isFinite(currentFit) ? Math.max(0, currentFit) : 0;
    const consumed = startFit - safeCurrent;
    const buffer = startFit * this.F_R_FREE;
    if (consumed > buffer) {
      const overdraftRatio = (consumed - buffer) / startFit;
      return Math.exp(-this.F_LAMBDA * overdraftRatio);
    }
    return 1.0;
  }

  /**
   * Calculates the overall performance multiplier for a player.
   * @param currentFit Current fitness [0, 8.99]
   * @param startFit Starting fitness (Stamina attribute) [0, 8.99]
   * @param status Form/Status [1, 8.99]
   * @param exp Experience [0, Infinity)
   */
  static calculateMultiplier(
    currentFit: number,
    startFit: number,
    status: number,
    exp: number,
  ): number {
    // 1. Experience Factor (Base + Hyperbolic Saturation)
    const expFactor = ConditionSystem.expFactor(
      exp, this.E_BASE_BONUS, this.E_LIMIT_BONUS, this.E_GROWTH_K,
    );

    const statusFactor = ConditionSystem.statusCurve(status);

    // 3. Fitness Factor (Exponential Decay)
    const fitnessFactor = ConditionSystem.computeFitnessFactor(
      currentFit,
      startFit,
    );

    // 4. Combined Result
    const result = fitnessFactor * statusFactor * expFactor;

    return Math.round(result * 1000) / 1000;
  }

  /**
   * Calculates fitness loss per minute on the native 0–8.99 stamina scale.
   *
   * At `0.036/min` with half-time recovery (`0.15 + 0.05 * S`), `F_R_FREE = 0.30`,
   * and `F_LAMBDA = 2.0` (floor ~24.7%), only top 8-tier stamina (`S >= 8.80`,
   * e.g. `8.99`) finishes 90 minutes at 100% fitnessFactor, while `7 -> ~83%`,
   * `6 -> ~72%`, `5 -> ~58.5%`, `4 -> ~43%`, `3 -> ~26%` give crisp tier
   * separation and exercise all 5 UI fitness-ring colour bands.
   */
  static calculateFitnessDecay(minutes: number): number {
    return minutes * 0.036;
  }

  /**
   * Recovery during a full 15-minute half-time break (0–8.99 scale).
   * Callers scale this down for shorter extra-time breaks (e.g. 0.4x before
   * ET1 and 0.15x between ET1 and ET2).
   */
  static calculateRecovery(stamina: number): number {
    // Recover 0.15 to 0.60 units based on starting stamina (0..9)
    return 0.15 + (Math.max(0, stamina) / 9) * 0.45;
  }

  /**
   * Penalty specific multiplier: Ignores stamina, high experience bonus.
   */
  static calculatePenaltyMultiplier(status: number, exp: number): number {
    const statusFactor = ConditionSystem.statusCurve(status);

    // 2. Experience Factor (Base + Hyperbolic, penalty-specific cap)
    const expFactor = ConditionSystem.expFactor(
      exp, this.E_BASE_BONUS, this.PENALTY_E_LIMIT, this.E_GROWTH_K,
    );

    return Math.round(statusFactor * expFactor * 1000) / 1000;
  }

  /**
   * Returns only the fitness factor (0–1) based on current vs start stamina.
   * Does NOT include form or experience.
   */
  static getFitnessFactor(currentFit: number, startFit: number): number {
    const fitnessFactor = ConditionSystem.computeFitnessFactor(
      currentFit,
      startFit,
    );

    return Math.round(fitnessFactor * 1000) / 1000;
  }

  /**
   * Combined multiplier + fitness factor in a single call.
   *
   * `generateSnapshotEvent.mapPlayerStates` was previously calling
   * `getFitnessFactor` and `calculateMultiplier` back-to-back, which
   * recomputed the same `consumed / buffer / exp(-F_LAMBDA *
   * overdraftRatio)` block twice per player per snapshot (~22 × 18
   * = 400 calls per match). This variant computes the fitness
   * factor once, then folds it into the multiplier so both come
   * out of a single branch. Wire-format unchanged.
   */
  static getMultiplierWithFitnessFactor(
    currentFit: number,
    startFit: number,
    status: number,
    exp: number,
  ): { multiplier: number; fitnessFactor: number } {
    // 1. Experience Factor (Base + Hyperbolic Saturation) — same
    //    formula as `calculateMultiplier`.
    const expFactor = ConditionSystem.expFactor(
      exp, this.E_BASE_BONUS, this.E_LIMIT_BONUS, this.E_GROWTH_K,
    );

    // 2. Status/Form Factor (exponential saturation): same curve as
    //    calculateMultiplier.
    const statusFactor = ConditionSystem.statusCurve(status);

    // 3. Fitness Factor (Exponential Decay) — once, shared
    //    between the returned `fitnessFactor` and the multiplier.
    const fitnessFactor = ConditionSystem.computeFitnessFactor(
      currentFit,
      startFit,
    );

    const multiplier = Math.round(
      fitnessFactor * statusFactor * expFactor * 1000,
    ) / 1000;
    return {
      multiplier,
      fitnessFactor: Math.round(fitnessFactor * 1000) / 1000,
    };
  }
}
