/**
 * Simulation-specific player types.
 * Defines the flat attribute structure used by the match engine.
 * The mapping from PlayerEntity.currentSkills (nested JSONB) to this structure
 * is centralized here — if the DB schema changes, only this file needs updating.
 */

import { PlayerEntity } from '../entities/player.entity';

// Field path: how to access each attribute inside PlayerSkills JSONB
const FIELD_MAP = {
    pace: ['physical', 'pace'],
    strength: ['physical', 'strength'],
    positioning: ['mental', 'positioning'],
    composure: ['mental', 'composure'],
    freeKicks: ['setPieces', 'freeKicks'],
    penalties: ['setPieces', 'penalties'],
    finishing: ['technical', 'finishing'],
    passing: ['technical', 'passing'],
    dribbling: ['technical', 'dribbling'],
    defending: ['technical', 'defending'],
    // GK
    gk_reflexes: ['technical', 'reflexes'],
    gk_handling: ['technical', 'handling'],
    gk_aerial: ['technical', 'aerial'],
} as const;

function getIn(obj: any, path: readonly string[]): number {
    let cur = obj;
    for (const key of path) {
        if (cur == null) return 0;
        cur = cur[key];
    }
    return typeof cur === 'number' ? cur : 0;
}

function computeOverall(skills: any): number {
    let total = 0;
    let count = 0;
    for (const category of Object.values(skills ?? {})) {
        if (category && typeof category === 'object') {
            for (const value of Object.values(category)) {
                if (typeof value === 'number') {
                    total += value;
                    count++;
                }
            }
        }
    }
    return count > 0 ? Math.round((total / count) * 5) : 50;
}

export interface SimulationPlayerAttributes {
    pace: number;
    strength: number;
    positioning: number;
    composure: number;
    freeKicks: number;
    penalties: number;
    finishing: number;
    passing: number;
    dribbling: number;
    defending: number;
    gk_reflexes?: number;
    gk_handling?: number;
    gk_aerial?: number;
    abilities?: PlayerAbility[];  // legacy v1 single-ability list (deprecated, see coreSpecialty)
    /**
     * v2 core specialty code. Replaces the v1 `abilities` array for
     * engine-hook lookups. NULL = no specialty.
     *
     * Note: we type as `string` here (not the ActiveCoreSpecialty
     * union) because the engine package depends on `@goalxi/database`
     * but we want to avoid a circular import with the constants file
     * where the union lives. The simulator does a runtime check via
     * `isActiveSpecialty()` before applying tier multipliers.
     */
    coreSpecialty?: string | null;
    coreSpecialtyTier?: 'DIAMOND' | 'GOLD' | 'SILVER';
}

export type PlayerAbility =
    | 'HEADER'
    | 'LPASS'
    | 'CROSS'
    | 'DRBLE'
    | 'LSHT'
    | 'CLUCH'
    | 'TACKL'
    | 'PSAVE'
    | 'CNTR'
    | 'REBND'
    | 'FSTRT';

export interface SimulationPlayer {
    id: number;
    name: string;
    position: string;
    attributes: SimulationPlayerAttributes;
    currentStamina: number;
    form: number;
    experience: number;
    exactAge: [number, number];
    overall?: number; // Snapshots use player.overall || 50
    /**
     * Injury penalty factor (0-1).
     * 1.0 = full ability, 0.95 = 95% ability when minor injury (recovering).
     * If currentInjuryValue > threshold (estimated >7 days recovery), player cannot play.
     */
    injuryPenalty?: number;
}

/**
 * Calculate injury penalty based on injury state.
 * - null: full ability (100%)
 * - 'minor': can play at 95%
 * - 'severe': cannot play (0%)
 */
export function calculateInjuryPenalty(
    injuryState: string | null | undefined,
    currentInjuryValue: number,
): number {
    if (!injuryState) {
        return 1.0; // No injury, full ability
    }

    if (injuryState === 'minor') {
        return 0.95; // Recovering, can play at 95%
    }

    // 'severe' or other states - cannot play
    return 0;
}

/**
 * Convert a PlayerEntity to the flat SimulationPlayer structure.
 * All field path mappings are defined in FIELD_MAP above — single source of truth.
 */
