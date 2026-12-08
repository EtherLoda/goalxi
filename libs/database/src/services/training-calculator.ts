/**
 * Training Calculator - Pure calculation logic for training system
 * No database or NestJS dependencies - shareable between API and Settlement
 *
 * NEW Training Model:
 * - All players receive stamina recovery: staminaIntensity × 0.5 × fitnessCoachBonus
 * - Only assigned players receive specialized training:
 *   (1 - staminaIntensity) × assignedCoachBonus × BASE × ageFactor × exposure
 * - Specialized training is bounded to the assigned coach's category.
 *
 * Coach limits:
 * - Max 2 specialized coaches per team (strength/psychology/technical/
 *   set-piece/goalkeeper; FITNESS_COACH and TEAM_DOCTOR are not assignable)
 * - Each outfield specialized coach can train max 3 players; goalkeeper coach max 2 players
 * - A player can be assigned to at most one coach
 * - Fitness coach provides stamina recovery bonus
 */

import { PlayerSkills, TrainingCategory } from '../entities/player.entity';
import { StaffEntity, StaffRole } from '../entities/staff.entity';
import {
    TRAINING_SETTINGS,
    getAgeTrainingFactor,
    getSkillUpgradeCost,
    getSkillTrainingSpeed,
} from '../constants/training.constants';
import { PEAK_AGE, calculateTrainingEffect } from './stamina-calculator';

export { TrainingCategory } from '../entities/player.entity';

export interface SkillGain {
    skill: string;
    levels: number;
}

export interface TrainingResult {
    playerId: number;
    weeklyPoints: number;
    skillsGained: SkillGain[];
    totalPointsSpent: number;
}

/**
 * Minimal coach data the shared weekly-points helper needs. Decoupled
 * from the `StaffEntity` shape so the helper stays pure and can be
 * unit-tested without a TypeORM context.
 *
 * `trainedSkill` is optional because `StaffEntity.trainedSkill` is
 * itself optional (TypeORM `nullable: true` produces `string |
 * undefined`). The helper passes it through to
 * `applySpecializedTraining` which already accepts both null and
 * undefined.
 */
export interface CoachAssignmentInput {
    level: number;
    trainedSkill?: string | null;
}

/**
 * Calculate fitness coach bonus for stamina recovery.
 * Only the specialized FITNESS_COACH contributes.
 */
export function calculateFitnessCoachBonus(staffList: StaffEntity[]): number {
    const activeStaff = staffList.filter(s => s.isActive);

    const fitnessCoach = activeStaff.find(s => s.role === StaffRole.FITNESS_COACH);
    const fitnessBonus = fitnessCoach
        ? fitnessCoach.level * TRAINING_SETTINGS.COACH_BONUS_PER_LEVEL
        : 0;

    return 1 + fitnessBonus;
}

/**
 * Calculate assigned coach bonus for specialized training.
 * Only the assigned coach contributes.
 */
export function calculateAssignedCoachBonus(
    _staffList: StaffEntity[],
    assignedCoachLevel: number,
): number {
    // Assigned specialized coach bonus
    const assignedBonus = assignedCoachLevel * TRAINING_SETTINGS.COACH_BONUS_PER_LEVEL;

    return 1 + assignedBonus;
}

export const SENIOR_OUTFIELD_FULL_EXPOSURE_MINUTES = 180;
export const SENIOR_GK_FULL_EXPOSURE_MINUTES = 90;

/**
 * Minutes of official senior matches required for 100% weekly training exposure.
 * Goalkeepers only occupy 1 pitch slot per match (270 min/week across 3 league matches),
 * so 90 minutes (1 full match) grants full exposure; outfielders require 180 minutes.
 */
export function getSeniorFullExposureMinutes(isGoalkeeper: boolean = false): number {
    return isGoalkeeper
        ? SENIOR_GK_FULL_EXPOSURE_MINUTES
        : SENIOR_OUTFIELD_FULL_EXPOSURE_MINUTES;
}

/**
 * Appearance exposure for a training week.
 *
 * `0.2 + 0.8 × min(1, minutes / fullMinutes)`: a player with no recent minutes
 * still trains at 20% effectiveness; 180+ minutes (outfield) or 90+ minutes
 * (goalkeeper) in the window is the full 100%.
 */
export function calculateMatchExposure(
    recentMatchMinutes: number,
    isGoalkeeper: boolean = false,
): number {
    const minutes = Number.isFinite(recentMatchMinutes)
        ? Math.max(0, recentMatchMinutes)
        : 0;
    const fullMinutes = getSeniorFullExposureMinutes(isGoalkeeper);
    return 0.2 + 0.8 * Math.min(1, minutes / fullMinutes);
}

/**
 * Calculate specialized training points for an assigned player
 * Formula: (1 - staminaIntensity) × assignedCoachBonus × BASE × ageFactor × exposure
 */
