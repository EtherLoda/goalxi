import { Uuid } from '../types/common.type';
import { TeamFinancialStatus } from '../constants/bankruptcy.constants';
import { AbstractEntity } from './abstract.entity';
import { UserEntity } from './user.entity';
import { LeagueEntity } from './league.entity';
import type { FinanceEntity } from './finance.entity';
import type { MatchEntity } from './match.entity';
import type { SeasonResultEntity } from './season-result.entity';
import { Column, DeleteDateColumn, Entity, Index, JoinColumn, ManyToOne, OneToMany, OneToOne, PrimaryGeneratedColumn } from 'typeorm';

/**
 * Bench configuration for team substitutions
 * Each position group has substitute players mapped by player ID
 * FB = Fullback (covers both LB/RB), W = Winger (covers both LW/RW)
 */
export interface BenchConfig {
    goalkeeper: number | null;              // GK 替补
    centerBack: number | null;              // CD 替补
    fullback: number | null;                // FB 替补 (合并 LB/RB)
    winger: number | null;                  // W 替补 (合并 LW/RW)
    centralMidfield: number | null;         // AM/CM/DM 中场替补
    forward: number | null;                 // FWD/CF 前锋替补
}

/**
 * `league_id` is a plain uuid with NO foreign key, so PostgreSQL never
 * created an implicit index for it. `LeagueStandingService.initNewSeasonStandings`
 * does `find({ where: { leagueId } })` once per league, which was 85
 * sequential scans of the team table per season transition.
 * See migration 1788000000020.
 */
@Entity('team')
@Index(['leagueId'])
@Index('IDX_team_financial_status', ['financialStatus'], {
    where: `"financial_status" <> 'healthy'`,
})
export class TeamEntity extends AbstractEntity {
    @PrimaryGeneratedColumn('uuid', { primaryKeyConstraintName: 'PK_team_id' })
    id!: Uuid;

    @Column({ name: 'user_id', type: 'uuid', nullable: true })
    userId: string | null;

    @ManyToOne(() => UserEntity)
    @JoinColumn({ name: 'user_id' })
    user: UserEntity;

    /**
     * When the current manager took charge. `null` for BOT teams (no manager)
     * and for rows that predate migration `1788000000120`.
     *
     * This is the only timestamp of a managerial change in the schema — there
     * is no manager-history table — so the league feed reads it to date a
     * "new manager" item. Stamped by `upsertTeam()` whenever a team is handed
     * to a user.
     */
    @Column({ name: 'manager_since', type: 'timestamptz', nullable: true })
    managerSince?: Date | null;

    @OneToOne('FinanceEntity', (finance: any) => finance.team)
    finance: FinanceEntity;

    @Column({ name: 'league_id', type: 'uuid', nullable: true })
    leagueId: string | null;

    @ManyToOne(() => LeagueEntity)
    @JoinColumn({ name: 'league_id' })
    league: LeagueEntity;

    @Column({ type: 'varchar', nullable: false })
    name: string;

    /**
     * Human-facing short code (5 chars, ambiguous chars excluded).
     * Displayed in URLs and UI; the UUID `id` stays the internal PK.
     * Auto-generated on team creation, not user-editable.
     */
    @Column({ name: 'short_code', type: 'varchar', length: 5, unique: true })
    shortCode: string;

    @Column({ type: 'varchar', length: 2, nullable: true, comment: 'ISO 3166-1 alpha-2 country code (e.g., CN, US, GB, DE)' })
    nationality?: string;

    /** ISO 3166-1 alpha-2 country code (e.g., CN). Currently China-only; multi-country ready. */
    @Column({ name: 'country', type: 'varchar', length: 2, nullable: false, default: 'CN' })
    country!: string;

    /** Province / state / region within the club's country (replaces legacy `city`). */
    @Column({ name: 'province', type: 'varchar', length: 64, nullable: true })
    province: string | null;

    @Column({ name: 'logo_url', type: 'varchar', default: '' })
    logoUrl: string;

    @Column({ name: 'jersey_color_primary', type: 'varchar', default: '#FF0000' })
    jerseyColorPrimary: string;

    @Column({ name: 'jersey_color_secondary', type: 'varchar', default: '#FFFFFF' })
    jerseyColorSecondary: string;

    @Column({ name: 'jersey_color_tertiary', type: 'varchar', length: 7, default: '#000000' })
    jerseyColorTertiary: string;

    @Column({ name: 'founded_year', type: 'int', nullable: true })
    foundedYear: number | null;

    @Column({ name: 'bio', type: 'text', nullable: true })
    bio: string | null;

