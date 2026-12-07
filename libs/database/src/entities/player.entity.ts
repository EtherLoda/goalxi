import { AbstractEntity } from './abstract.entity';
import type { YouthFogState } from '../services/youth-fog';
import { TeamEntity } from './team.entity';
import {
    Column,
    DeleteDateColumn,
    Entity,
    JoinColumn,
    ManyToOne,
    PrimaryGeneratedColumn,
} from 'typeorm';
import { GAME_SETTINGS } from '../constants/game.constants';
import { currentGameDay } from '../utils/game-clock';

export enum TrainingCategory {
    PHYSICAL = 'physical',
    TECHNICAL = 'technical',
    MENTAL = 'mental',
    SET_PIECES = 'setPieces',
    GOALKEEPER = 'goalkeeper',
}

export interface OutfieldPhysical {
    pace: number;
    strength: number;
}
export interface OutfieldTechnical {
    finishing: number;
    passing: number;
    dribbling: number;
    defending: number;
}
export interface OutfieldMental {
    positioning: number;
    composure: number;
}

export interface GKTechnical {
    reflexes: number;
    handling: number;
    aerial: number;
    // `positioning` is intentionally absent: GK reads positioning from `mental`
    // (see simulation-player.ts FIELD_MAP). Removing it prevents drift between
    // the type and runtime mapping.
}

export interface SetPiecesSkills {
    freeKicks: number;
    penalties: number;
}

export interface PlayerSkills {
    physical: OutfieldPhysical;
    technical: OutfieldTechnical | GKTechnical;
    mental: OutfieldMental;
    setPieces: SetPiecesSkills;
}


export interface CareerStats {
    club: {
        matches: number;
        goals: number;
        assists: number;
        tackles: number;
        yellowCards: number;
        redCards: number;
        avgContribution?: number; // 平均比赛贡献值
        avgStars?: number; // 平均比赛星级
    };
    national?: {
        matches: number;
        goals: number;
        assists: number;
        tackles: number;
        yellowCards: number;
        redCards: number;
        avgContribution?: number;
        avgStars?: number;
    };
}

@Entity('player')
export class PlayerEntity extends AbstractEntity {
    constructor(data?: Partial<PlayerEntity>) {
        super();
        Object.assign(this, data);
    }

    @PrimaryGeneratedColumn('increment', { type: 'int', primaryKeyConstraintName: 'PK_player_id' })
    id!: number;

    @Column({ name: 'team_id', type: 'int', nullable: true })
    teamId?: number | null;

    @ManyToOne(() => TeamEntity)
    @JoinColumn({ name: 'team_id' })
    team?: TeamEntity;

    @Column()
    name!: string;

    /**
     * Romanized / Pinyin name for non-Latin scripts (e.g. "Zhang Weihao" for
     * "张伟豪"). Used for 2-letter avatar initials, EN locale display, and
     * Pinyin search. Null for Latin-script players and legacy rows.
     */
    @Column({ name: 'latin_name', type: 'varchar', length: 80, nullable: true })
    latinName?: string | null;

    @Column({ type: 'varchar', length: 2, nullable: true, comment: 'ISO 3166-1 alpha-2 country code (e.g., CN, US, GB, DE)' })
    nationality?: string;

    /** ISO 3166-1 alpha-2 country code. Currently China-only (`CN`); multi-country ready. */
    @Column({ name: 'country', type: 'varchar', length: 2, nullable: false, default: 'CN' })
    country!: string;

    /**
     * Absolute game-day on which this player was created (see
     * `utils/game-clock`). Age is derived from `(currentGameDay -
     * createdDay) / DAYS_PER_YEAR`, which is independent of real-world
     * timezones and produces the same value regardless of when the getter
     * is called within the same real day.
     */
    @Column({ name: 'created_day', type: 'int' })
    createdDay!: number;

    @Column({ name: 'is_youth', default: false })
    isYouth!: boolean;

    // [RFC 0001] Youth-fog fields — present on every player row.
    // For senior players, `revealLevel = 0` and `revealedSkills = []`
    // (effectively no fog). For youth players, these gate visibility
    // of current/potential skills and the tier badge on the UI.
    @Column({ name: 'reveal_level', type: 'int', default: 0 })
    revealLevel!: number;

    @Column({ name: 'revealed_skills', type: 'jsonb', default: () => "'[]'::jsonb" })
    revealedSkills!: string[];

    @Column({ name: 'potential_revealed', type: 'boolean', default: true })
    potentialRevealed!: boolean;