export function calculateSpecializedTrainingPoints(
    age: number,
    staminaIntensity: number,
    assignedCoachBonus: number,
    exposure: number = 1,
): number {
    const ageFactor = getAgeTrainingFactor(age);
    const basePoints = TRAINING_SETTINGS.BASE_WEEKLY_TRAINING;

    const points = (1 - staminaIntensity)
        * assignedCoachBonus
        * basePoints
        * ageFactor
        * exposure;

    return Math.round(points * 100) / 100;
}

/**
 * Sum the weekly training points a player would receive from one or
 * more coach assignments. Pure — does NOT mutate skills. Used by
 * both the API preview (`api/training/training.service.ts`) and the
 * orchestrator worker (`orchestrator/processors/training.processor.ts`)
 * so the number shown to the manager and the number actually applied
 * can never drift.
 *
 * `assignments` may be empty — the function then returns 0.
 */
export function computeWeeklyTrainingPoints(
    age: number,
    staminaIntensity: number,
    assignments: CoachAssignmentInput[],
    recentMatchMinutes: number = 0,
    isGoalkeeper: boolean = false,
): number {
    const exposure = calculateMatchExposure(recentMatchMinutes, isGoalkeeper);
    let total = 0;
    for (const a of assignments) {
        const bonus =
            1 + a.level * TRAINING_SETTINGS.COACH_BONUS_PER_LEVEL;
        total += calculateSpecializedTrainingPoints(
            age,
            staminaIntensity,
            bonus,
            exposure,
        );
    }
    return Math.round(total * 100) / 100;
}

/**
 * Calculate weekly stamina gain for a player (native 0–8.99 scale).
 * Delegates directly to `calculateTrainingEffect` in `stamina-calculator.ts`
 * so the continuous decimal-age curve stays a single source of truth.
 */
export function calculateStaminaGain(
    staminaIntensity: number,
    fitnessCoachBonus: number,
    age: number = PEAK_AGE,
): number {
    return calculateTrainingEffect(staminaIntensity, fitnessCoachBonus, age);
}

/**
 * Get player skill keys for a player type
 */
export function getPlayerSkillKeys(isGoalkeeper: boolean): string[] {
    if (isGoalkeeper) {
        return ['pace', 'strength', 'reflexes', 'handling', 'aerial', 'positioning', 'composure', 'freeKicks', 'penalties'];
    }
    return ['pace', 'strength', 'finishing', 'passing', 'dribbling', 'defending', 'positioning', 'composure', 'freeKicks', 'penalties'];
}

/**
 * Get skill level from player skills object
 */
export function getSkillLevel(skills: PlayerSkills, key: string): number {
    for (const category of Object.values(skills)) {
        if (category && typeof category === 'object' && key in category) {
            return (category as Record<string, number>)[key];
        }
    }
    return 0;
}

/**
 * Set skill level on player skills object
 */
export function setSkillLevel(
    skills: PlayerSkills,
    key: string,
    level: number,
): void {
    for (const category of Object.keys(skills)) {
        if (skills[category] && key in skills[category]) {
            (skills[category] as Record<string, number>)[key] = level;
            return;
        }
    }
}

/**
 * Distribute training points to ONE skill
 * Points are converted to skill fractional levels without waste
 *
 * `allowedSkills` narrows the candidate pool to the assigned coach's
 * category (e.g. a STRENGTH_COACH can only train pace/strength).
 * When omitted, every skill below potential is eligible.
 */

/**
 * Estimate how many weekly ticks are needed before a target skill reaches
 * its next whole level. `weeklyPoints` must already include the player's
 * appearance exposure. Returns null when the skill cannot gain another
 * whole level (at/near potential, no points, or unknown target).
 */
export function estimateWeeksToNextSkillLevel(
    currentLevel: number,
    potentialLevel: number,
    weeklyPoints: number,
    skillKey: string,
): number | null {
    if (!Number.isFinite(currentLevel) || !Number.isFinite(potentialLevel)) {
        return null;
    }
    if (!Number.isFinite(weeklyPoints) || weeklyPoints <= 0) {
        return null;
    }

    const nextLevel = Math.floor(currentLevel) + 1;
    if (nextLevel > potentialLevel + 1e-9) {
        return null;
    }

    const skillSpeed = getSkillTrainingSpeed(skillKey);
    const upgradeCost = getSkillUpgradeCost(Math.floor(currentLevel)) / skillSpeed;
    const levelsToNextInteger = nextLevel - currentLevel;
    const pointsNeeded = upgradeCost * levelsToNextInteger;

    return Math.max(1, Math.ceil(pointsNeeded / weeklyPoints - 1e-9));
}

