/**
 * Experience Calculator - Pure calculation logic for player experience system
 * No database or NestJS dependencies - shareable between API, Engine, and Settlement
 *
 * Storage invariant:
 * - `player.experience` (and `youth_player.experience`) stores **cumulative XP**
 *   (never reset on level-up). `ConditionSystem` reads this cumulative XP directly
 *   with `E_GROWTH_K = 100`, while display layers derive the 0-20+ integer level
 *   via `getExperienceLevel(xp)`.
 *
 * Experience gained from matches:
 * - Senior: experienceGain = MATCH_EXPERIENCE_CONFIG[matchType] × min(1, minutes / 90)
 * - Youth:  experienceGain = YOUTH_MATCH_EXPERIENCE (0.1) × min(1, minutes / 90)
 *
 * Level progression (linear cost, no cap):
 * - Level starts at 0 with 0 experience.
 * - cost(L) = 10 + 2L  →  XP needed to go from L to L+1
 *   L0→1: 10,  L1→2: 12,  L2→3: 14,  L3→4: 16,  ...
 * - Cumulative XP at L(N) = N² + 9N:
 *   L0: 0, L1: 10, L2: 22, L3: 36, L5: 70, L10: 190, L13: 286, L14: 322, L15: 360
 *   (12 full league seasons × 30 matches = 360 XP = exact L15).
 */

import { MatchType } from '../entities/match.entity';

export interface ExperienceResult {
    playerId: number;
    experienceBefore: number;
    experienceAfter: number;
    levelBefore: number;
    levelAfter: number;
    experienceGained: number;
}

/** Base XP per senior match type (for a full 90-minute appearance). */
export const MATCH_EXPERIENCE_CONFIG: Record<MatchType, number> = {
    [MatchType.LEAGUE]: 1.0,
    [MatchType.CUP]: 1.0,
    [MatchType.TOURNAMENT]: 0,
    [MatchType.FRIENDLY]: 0.1,
    [MatchType.NATIONAL_TEAM]: 5.0,
    [MatchType.PLAYOFF]: 2.0,
};

/** Base XP per full 90-minute youth academy match. */
export const YOUTH_MATCH_EXPERIENCE = 0.1;

/** Base XP cost for the first level-up (L0 → L1). */
export const EXPERIENCE_BASE_COST = 10;
/** Marginal XP cost per level — arithmetic-progression step. */
export const EXPERIENCE_STEP_COST = 2;

/**
 * Calculate experience upgrade cost for given level.
 * Returns the XP needed to advance from currentLevel to currentLevel + 1.
 *
 * Linear curve: cost(L) = BASE + STEP × L
 */
export function getExperienceUpgradeCost(currentLevel: number): number {
    return EXPERIENCE_BASE_COST + EXPERIENCE_STEP_COST * currentLevel;
}

/**
 * Cumulative XP threshold required to reach `level` (L0 = 0, L1 = 10, L2 = 22, ..., L15 = 360).
 */
export function getCumulativeExperienceForLevel(level: number): number {
    const safeLevel = Number.isFinite(level) ? Math.max(0, Math.floor(level)) : 0;
    // sum_{k=0}^{N-1} (10 + 2k) = 10N + N(N-1) = N^2 + 9N
    return (
        safeLevel * EXPERIENCE_BASE_COST +
        (EXPERIENCE_STEP_COST * safeLevel * (safeLevel - 1)) / 2
    );
}

/**
 * Get player level from cumulative experience.
 * Level starts at 0 with 0 experience. No upper cap.
 */
export function getExperienceLevel(totalExperience: number): number {
    if (!Number.isFinite(totalExperience) || totalExperience <= 0) {
        return 0;
    }
    let level = 0;
    let remaining = totalExperience;

    while (true) {
        const cost = getExperienceUpgradeCost(level);
        if (remaining < cost) {
            break;
        }
        remaining -= cost;
        level++;
    }

    return level;
}

/**
 * Calculate experience gained from a senior match.
 */
export function calculateMatchExperience(
    matchType: MatchType,
    minutesPlayed: number,
): number {
    const baseXP = MATCH_EXPERIENCE_CONFIG[matchType] ?? 0;
    const safeMinutes = Number.isFinite(minutesPlayed) ? Math.max(0, minutesPlayed) : 0;
    const minutesFactor = Math.min(1, safeMinutes / 90);
    return baseXP * minutesFactor;
}

/**
 * Calculate experience gained from a youth academy match (0.1 XP for full 90 min).
 */
export function calculateYouthMatchExperience(minutesPlayed: number): number {
    const safeMinutes = Number.isFinite(minutesPlayed) ? Math.max(0, minutesPlayed) : 0;
    const minutesFactor = Math.min(1, safeMinutes / 90);
    return Math.round(YOUTH_MATCH_EXPERIENCE * minutesFactor * 1000) / 1000;
}

/**
 * Roll initial cumulative XP for a newly generated youth academy candidate.
 * Uniformly spans Level 1 (10..21.9 XP) and Level 2 (22..34.0 XP) — 50/50 split
 * across L1 and L2, never starting at L0 or L3.
 */
export function rollYouthCandidateExperience(
    random: () => number = Math.random,
): number {
    const minXp = getCumulativeExperienceForLevel(1); // 10 (L1 start)
    const maxXp = getCumulativeExperienceForLevel(3) - 2; // 34 (upper L2, safely below L3=36)
    const r = Math.min(1, Math.max(0, random()));
    return Math.round((minXp + r * (maxXp - minXp)) * 10) / 10;
}

/**
 * Add experience to a player's cumulative XP total and report before/after levels.
 *
 * IMPORTANT: `experienceAfter` is the **cumulative** total (`current + added`),
 * never reset on level-up. Previously this subtracted level-up costs from
 * `experienceAfter`, which caused `simulation.processor.ts` to wipe a player's
 * XP back to 0 every 10 league matches since `PlayerEntity` only stores one
 * `experience` column.
 */
export function addExperience(
    playerId: number,
    currentExperience: number,
    experienceToAdd: number,
): ExperienceResult {
    const safeCurrent = Number.isFinite(currentExperience)
        ? Math.max(0, currentExperience)
        : 0;
    const safeAdd = Number.isFinite(experienceToAdd)
        ? Math.max(0, experienceToAdd)
        : 0;
    const levelBefore = getExperienceLevel(safeCurrent);
    const experienceAfter = Math.round((safeCurrent + safeAdd) * 1000) / 1000;
    const levelAfter = getExperienceLevel(experienceAfter);

    return {
        playerId,
        experienceBefore: safeCurrent,
        experienceAfter,
        levelBefore,
        levelAfter,
        experienceGained: safeAdd,
    };
}