    /**
     * [RFC 0002] Per-skill fog state (see constants in youth-fog.ts).
     * Empty object for senior players; a youth row carries the confidence
     * steps the training / match / observation channels have earned.
     */
    @Column({ name: 'youth_fog', type: 'jsonb', default: () => "'{}'::jsonb" })
    youthFog!: YouthFogState;

    /**
     * [RFC 0002 D7] True once this player was promoted out of an academy.
     * Never cleared; senior appearances by an academy product feed his
     * academy's rating.
     */
    @Column({ name: 'academy_product', type: 'boolean', default: false })
    academyProduct!: boolean;

    /**
     * [RFC 0002 M3] Sell-on clause: the club that sold this academy product
     * keeps `sellOnPct` percent of his next transfer fee until
     * `sellOnExpiresSeason`. All three are null for ordinary players.
     */
    @Column({ name: 'sell_on_team_id', type: 'int', nullable: true })
    sellOnTeamId?: number | null;

    @Column({ name: 'sell_on_pct', type: 'smallint', nullable: true })
    sellOnPct?: number | null;

    @Column({ name: 'sell_on_expires_season', type: 'int', nullable: true })
    sellOnExpiresSeason?: number | null;

    /**
     * Absolute game-day (`currentGameDay()`) when this player joined his
     * current club. Used to compute club tenure for the transfer agent
     * commission rate (15% at day 0 down to fixed 5% at 3+ seasons).
     */
    @Column({ name: 'joined_team_day', type: 'int', nullable: true })
    joinedTeamDay?: number | null;

    /**
     * Club where this player originated (initial founding squad or youth
     * academy promotion). Immutable across transfers; selling a player from
     * his mother club always qualifies for the 3% floor agent commission, and
     * subsequent transfers pay a lifelong 2% mother-club solidarity share.
     */
    @Column({ name: 'mother_club_id', type: 'int', nullable: true })
    motherClubId?: number | null;

    /**
     * Immediate previous club that sold this player to his current club.
     * Updated on every transfer settlement; receives a tiered 0-3% solidarity
     * share on the next transfer based on `previousClubDays`.
     */
    @Column({ name: 'previous_club_id', type: 'int', nullable: true })
    previousClubId?: number | null;

    /**
     * Whole game-days this player spent at `previousClubId` before moving to
     * his current club. Determines the 0-3% previous-club solidarity tier.
     */
    @Column({ name: 'previous_club_days', type: 'int', nullable: true })
    previousClubDays?: number | null;

    /** True when the player currently belongs to his mother club. */
    get isMotherClub(): boolean {
        return Boolean(this.motherClubId && this.teamId && this.motherClubId === this.teamId);
    }

    @Column({ name: 'youth_league_id', type: 'int', nullable: true })
    youthLeagueId?: number | null;

    @ManyToOne(() => require('./youth-league.entity').YouthLeagueEntity, {
      nullable: true,
    })
    @JoinColumn({ name: 'youth_league_id' })
    youthLeague?: any;

    /** Days this player has existed in the game world. */
    get daysAlive(): number {
        return currentGameDay() - this.createdDay;
    }

    get age(): number {
        return Math.floor(this.daysAlive / GAME_SETTINGS.DAYS_PER_YEAR);
    }

    /**
     * Returns exact age as `[years, extraDays]`. Years is the whole-game-year
     * count, extraDays is the leftover (0..DAYS_PER_YEAR-1).
     *
     *   currentGameDay = 2243, createdDay = 0  →  [20, 3]
     */
    getExactAge(): [number, number] {
        const total = this.daysAlive;
        const years = Math.floor(total / GAME_SETTINGS.DAYS_PER_YEAR);
        const days = total - years * GAME_SETTINGS.DAYS_PER_YEAR;
        return [years, days];
    }

    get fractionalAge(): number {
        return this.daysAlive / GAME_SETTINGS.DAYS_PER_YEAR;
    }

    @Column({ name: 'is_goalkeeper', default: false })
    isGoalkeeper!: boolean;

    /**
     * 2026-11-24: pitch position the owning manager picks for a senior
     * player (GK/CB/WB/CF... see PLAYER_POSITION_OPTIONS). A memo only; the
     * engine ignores it. Null by default; cleared when the player changes club.
     */
    @Column({ name: 'position', type: 'varchar', length: 8, nullable: true })
    position?: string | null;

    /**
     * 2026-11-24: shirt number (1-50) assigned by the owning manager.
     * Null until assigned; unique within a team (partial unique index
     * UQ_player_team_shirt_number). Cleared when the player changes club.
     */
    @Column({ name: 'shirt_number', type: 'smallint', nullable: true })
    shirtNumber?: number | null;

