/**
 * Condition Calculator - pure form/condition model.
 *
 * Form is a slow, noisy, mean-reverting state. It deliberately does NOT
 * use match results, goals, opponent strength, table position or fan
 * emotion: those inputs make strong teams stronger and weak teams weaker.
 * The only match input is individual exposure (`recentMatchMinutes`).
 *
 * Every weekly tick selects approximately one third of a squad and
 * recalculates only those players. The selector weights by weeks since a
 * player's last form change, so a player cannot sit on the same value for
 * months merely because the random draw keeps missing them.
 */

import { GAME_SETTINGS } from '../constants/game.constants';

export const FORM_MIN = 1.0;
export const FORM_MAX = 5.99;

/**
 * Hidden target range. This is deliberately wider than the old 2.0-4.8:
 * a fully-fit, 90-minute, training-and-level-up week must be able to
 * settle at 5.0+, otherwise the top form band is unreachable in normal
 * play and only random shocks can touch it.
 */
export const FORM_TARGET_MIN = 2.0;
export const FORM_TARGET_MAX = 5.2;

/** Default share of a squad whose form is recalculated each week. */
export const FORM_WEEKLY_CHANGE_FRACTION = 1 / 3;

export interface FormUpdateInputs {
    /** Stable player identity used for the hidden personal baseline. */
    playerId: string | number;
    currentForm: number;
    /** Minutes accumulated since the previous weekly training tick. */
    recentMatchMinutes: number;
    /** Stamina AFTER this week's stamina update. */
    stamina: number;
    maxStamina: number;
    /** Whether the player was in the locked roster and actually trained. */
    trained: boolean;
    /** Integer skill levels gained this week (0 when none). */
    levelsGained: number;
    /** Any active injury (`currentInjuryValue > 0`). */
    injured: boolean;
    /** Mental composure, 1-20. */
    composure: number;
    experience: number;
}

export interface FormChangeCandidate {
    id: number;
    formLastChangedSeason: number;
    formLastChangedWeek: number;
}

export interface FormSelectionOptions {
    fraction?: number;
    random?: () => number;
}

function clamp(value: number, min: number, max: number): number {
    return Math.max(min, Math.min(max, value));
}

/** FNV-1a -> [0, 1). Stable per player, not exposed to clients. */
function stableUnit(seed: string): number {
    let hash = 2166136261;
    for (let i = 0; i < seed.length; i++) {
        hash ^= seed.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0) / 4294967296;
}

function getMatchSharpness(recentMatchMinutes: number): number {
    if (recentMatchMinutes >= 90) return 1.15;
    if (recentMatchMinutes >= 45) return 0.35;
    if (recentMatchMinutes > 0) return -0.15;
    return -0.55;
}

function getStaminaInfluence(stamina: number, maxStamina: number): number {
    const ratio = maxStamina > 0 ? stamina / maxStamina : 0;
    if (ratio >= 0.85) return 0.40;
    if (ratio >= 0.70) return 0.10;
    if (ratio >= 0.55) return -0.30;
    return -0.70;
}

function getTrainingInfluence(trained: boolean, levelsGained: number): number {
    // Only 6 players per squad can occupy specialized coach slots; everyone
    // else still participates in team fitness sessions, so lacking a
    // specialist coach is neutral (0) rather than a penalty.
    if (!trained) return 0;
    // Participation is the main signal. A level-up is a small confidence
    // nudge, capped so high-potential players cannot turn training into a
    // self-reinforcing form snowball.
    return 0.25 + (levelsGained > 0 ? 0.05 : 0);
}

function getInjuryInfluence(injured: boolean): number {
    return injured ? -0.55 : 0;
}

/**
 * Peak match-week boost: full match, high stamina, and uninjured.
 * Allows regular starters who are not in the 6-player specialist coach
 * slots to still reach the top form band (5.0+) organically, while a
 * specialist level-up adds a small extra nudge.
 */
function getEliteWeekInfluence(inputs: FormUpdateInputs): number {
    const staminaRatio =
        inputs.maxStamina > 0 ? inputs.stamina / inputs.maxStamina : 0;
    if (
        inputs.recentMatchMinutes >= 90 &&
        staminaRatio >= 0.85 &&
        !inputs.injured
    ) {
        return 0.45 + (inputs.trained && inputs.levelsGained > 0 ? 0.10 : 0);
    }
    return 0;
}

/**
 * Hidden target form for one player-week. Exposed for tests and for
 * debugging; never shown to players.
 */
