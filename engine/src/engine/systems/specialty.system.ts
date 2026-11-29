/**
 * Specialty v3 retained baseline shim.
 *
 * The v2 pooled multipliers and passive hook table (`BASE_EFFECTS`,
 * `teamSampledEventMultiplier`, `teamProductEventMultiplier`, etc.) have been
 * replaced by the event-driven Specialty v3 system (`specialty-v3.config.ts`,
 * `specialty-v3.budget.ts`, `specialty-v3.resolver.ts`).
 *
 * Only `injuryChanceMultiplier` (PHYSICAL_BEAST global robustness) remains as
 * a pure helper here for external callers.
 */
import { Player } from '../../types/player.types';
import { getPhysicalBeastInjuryMultiplier } from './specialty-v3.config';

export const injuryChanceMultiplier = (player: Player): number =>
  getPhysicalBeastInjuryMultiplier(player);