    @Column({ name: 'on_transfer', default: false })
    onTransfer!: boolean;

    /**
     * Core specialty v2 — primary "tag" that defines a player's identity
     * on the pitch. NULL means the player has no specialty (50% of
     * generated players under the 5/15/30/50 distribution).
     *
     * See `docs/specialty-v2-design.md` for the full list of 12 active
     * + 8 deprecated codes and how each maps to engine hooks.
     */
    @Column({ name: 'core_specialty', type: 'varchar', length: 32, nullable: true })
    coreSpecialty?: string | null;

    /**
     * Tier for the core specialty (DIAMOND / GOLD / SILVER). Only
     * meaningful when `coreSpecialty` is NOT NULL — but kept NOT NULL
     * with a SILVER default so read paths don't have to coalesce.
     *
     * Tier is **independent of player attributes** (random distribution
     * at generation time, not derived from primary-attribute value).
     */
    @Column({ name: 'core_specialty_tier', type: 'varchar', length: 8, default: 'SILVER' })
    coreSpecialtyTier?: 'DIAMOND' | 'GOLD' | 'SILVER';

    // Legacy single-specialty field — kept for backwards compat with
    // existing UI code paths and the in-flight migration. Once
    // `migrate-specialty-v2.ts` has run + the FE has been updated, this
    // column can be dropped in a follow-up migration.
    @Column({ name: 'specialty', type: 'varchar', length: 50, nullable: true })
    specialty?: string | null;

    @Column({ name: 'current_skills', type: 'jsonb' })
    currentSkills!: PlayerSkills;

    @Column({ name: 'potential_skills', type: 'jsonb' })
    potentialSkills!: PlayerSkills;

    @Column({ name: 'potential_ability', type: 'int', default: 50 })
    potentialAbility!: number;

    @Column({ type: 'float', default: 0.0 })
    experience!: number;

    @Column({ type: 'float', default: 4.5 })
    form!: number;

    /**
     * 累计比赛分钟数
     * 每场比赛后累加，状态更新后清零
     */
    @Column({ name: 'match_minutes', type: 'int', default: 0 })
    matchMinutes!: number;

    /**
     * Minutes accumulated since the last weekly training tick.
     *
     * Kept separate from `matchMinutes` on purpose: the condition
     * processor resets `matchMinutes` during the same Thursday tick, and
     * training/condition settle in parallel. The training worker owns
     * this column and resets it after computing the appearance exposure.
     */
    @Column({ name: 'recent_match_minutes', type: 'int', default: 0 })
    recentMatchMinutes!: number;

    /**
     * Game-week coordinate of the last weekly form recalculation.
     *
     * The form engine only updates a subset of the squad each week;
     * tracking the last update lets the selector weight stale players
     * more heavily. `(0, 0)` means "never recalculated", which is
     * treated as maximally stale.
     */
    @Column({ name: 'form_last_changed_season', type: 'int', default: 0 })
    formLastChangedSeason!: number;

    @Column({ name: 'form_last_changed_week', type: 'int', default: 0 })
    formLastChangedWeek!: number;

    @Column({ type: 'float', default: 4.5 })
    stamina!: number;

    @Column({ name: 'current_wage', type: 'int', default: 2000 })
    currentWage!: number;

    @Column({ name: 'career_stats', type: 'jsonb', default: '{}' })
    careerStats!: CareerStats;

    @DeleteDateColumn({ name: 'deleted_at', type: 'timestamptz', nullable: true })
    deletedAt?: Date;

    // Injury fields
    @Column({ name: 'current_injury_value', type: 'int', default: 0 })
    currentInjuryValue!: number;

    @Column({ name: 'injury_type', type: 'varchar', length: 20, nullable: true })
    injuryType?: 'muscle' | 'ligament' | 'joint' | 'head' | 'other' | null;

    /** Injury state: 'severe' = cannot play, 'minor' = can play at 95% */
    @Column({ name: 'injury_state', type: 'varchar', length: 10, nullable: true })
    injuryState?: 'severe' | 'minor' | null;

    @Column({ name: 'injured_at', type: 'timestamptz', nullable: true })
    injuredAt?: Date | null;

    // Discipline / suspension fields
    /** Active yellow cards accumulated toward the 3-yellow suspension threshold (0-2). */
    @Column({ name: 'active_yellow_cards', type: 'smallint', default: 0 })
    activeYellowCards!: number;

    /** Remaining official senior matches the player is suspended for (0 = eligible). */
    @Column({ name: 'suspended_matches', type: 'smallint', default: 0 })
    suspendedMatches!: number;
}