    @Column({ name: 'bench_config', type: 'jsonb', nullable: true, comment: 'Bench configuration for substitutions' })
    benchConfig: BenchConfig | null;

    /** 是否为 BOT 球队 */
    @Column({ name: 'is_bot', type: 'boolean', default: true })
    isBot: boolean;

    /** BOT 强度等级 (1-10)，仅 isBot=true 时有效 */
    @Column({ name: 'bot_level', type: 'int', default: 5 })
    botLevel: number;

    /** 体能训练强度 (0-1)，每周用于体能恢复的比例，默认10% */
    @Column({ name: 'stamina_training_intensity', type: 'float', default: 0.1 })
    staminaTrainingIntensity: number;

    /** 体能训练强度最近修改时间，用于 §5.4 每周 1 次限制 */
    @Column({ name: 'training_intensity_last_changed_at', type: 'timestamptz', nullable: true })
    trainingIntensityLastChangedAt: Date | null;

    /** ELO 评分（隐藏），用于计算比赛预期和球迷士气 */
    @Column({ name: 'elo_rating', type: 'int', default: 1500 })
    eloRating: number;

    /**
     * 球队士气 (0.00–10.99，中性平衡点 5.50)。
     * 对外展示一律 `Math.floor(morale)` 整数 0–10，禁止向客户端下发小数位。
     */
    @Column({ name: 'morale', type: 'float', default: 5.5 })
    morale!: number;

    /**
     * 俱乐部常态最佳 11 人纸面即战力 (0–1,000+)，不含潜力与核心特技。
     * 建队时初始化并每周四结算刷新，与 `perfDelta` 共同组成 `TeamPowerRating`。
     */
    @Column({ name: 'roster_power', type: 'float', default: 400 })
    rosterPower!: number;

    /**
     * 有界实战表现残差 (-80 ~ +80)，仅由正式赛驱动并向 0 衰减。
     */
    @Column({ name: 'perf_delta', type: 'float', default: 0 })
    perfDelta!: number;

    @OneToMany('MatchEntity', (match: MatchEntity) => match.homeTeam)
    homeMatches: MatchEntity[];

    @OneToMany('MatchEntity', (match: MatchEntity) => match.awayTeam)
    awayMatches: MatchEntity[];

    @OneToMany('SeasonResultEntity', (result: SeasonResultEntity) => result.team)
    seasonResults: SeasonResultEntity[];

    /** 已锁定金额（所有待成交出价之和） */
    @Column({ name: 'locked_cash', type: 'integer', default: 0 })
    lockedCash!: number;

    /**
     * Financial-health state owned by the bankruptcy evaluator.
     *
     * Kept on `team` rather than a separate state table: the bankruptcy
     * transaction already locks this row and flips `isBot`, so this keeps
     * the state and the conversion atomic with one lock.
     */
    @Column({
        name: 'financial_status',
        type: 'varchar',
        length: 16,
        default: TeamFinancialStatus.HEALTHY,
    })
    financialStatus!: TeamFinancialStatus;

    /** Consecutive weekly settlements at the debt floor (with capping). */
    @Column({ name: 'floor_weeks', type: 'int', default: 0 })
    floorWeeks!: number;

    @Column({ name: 'last_evaluated_season', type: 'int', nullable: true })
    lastEvaluatedSeason!: number | null;

    @Column({ name: 'last_evaluated_week', type: 'int', nullable: true })
    lastEvaluatedWeek!: number | null;

    /** Season in which the warning mail was last sent (one per season). */
    @Column({ name: 'warning_sent_season', type: 'int', nullable: true })
    warningSentSeason!: number | null;

    /** Season in which the critical mail was last sent (one per season). */
    @Column({ name: 'critical_sent_season', type: 'int', nullable: true })
    criticalSentSeason!: number | null;

    /**
     * Manual scout draws consumed in the current game-week. Resets
     * when `scoutWeekIndex` no longer matches `currentWeekIndex()` —
     * see `ScoutsService.generateOneCandidate`. The auto-cron on
     * Saturday does not consume this counter; it's purely the manager's
     * manual draws.
     */
    @Column({ name: 'scout_draws_this_week', type: 'int', default: 0 })
    scoutDrawsThisWeek!: number;

    /**
     * Game-week index when the draw counter was last reset. Compared
     * against `currentWeekIndex()` to detect a week rollover and clear
     * the counter.
     */
    @Column({ name: 'scout_week_index', type: 'int', nullable: true })
    scoutWeekIndex!: number | null;

    @DeleteDateColumn({ name: 'deleted_at', type: 'timestamptz', nullable: true })
    deletedAt: Date | null;

    constructor(data?: Partial<TeamEntity>) {
        super();
        Object.assign(this, data);
    }
}