export function toSimulationPlayer(entity: PlayerEntity): SimulationPlayer {
    const skills = entity.currentSkills ?? {};

    const attributes: SimulationPlayerAttributes = {
        pace: getIn(skills, FIELD_MAP.pace),
        strength: getIn(skills, FIELD_MAP.strength),
        positioning: getIn(skills, FIELD_MAP.positioning),
        composure: getIn(skills, FIELD_MAP.composure),
        freeKicks: getIn(skills, FIELD_MAP.freeKicks),
        penalties: getIn(skills, FIELD_MAP.penalties),
        finishing: getIn(skills, FIELD_MAP.finishing),
        passing: getIn(skills, FIELD_MAP.passing),
        dribbling: getIn(skills, FIELD_MAP.dribbling),
        defending: getIn(skills, FIELD_MAP.defending),
    };

    if (entity.isGoalkeeper) {
        (attributes as any).gk_reflexes = getIn(skills, FIELD_MAP.gk_reflexes);
        (attributes as any).gk_handling = getIn(skills, FIELD_MAP.gk_handling);
        (attributes as any).gk_aerial = getIn(skills, FIELD_MAP.gk_aerial);
    }

    const rawAbilities = (skills as any)?.abilities;
    if (Array.isArray(rawAbilities)) {
        attributes.abilities = rawAbilities;
    }

    // v2 core specialty — primary path. Legacy `abilities` array is
    // kept above for backwards compat but new code should read this.
    if (entity.coreSpecialty != null) {
        attributes.coreSpecialty = entity.coreSpecialty;
        attributes.coreSpecialtyTier = entity.coreSpecialtyTier ?? 'SILVER';
    }

    return {
        id: entity.id,
        name: entity.name,
        position: entity.isGoalkeeper ? 'GK' : 'ST',
        attributes,
        currentStamina: entity.stamina ?? 4.5,
        form: entity.form ?? 5.0,
        experience: entity.experience ?? 10,
        overall: computeOverall(skills),
        exactAge: entity.getExactAge(),
        injuryPenalty: calculateInjuryPenalty(entity.injuryState, entity.currentInjuryValue ?? 0),
    };
}

/**
 * Convert a youth `PlayerEntity` (where `isYouth = true`) to the flat
 * SimulationPlayer structure. After RFC 0001 there is no separate
 * YouthPlayerEntity — youth players are PlayerEntity rows that
 * happen to have `isYouth = true`. The match engine doesn't care
 * about that flag; it just reads current_skills.
 */
export function toSimulationYouthPlayer(entity: PlayerEntity): SimulationPlayer {
    const skills = entity.currentSkills ?? {};
    // Youth exact age is computed from createdDay; no real birthday math.
    const exactAge: [number, number] = entity.getExactAge();

    const attributes: SimulationPlayerAttributes = {
        pace: getIn(skills, FIELD_MAP.pace),
        strength: getIn(skills, FIELD_MAP.strength),
        positioning: getIn(skills, FIELD_MAP.positioning),
        composure: getIn(skills, FIELD_MAP.composure),
        freeKicks: getIn(skills, FIELD_MAP.freeKicks),
        penalties: getIn(skills, FIELD_MAP.penalties),
        finishing: getIn(skills, FIELD_MAP.finishing),
        passing: getIn(skills, FIELD_MAP.passing),
        dribbling: getIn(skills, FIELD_MAP.dribbling),
        defending: getIn(skills, FIELD_MAP.defending),
    };

    if (entity.isGoalkeeper) {
        (attributes as any).gk_reflexes = getIn(skills, FIELD_MAP.gk_reflexes);
        (attributes as any).gk_handling = getIn(skills, FIELD_MAP.gk_handling);
        (attributes as any).gk_aerial = getIn(skills, FIELD_MAP.gk_aerial);
    }

    const rawAbilities = (skills as any)?.abilities;
    if (Array.isArray(rawAbilities)) {
        attributes.abilities = rawAbilities;
    }

    // v2 core specialty (same as toSimulationPlayer)
    if (entity.coreSpecialty != null) {
        attributes.coreSpecialty = entity.coreSpecialty;
        attributes.coreSpecialtyTier = entity.coreSpecialtyTier ?? 'SILVER';
    }

    // Youth players use defaults for stamina/form/experience

    return {
        id: entity.id,
        name: entity.name,
        position: entity.isGoalkeeper ? 'GK' : 'ST',
        attributes,
        currentStamina: 4.5, // default
        form: 5.0, // default
        experience: 5, // default
        overall: computeOverall(skills),
        exactAge,
        injuryPenalty: 1.0, // Youth players have no injury penalty
    };
}
