import { Player } from '../../types/player.types';
import { TacticalPlayer } from '../types/simulation.types';
import {
  getActiveSpecialty,
  getRoleFit,
  getTierTriggerWeight,
  resolveRoleGroup,
} from './specialty-v3.config';

/**
 * Dynamic per-match budget & cooldown controller for Specialty v3.
 *
 * Uses the Michaelis-Menten saturation curve on live on-pitch effective
 * specialty weight $W$:
 *
 *   $$E_{\text{pro}}(W) = E_{\max,\text{pro}} \cdot \frac{W}{W + K}$$
 *   $$E_{\text{neg}}(W) = E_{\max,\text{neg}} \cdot \frac{W}{W + K}$$
 *
 * Together with Track B counterfactual overrides (whose natural probability
 * mass comes from $p_{\text{with}} - p_{\text{base}}$), total visible
 * specialty events scale cleanly with on-pitch specialist density:
 *   - Scarce (1–2 specialists):  < 1 / match
 *   - Typical (3–5 per side):    ~ 2 / match
 *   - Full-spec (20–22 total):   3–4 / match
 */
export class SpecialtyV3Budget {
  static readonly HALF_SAT_K = 60;
  static readonly E_MAX_PROACTIVE = 7.8;
  static readonly E_MAX_NEGATIVE = 0.95;

  static readonly MAX_PROACTIVE_PER_MATCH = 5;
  static readonly MAX_PROACTIVE_PER_PLAYER = 2;
  static readonly PLAYER_COOLDOWN_MINUTES = 5;
  static readonly MAX_OVERRIDES_PER_TEAM = 3;
  static readonly MAX_NEGATIVE_PER_MATCH = 2;
  static readonly MAX_NEGATIVE_PER_PLAYER = 1;

  private proactiveCount = 0;
  private overridesHome = 0;
  private overridesAway = 0;
  private negativeCount = 0;

  private readonly playerProactiveCount = new Map<number, number>();
  private readonly playerLastProactiveMinute = new Map<number, number>();
  private readonly playerNegativeCount = new Map<number, number>();

  /**
   * Compute live effective specialty weight $W$ across non-sent-off players.
   */
  computeEffectiveWeight(
    homePlayers: readonly TacticalPlayer[],
    awayPlayers: readonly TacticalPlayer[],
  ): number {
    let total = 0;
    const accumulate = (list: readonly TacticalPlayer[]) => {
      for (const tp of list) {
        if (tp.isSentOff) continue;
        const spec = getActiveSpecialty(tp.player as Player);
        if (!spec) continue;
        const roleGroup = resolveRoleGroup(tp.positionKey, tp.lineupSlotKey);
        const fit = getRoleFit(spec.code, roleGroup);
        if (fit <= 0) continue;
        total += getTierTriggerWeight(spec.tier) * fit;
      }
    };
    accumulate(homePlayers);
    accumulate(awayPlayers);
    return total;
  }

  /**
   * Conditional probability that a key-moment tick upgrades into a Track A
   * proactive signature event.
   */
  getProactivePerMomentProb(
    W: number,
    minute: number,
    momentsCount: number = 20,
  ): number {
    if (W <= 0) return 0;
    if (this.proactiveCount >= SpecialtyV3Budget.MAX_PROACTIVE_PER_MATCH) {
      return 0;
    }
    const expectedPro =
      (SpecialtyV3Budget.E_MAX_PROACTIVE * W) /
      (W + SpecialtyV3Budget.HALF_SAT_K);
    const pace = minute >= 70 ? 1.15 : 0.95;
    const raw = (expectedPro / Math.max(1, momentsCount)) * pace;
    return Math.min(0.45, Math.max(0, raw));
  }

  /**
   * Conditional probability that a key-moment tick triggers a Track C
   * negative specialty event.
   */
  getNegativePerMomentProb(
    W: number,
    weatherNegMult: number,
    momentsCount: number = 20,
  ): number {
    if (W <= 0) return 0;
    if (this.negativeCount >= SpecialtyV3Budget.MAX_NEGATIVE_PER_MATCH) {
      return 0;
    }
    const expectedNeg =
      ((SpecialtyV3Budget.E_MAX_NEGATIVE * W) /
        (W + SpecialtyV3Budget.HALF_SAT_K)) *
      weatherNegMult;
    const raw = expectedNeg / Math.max(1, momentsCount);
    return Math.min(0.18, Math.max(0, raw));
  }

  canPlayerTriggerProactive(playerId: number, minute: number): boolean {
    if (this.proactiveCount >= SpecialtyV3Budget.MAX_PROACTIVE_PER_MATCH) {
      return false;
    }
    const count = this.playerProactiveCount.get(playerId) ?? 0;
    if (count >= SpecialtyV3Budget.MAX_PROACTIVE_PER_PLAYER) {
      return false;
    }
    const lastMinute = this.playerLastProactiveMinute.get(playerId);
    if (
      lastMinute !== undefined &&
      minute - lastMinute < SpecialtyV3Budget.PLAYER_COOLDOWN_MINUTES
    ) {
      return false;
    }
    return true;
  }

  recordProactiveTrigger(playerId: number, minute: number): void {
    this.proactiveCount += 1;
    this.playerProactiveCount.set(
      playerId,
      (this.playerProactiveCount.get(playerId) ?? 0) + 1,
    );
    this.playerLastProactiveMinute.set(playerId, minute);
  }

  canEmitOverride(side: 'home' | 'away'): boolean {
    const cur = side === 'home' ? this.overridesHome : this.overridesAway;
    return cur < SpecialtyV3Budget.MAX_OVERRIDES_PER_TEAM;
  }

  recordOverride(side: 'home' | 'away'): void {
    if (side === 'home') this.overridesHome += 1;
    else this.overridesAway += 1;
  }

  canPlayerTriggerNegative(playerId: number): boolean {
    if (this.negativeCount >= SpecialtyV3Budget.MAX_NEGATIVE_PER_MATCH) {
      return false;
    }
    const count = this.playerNegativeCount.get(playerId) ?? 0;
    return count < SpecialtyV3Budget.MAX_NEGATIVE_PER_PLAYER;
  }

  recordNegativeTrigger(playerId: number): void {
    this.negativeCount += 1;
    this.playerNegativeCount.set(
      playerId,
      (this.playerNegativeCount.get(playerId) ?? 0) + 1,
    );
  }

  getCounts() {
    return {
      proactive: this.proactiveCount,
      overridesHome: this.overridesHome,
      overridesAway: this.overridesAway,
      negative: this.negativeCount,
      total:
        this.proactiveCount +
        this.overridesHome +
        this.overridesAway +
        this.negativeCount,
    };
  }
}
