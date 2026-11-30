import { FanEntity } from '../entities/fan.entity';
import {
  PROMOTED_SEASON_EXPECTATION,
  RELEGATED_SEASON_EXPECTATION,
  resolveNextSeasonExpectation,
} from './fan-expectation';

/**
 * Tier-step rewards and season rollover rules applied to a team's `FanEntity`.
 *
 * Pure functions — mutate the passed `fan` in place and return it (for chaining).
 * The caller is responsible for `await fanRepo.save(fan)` afterwards.
 *
 * ## Why pure (no DB, no service)?
 *
 * - Called from `PromotionRelegationService.swapTeamLeague` (Orchestrator),
 *   which is the single funnel for every `team.leagueId` mutation
 *   (direct promote/relegate + playoff-result swap).
 * - `applySeasonStayExpectation` is called by `SeasonTransitionService` for
 *   clubs staying in the same tier across a season boundary.
 * - Keeps the math testable without standing up a Nest container.
 */

/** Promotion (tier up) — fans +10%, fanEmotion +20, recentForm cleared, expectation resets to Survival (2). */
export function applyPromotionReward(fan: FanEntity): FanEntity {
  fan.totalFans = Math.floor(fan.totalFans * 1.1);
  fan.fanEmotion = Math.min(100, fan.fanEmotion + 20);
  fan.recentForm = '';
  fan.seasonsInTier = 1;
  fan.seasonExpectation = PROMOTED_SEASON_EXPECTATION;
  return fan;
}

/** Relegation (tier down) — fans −10%, fanEmotion −20, recentForm cleared, expectation jumps to Title or Bust (7). */
export function applyRelegationReward(fan: FanEntity): FanEntity {
  fan.totalFans = Math.floor(fan.totalFans * 0.9);
  fan.fanEmotion = Math.max(0, fan.fanEmotion - 20);
  fan.recentForm = '';
  fan.seasonsInTier = 1;
  fan.seasonExpectation = RELEGATED_SEASON_EXPECTATION;
  return fan;
}

/**
 * Season boundary rollover for a club that stayed in the same tier.
 * Increments `seasonsInTier` and updates `seasonExpectation` (1..7) based
 * on tenure, last season's final standing, and smooth cooling from prior peaks.
 */
export function applySeasonStayExpectation(
  fan: FanEntity,
  lastSeasonPosition?: number | null,
): FanEntity {
  const nextSeasonsInTier = Math.max(1, (fan.seasonsInTier || 1) + 1);
  fan.seasonsInTier = nextSeasonsInTier;
  fan.seasonExpectation = resolveNextSeasonExpectation({
    currentExpectation: fan.seasonExpectation ?? 1,
    nextSeasonsInTier,
    lastSeasonPosition,
  });
  return fan;
}