export function distributeTrainingPoints(
    currentSkills: PlayerSkills,
    potentialSkills: PlayerSkills,
    totalPoints: number,
    isGoalkeeper: boolean,
    trainingSkill?: string | null,
    allowedSkills?: string[],
): { gains: SkillGain[]; totalSpent: number } {
    const gains: SkillGain[] = [];
    let totalSpent = 0;

    const skillKeys = getPlayerSkillKeys(isGoalkeeper);
    const allowed = allowedSkills ? new Set(allowedSkills) : null;

    // Filter skills that haven't reached potential
    const eligibleKeys = skillKeys.filter(key => {
        if (allowed && !allowed.has(key)) {
            return false;
        }
        const currentLevel = getSkillLevel(currentSkills, key);
        const potentialLevel = getSkillLevel(potentialSkills, key);
        return currentLevel < potentialLevel;
    });

    if (eligibleKeys.length === 0 || totalPoints <= 0) {
        return { gains, totalSpent };
    }

    const DECIMAL_PLACES = 4;
    const SCALE = Math.pow(10, DECIMAL_PLACES);
    const EPSILON = 1e-6;

    // Spend points on the preferred skill first; if that skill caps at its
    // potential mid-week, spill the remaining points into another eligible
    // skill in the same allowed category instead of discarding them.
    const remainingPool = [...eligibleKeys];
    let remainingPoints = totalPoints;
    let preferredSkill = trainingSkill ?? null;

    while (remainingPoints > EPSILON && remainingPool.length > 0) {
        let selectedIndex: number;
        if (preferredSkill && remainingPool.includes(preferredSkill)) {
            selectedIndex = remainingPool.indexOf(preferredSkill);
            preferredSkill = null;
        } else {
            selectedIndex = Math.floor(Math.random() * remainingPool.length);
        }
        const [selectedKey] = remainingPool.splice(selectedIndex, 1);

        const oldLevel = getSkillLevel(currentSkills, selectedKey);
        let currentLevel = oldLevel;
        const potentialLevel = getSkillLevel(potentialSkills, selectedKey);
        const skillSpeed = getSkillTrainingSpeed(selectedKey);
        let spentOnSkill = 0;

        while (remainingPoints > EPSILON && currentLevel < potentialLevel - EPSILON) {
            const currentIntegerLevel = Math.floor(currentLevel);
            const nextIntegerLevel = currentIntegerLevel + 1;
            const stepTarget = Math.min(nextIntegerLevel, potentialLevel);
            const levelsToStep = stepTarget - currentLevel;

            if (levelsToStep <= EPSILON) {
                currentLevel = stepTarget;
                break;
            }

            const upgradeCost = getSkillUpgradeCost(currentIntegerLevel) / skillSpeed;
            const pointsNeededForStep = upgradeCost * levelsToStep;

            if (remainingPoints < pointsNeededForStep) {
                const fractionalProgress = remainingPoints / upgradeCost;
                const newLevel = currentLevel + fractionalProgress;
                currentLevel = Math.min(
                    potentialLevel,
                    Math.round(newLevel * SCALE) / SCALE,
                );
                totalSpent += remainingPoints;
                spentOnSkill += remainingPoints;
                remainingPoints = 0;
            } else {
                remainingPoints -= pointsNeededForStep;
                totalSpent += pointsNeededForStep;
                spentOnSkill += pointsNeededForStep;
                currentLevel = Math.round(stepTarget * SCALE) / SCALE;
            }
        }

        if (spentOnSkill > 0 || currentLevel > oldLevel) {
            setSkillLevel(currentSkills, selectedKey, currentLevel);
            const levelsGained = Math.max(
                0,
                Math.floor(currentLevel) - Math.floor(oldLevel),
            );
            gains.push({ skill: selectedKey, levels: levelsGained });
        }
    }

    return { gains, totalSpent };
}

/**
 * Apply specialized training to a player for given weeks
 */
export function applySpecializedTraining(
    playerId: number,
    age: number,
    currentSkills: PlayerSkills,
    potentialSkills: PlayerSkills,
    isGoalkeeper: boolean,
    staminaIntensity: number,
    assignedCoachBonus: number,
    weeksElapsed: number = 1,
    trainingSkill?: string | null,
    allowedSkills?: string[],
    exposure: number = 1,
): TrainingResult {
    const weeklyPoints = calculateSpecializedTrainingPoints(
        age,
        staminaIntensity,
        assignedCoachBonus,
        exposure,
    );

    if (weeklyPoints === 0) {
        return {
            playerId,
            weeklyPoints: 0,
            skillsGained: [],
            totalPointsSpent: 0,
        };
    }

    const totalPoints = weeklyPoints * weeksElapsed;
    const result = distributeTrainingPoints(
        currentSkills,
        potentialSkills,
        totalPoints,
        isGoalkeeper,
        trainingSkill,
        allowedSkills,
    );

    return {
        playerId,
        weeklyPoints,
        skillsGained: result.gains,
        totalPointsSpent: result.totalSpent,
    };
}

// Note: the historical `applyYouthCoachCategoryTraining` helper was
// removed together with the YOUTH_COACH staff role. Senior coaches
// train via `applySpecializedTraining` only — a single skill per week,
// driven by `StaffEntity.trainedSkill`.