export function calculateFormTarget(inputs: FormUpdateInputs): number {
    const base = 3.0 + (stableUnit(`form-base:${inputs.playerId}`) - 0.5) * 0.4;

    const target =
        base +
        getMatchSharpness(inputs.recentMatchMinutes) +
        getStaminaInfluence(inputs.stamina, inputs.maxStamina) +
        getTrainingInfluence(inputs.trained, inputs.levelsGained) +
        getInjuryInfluence(inputs.injured) +
        getEliteWeekInfluence(inputs);

    return clamp(target, FORM_TARGET_MIN, FORM_TARGET_MAX);
}

/**
 * One stochastic step toward the hidden target.
 *
 * `composure` and `experience` act as a hidden consistency trait: calm,
 * experienced players converge faster and carry less noise; young or
 * low-composure players swing more. A low-probability shock creates the
 * multi-week hot/cold streaks that a pure formula would not produce.
 */
export function calculateNewForm(
    inputs: FormUpdateInputs,
    random: () => number = Math.random,
): number {
    const target = calculateFormTarget(inputs);

    const consistency = clamp(
        0.70 +
            (clamp(inputs.composure, 0, 20) / 20) * 0.50 +
            (Math.min(Math.max(inputs.experience, 0), 200) / 200) * 0.15,
        0.60,
        1.40,
    );

    const rate = (0.25 + random() * 0.20) * consistency;
    const noise = (random() - 0.5) * (0.50 - consistency * 0.15);

    const shockRoll = random();
    let shock = 0;
    if (shockRoll < 0.05) {
        shock = 0.35 + random() * 0.55;
    } else if (shockRoll < 0.10) {
        shock = -(0.35 + random() * 0.55);
    }

    let next =
        inputs.currentForm +
        (target - inputs.currentForm) * rate +
        noise +
        shock;

    next = clamp(next, FORM_MIN, FORM_MAX);

    // A selected player must actually move. Without this, a target equal
    // to the current value plus zero noise could "consume" a selection
    // and leave the player just as stale as before.
    if (Math.abs(next - inputs.currentForm) < 0.05) {
        const direction =
            Math.sign(target - inputs.currentForm) ||
            (random() < 0.5 ? -1 : 1);
        let nudged = clamp(inputs.currentForm + direction * 0.05, FORM_MIN, FORM_MAX);
        if (Math.abs(nudged - inputs.currentForm) < 0.001) {
            nudged = clamp(
                inputs.currentForm - direction * 0.05,
                FORM_MIN,
                FORM_MAX,
            );
        }
        next = nudged;
    }

    return Math.round(next * 100) / 100;
}

/** Convenience wrapper used by the weekly settlement. */
export function updatePlayerForm(
    inputs: FormUpdateInputs,
    random: () => number = Math.random,
): number {
    return calculateNewForm(inputs, random);
}

function weeksSinceLastChange(
    candidate: FormChangeCandidate,
    season: number,
    week: number,
): number {
    const current = season * GAME_SETTINGS.SEASON_LENGTH_WEEKS + week;
    const last =
        candidate.formLastChangedSeason * GAME_SETTINGS.SEASON_LENGTH_WEEKS +
        candidate.formLastChangedWeek;

    if (
        candidate.formLastChangedSeason <= 0 &&
        candidate.formLastChangedWeek <= 0
    ) {
        // Prioritize never-recalculated players without letting their weight
        // grow without bound in late seasons.
        return Math.min(current + 1, GAME_SETTINGS.SEASON_LENGTH_WEEKS * 2);
    }

    return Math.max(1, current - last);
}

/**
 * Weighted sample without replacement: exactly `round(n / 3)` players,
 * with weight proportional to `weeksSinceLastChange + 1`.
 *
 * `random` is injectable so tests can make the draw deterministic.
 */
export function selectPlayersForFormUpdate<T extends FormChangeCandidate>(
    players: readonly T[],
    season: number,
    week: number,
    options: FormSelectionOptions = {},
): T[] {
    if (players.length === 0) return [];

    const fraction = clamp(
        options.fraction ?? FORM_WEEKLY_CHANGE_FRACTION,
        0,
        1,
    );
    const random = options.random ?? Math.random;
    const targetCount = Math.min(
        players.length,
        Math.max(1, Math.round(players.length * fraction)),
    );

    const pool = [...players];
    const selected: T[] = [];

    while (selected.length < targetCount) {
        const weights = pool.map(
            (player) => weeksSinceLastChange(player, season, week) + 1,
        );
        const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);

        let ticket = random() * totalWeight;
        let index = pool.length - 1;

        for (let i = 0; i < pool.length; i++) {
            ticket -= weights[i];
            if (ticket < 0) {
                index = i;
                break;
            }
        }

        selected.push(pool[index]);
        pool.splice(index, 1);
    }

    return selected;
}
