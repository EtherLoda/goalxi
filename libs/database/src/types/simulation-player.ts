/**
 * Simulation-specific player types.
 * Defines the flat attribute structure used by the match engine.
 * The mapping from PlayerEntity.currentSkills (nested JSONB) to this structure
 * is centralized here — if the DB schema changes, only this file needs updating.
 */

import { PlayerEntity } from '../entities/player.entity';
import { YouthPlayerEntity } from '../entities/youth-player.entity';
import { GAME_SETTINGS } from '../constants/game.constants';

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
        attributes.coreSpecialtyTier =
            (entity.coreSpecialtyTier as 'DIAMOND' | 'GOLD' | 'SILVER' | null) ??
            'SILVER';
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
        attributes.coreSpecialtyTier =
            (entity.coreSpecialtyTier as 'DIAMOND' | 'GOLD' | 'SILVER' | null) ??
            'SILVER';
    }

    // Youth players have fixed stamina & form = 6 (never fluctuate with training)

    return {
        id: entity.id,
        name: entity.name,
        position: entity.isGoalkeeper ? 'GK' : 'ST',
        attributes,
        currentStamina: YOUTH_FIXED_STAMINA,
        form: YOUTH_FIXED_FORM,
        experience: entity.experience ?? 5,
        overall: computeOverall(skills),
        exactAge,
        injuryPenalty: 1.0,
    };
}

/** Fixed stamina and form for every youth academy player in match simulation. */
export const YOUTH_FIXED_STAMINA = 6;
export const YOUTH_FIXED_FORM = 6;

/**
 * Convert an RFC 0002 `YouthPlayerEntity` (from `youth_player`) into the
 * flat `SimulationPlayer` expected by `MatchEngine`.
 *
 * Stamina and form are pinned to 6 — youth players do not carry training-driven
 * stamina or form columns and never fluctuate.
 */
export function toSimulationYouthPlayerFromAcademy(
    entity: YouthPlayerEntity,
): SimulationPlayer {
    const skills = entity.currentSkills ?? {};
    const age = entity.age;
    const ageDays = Math.max(0, entity.daysAlive - age * GAME_SETTINGS.DAYS_PER_YEAR);
    const exactAge: [number, number] = [age, ageDays];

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

    if (entity.coreSpecialty != null) {
        attributes.coreSpecialty = entity.coreSpecialty;
        attributes.coreSpecialtyTier =
            (entity.coreSpecialtyTier as 'DIAMOND' | 'GOLD' | 'SILVER' | null) ??
            'SILVER';
    }

    return {
        id: entity.id,
        name: entity.name,
        position: entity.isGoalkeeper ? 'GK' : (entity.position || 'ST'),
        attributes,
        currentStamina: YOUTH_FIXED_STAMINA,
        form: YOUTH_FIXED_FORM,
        experience: entity.experience ?? 10,
        overall: computeOverall(skills),
        exactAge,
        injuryPenalty: (entity.injuryWeeks ?? 0) > 0 ? 0 : 1.0,
    };
}

/**
 * Negative ID namespace for synthetic BOT sparring youth squads so they can
 * run through the full `MatchEngine` and `match_names` pipeline without ever
 * colliding with real `youth_player.id` rows (which are positive ints).
 */
export const YOUTH_SPARRING_ID_PREFIX = -100000;

export function isYouthSparringPlayerId(id: number): boolean {
    return Number.isInteger(id) && id <= YOUTH_SPARRING_ID_PREFIX;
}

const SPARRING_SLOTS: ReadonlyArray<{
    slot: string;
    isGk: boolean;
    zhName: string;
    latinName: string;
}> = [
    { slot: 'GK', isGk: true, zhName: '陪练门将 1号', latinName: 'Sparring GK 1' },
    { slot: 'LB', isGk: false, zhName: '陪练后卫 2号', latinName: 'Sparring DEF 2' },
    { slot: 'CBL', isGk: false, zhName: '陪练后卫 3号', latinName: 'Sparring DEF 3' },
    { slot: 'CB', isGk: false, zhName: '陪练后卫 4号', latinName: 'Sparring DEF 4' },
    { slot: 'RB', isGk: false, zhName: '陪练后卫 5号', latinName: 'Sparring DEF 5' },
    { slot: 'LM', isGk: false, zhName: '陪练中场 6号', latinName: 'Sparring MID 6' },
    { slot: 'CML', isGk: false, zhName: '陪练中场 7号', latinName: 'Sparring MID 7' },
    { slot: 'CM', isGk: false, zhName: '陪练中场 8号', latinName: 'Sparring MID 8' },
    { slot: 'RM', isGk: false, zhName: '陪练中场 9号', latinName: 'Sparring MID 9' },
    { slot: 'CFL', isGk: false, zhName: '陪练前锋 10号', latinName: 'Sparring FWD 10' },
    { slot: 'CFR', isGk: false, zhName: '陪练前锋 11号', latinName: 'Sparring FWD 11' },
    { slot: 'BENCH_GK', isGk: true, zhName: '陪练门将 12号', latinName: 'Sparring GK 12' },
    { slot: 'BENCH_CB', isGk: false, zhName: '陪练后卫 13号', latinName: 'Sparring DEF 13' },
    { slot: 'BENCH_FB', isGk: false, zhName: '陪练边卫 14号', latinName: 'Sparring FB 14' },
    { slot: 'BENCH_CM', isGk: false, zhName: '陪练中场 15号', latinName: 'Sparring MID 15' },
    { slot: 'BENCH_FW', isGk: false, zhName: '陪练前锋 16号', latinName: 'Sparring FWD 16' },
];

export interface YouthSparringSquad {
    formation: string;
    lineupV2: Record<string, number>;
    players: SimulationPlayer[];
    frozenNames: Record<string, { name: string; latinName: string }>;
}

/**
 * Deterministic 11+5 sparring youth squad for BOT opponents paired against
 * odd-man-out pool academies. Ordinary ~6.5 skills so an academy starter XI
 * gets a competitive match without needing real BOT `youth_player` rows.
 */
export function buildYouthSparringSquad(botTeamId: number): YouthSparringSquad {
    const baseOffset = YOUTH_SPARRING_ID_PREFIX - Math.abs(botTeamId) * 20;
    const lineupV2: Record<string, number> = {};
    const players: SimulationPlayer[] = [];
    const frozenNames: Record<string, { name: string; latinName: string }> = {};

    SPARRING_SLOTS.forEach((entry, idx) => {
        const id = baseOffset - (idx + 1);
        lineupV2[entry.slot] = id;
        frozenNames[String(id)] = {
            name: entry.zhName,
            latinName: entry.latinName,
        };
        const attributes: SimulationPlayerAttributes = {
            pace: 6.5,
            strength: 6.5,
            positioning: 6.5,
            composure: 6.5,
            freeKicks: 6.0,
            penalties: 6.0,
            finishing: 6.5,
            passing: 6.5,
            dribbling: 6.5,
            defending: 6.5,
            ...(entry.isGk
                ? { gk_reflexes: 6.5, gk_handling: 6.5, gk_aerial: 6.5 }
                : {}),
        };
        players.push({
            id,
            name: entry.zhName,
            position: entry.isGk ? 'GK' : entry.slot,
            attributes,
            currentStamina: YOUTH_FIXED_STAMINA,
            form: YOUTH_FIXED_FORM,
            experience: 15,
            overall: 6.5,
            exactAge: [16, 30],
            injuryPenalty: 1.0,
        });
    });

    return {
        formation: '4-4-2',
        lineupV2,
        players,
        frozenNames,
    };
}
