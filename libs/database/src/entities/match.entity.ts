import { TeamEntity } from './team.entity';
import { LeagueEntity } from './league.entity';
import { AbstractEntity } from './abstract.entity';
import {
    Column,
    Entity,
    Index,
    JoinColumn,
    ManyToOne,
    PrimaryGeneratedColumn,
} from 'typeorm';
import { WeatherType } from './weather.entity';
import { StadiumEntity } from './stadium.entity';

export enum MatchStatus {
    SCHEDULED = 'scheduled',
    TACTICS_LOCKED = 'tactics_locked',
    IN_PROGRESS = 'in_progress',
    COMPLETED = 'completed',
    CANCELLED = 'cancelled',
}

export enum MatchType {
    LEAGUE = 'league',
    CUP = 'cup',
    TOURNAMENT = 'tournament',
    FRIENDLY = 'friendly',
    NATIONAL_TEAM = 'national_team',
    PLAYOFF = 'playoff',  // 升降级附加赛
}

/**
 * Match types that must produce a winner — tied scores after 90 minutes go
 * to extra time and, if still tied, a penalty shootout. League and friendly
 * fixtures allow draws.
 */
export const KNOCKOUT_MATCH_TYPES: ReadonlySet<MatchType> = new Set([
    MatchType.CUP,
    MatchType.PLAYOFF,
    MatchType.TOURNAMENT,
]);

export function matchTypeRequiresWinner(type: MatchType): boolean {
    return KNOCKOUT_MATCH_TYPES.has(type);
}

/**
 * RFC 0002 — which intake path produced a youth fixture. `ACADEMY` is a
 * booked match between two real academies (counts towards the record);
 * `SPARRING` is the system-provided陪练 opponent (less exposure, never
 * counted in a win/loss record).
 */
export enum YouthMatchKind {
    ACADEMY = 'academy',
    SPARRING = 'sparring',
}

@Entity('match')
@Index(['leagueId', 'season', 'week'])
@Index(['homeTeamId'])
@Index(['awayTeamId'])
// Serves `LeagueService.getStandings` — a @Public() endpoint that loads
// `where: { leagueId, season, status: 'completed' }` ordered by
// `completedAt DESC`. Three equality predicates then an ordered scan means
// Postgres needs no sort node. See migration 1788000000020.
@Index(['leagueId', 'season', 'status', 'completedAt'])
// Serves `SeasonTransitionService.areAllWeekMatchesCompleted` and the
// playoff gate, which count by (season, week, type, status) with no
// league filter. See migration 1788000000020.
@Index(['season', 'week', 'type', 'status'])
// Youth tick / academy fixture list (RFC 0002, migration 1789540000000).
@Index(['isYouth', 'season', 'week'])
export class MatchEntity extends AbstractEntity {
    @PrimaryGeneratedColumn('increment', { type: 'int', primaryKeyConstraintName: 'PK_match_id' })
    id!: number;

    /**
     * RFC 0002: nullable. A youth academy fixture has no league — it is the
     * weekly academy match or a booked friendly between two academies. The FK
     * to `league` is still in place (migration 1789530000000 only dropped
     * NOT NULL), so a non-null value is always a real league.
     */
    @Column({ name: 'league_id', type: 'int', nullable: true })
    leagueId!: number | null;

    @ManyToOne(() => LeagueEntity)
    @JoinColumn({ name: 'league_id' })
    league?: LeagueEntity;

    @Column({ type: 'int' })
    season!: number;

    @Column({ type: 'int' })
    week!: number;

    /**
     * League matchday for the season (1..ROUNDS_PER_WEEK*weeks). Historically
     * this held the index within a matchweek (1..ROUNDS_PER_WEEK); migration
     * 1788000000090 widened the stored value, so treat it as the matchday.
     */
    @Column({ type: 'int', name: 'round', nullable: true })
    round?: number;

    @Column({ name: 'home_team_id', type: 'int' })
    homeTeamId!: number;

    @ManyToOne(() => TeamEntity, { eager: true })
    @JoinColumn({ name: 'home_team_id' })
    homeTeam?: TeamEntity;

    @Column({ name: 'away_team_id', type: 'int' })
    awayTeamId!: number;

    @ManyToOne(() => TeamEntity, { eager: true })
    @JoinColumn({ name: 'away_team_id' })
    awayTeam?: TeamEntity;

    @Column({ name: 'scheduled_at', type: 'timestamp' })
    scheduledAt!: Date;

    @Column({ type: 'varchar', length: 20, default: MatchStatus.SCHEDULED })
    status!: MatchStatus;

    @Column({ type: 'varchar', length: 30, default: MatchType.LEAGUE })
    type!: MatchType;

    /**
     * RFC 0002. True for a youth academy fixture. Youth fixtures reuse
     * `type = 'friendly'`, so **every senior query must filter on
     * `isYouth = false`** — filtering by `type` alone would leak youth games
     * into senior friendly lists, competition stats and fixture calendars.
     * The M0-8 guard spec (api/test/youth-match-scope.guard.spec.ts) fails
     * when a match query filters on neither `leagueId` nor `isYouth`.
     */
    @Column({ name: 'is_youth', type: 'boolean', default: false })
    isYouth!: boolean;

    /** Only set when `isYouth` is true (DB CHECK enforces the pairing). */
    @Column({ name: 'youth_kind', type: 'varchar', length: 16, nullable: true })
    youthKind!: YouthMatchKind | null;

    @Column({ name: 'home_score', type: 'int', nullable: true })
    homeScore?: number;

    @Column({ name: 'away_score', type: 'int', nullable: true })
    awayScore?: number;

    @Column({ name: 'simulation_completed_at', type: 'timestamp', nullable: true })
    simulationCompletedAt?: Date;

    /**
     * [RFC sim-worker-lock] Set by SimulationProcessor via an atomic UPDATE
     * before running the engine; cleared in a try/finally. Acts as a
     * per-match lease so concurrent jobs (e.g. scheduler 3's recovery branch
     * re-enqueuing while the first worker is still computing) cannot both
     * bulk-insert events for the same match. See migration
     * `1723500000000-AddSimulationStartedAt`.
     */
    @Column({ name: 'simulation_started_at', type: 'timestamp', nullable: true })
    simulationStartedAt?: Date | null;

    @Column({ name: 'tactics_locked_at', type: 'timestamp', nullable: true })
    tacticsLockedAt?: Date;

    @Column({ name: 'actual_end_time', type: 'timestamp', nullable: true })
    actualEndTime?: Date;

    @Column({ name: 'tactics_locked', type: 'boolean', default: false })
    tacticsLocked!: boolean;

    @Column({ name: 'home_forfeit', type: 'boolean', default: false })
    homeForfeit!: boolean;

    @Column({ name: 'away_forfeit', type: 'boolean', default: false })
    awayForfeit!: boolean;

    @Column({ name: 'started_at', type: 'timestamp', nullable: true })
    startedAt?: Date;

    @Column({ name: 'completed_at', type: 'timestamp', nullable: true })
    completedAt?: Date;

    /**
     * [B5] Set by `MatchLiveScheduler.processLineupBroadcasts` right after
     * the lineup is emitted to subscribed clients. The scheduler filters
     * `WHERE lineup_broadcast_at IS NULL` to avoid re-broadcasting the
     * same lineup every 30s for the full 5-minute pre-kickoff window.
     * Nullable so existing rows are treated as "not yet broadcast".
     */
    @Column({ name: 'lineup_broadcast_at', type: 'timestamptz', nullable: true })
    lineupBroadcastAt?: Date | null;

    /**
     * [B4] Set by `MatchLiveScheduler.processMatchCompletions` right
     * after the match_end event is emitted. The scheduler filters
     * `WHERE match_end_broadcast_at IS NULL` so a `COMPLETED` match is
     * only broadcast once per its lifetime (and an `IN_PROGRESS` race
     * where two cron ticks see the same `actualEndTime` collapse to a
     * single broadcast via the row-level UPDATE).
     */
    @Column({ name: 'match_end_broadcast_at', type: 'timestamptz', nullable: true })
    matchEndBroadcastAt?: Date | null;

    @Column({ name: 'first_half_injury_time', type: 'int', nullable: true })
    firstHalfInjuryTime?: number;

    @Column({ name: 'second_half_injury_time', type: 'int', nullable: true })
    secondHalfInjuryTime?: number;

    @Column({ name: 'has_extra_time', type: 'boolean', default: false })
    hasExtraTime!: boolean;

    @Column({ name: 'requires_winner', type: 'boolean', default: false })
    requiresWinner!: boolean;

    @Column({ name: 'extra_time_first_half_injury', type: 'int', nullable: true })
    extraTimeFirstHalfInjury?: number;

    @Column({ name: 'extra_time_second_half_injury', type: 'int', nullable: true })
    extraTimeSecondHalfInjury?: number;

    @Column({ name: 'has_penalty_shootout', type: 'boolean', default: false })
    hasPenaltyShootout!: boolean;

    /** 升降级附加赛时：低级联赛ID（高级联赛ID用 leagueId） */
    @Column({ name: 'lower_league_id', type: 'int', nullable: true })
    lowerLeagueId?: number | null;

    /**
     * `processAfterPlayoffsComplete` (orchestrator's
     * `SeasonTransitionService.processPlayoffResultsAndSwap` cron)
     * uses this column as the "already swapped" marker so re-running
     * the swap is a no-op. Nullable; null means "swap not yet applied",
     * non-null is the timestamp the swap ran. A swap is a
     * `swapTeamLeague(upperTeamId, lowerTeamId, …)` call that mutates
     * `team.leagueId` for both teams — running it twice would un-swap
     * them. This column makes the operation idempotent across cron
     * re-runs and across the seasonal transition (the column lives on
     * the playoff match row, not on the team, so the next season's
     * playoffs naturally start fresh).
     */
    @Column({ name: 'playoff_swapped_at', type: 'timestamptz', nullable: true })
    playoffSwappedAt?: Date | null;

    /**
     * When the post-match settlement completed. This is the durable
     * settlement receipt — `status = COMPLETED` only records that the
     * simulator finished and the scheduler finalised the row.
     *
     * ## Why this had to be a column
     *
     * The only settlement guard was a Redis key
     * (`MatchCacheService.isMatchProcessed`, **24h TTL**), which left:
     *
     *  - no durable, queryable record of whether settlement ran;
     *  - a permanent blind spot in `MatchSchedulerService.completeMatches`
     *    — it scans `IN_PROGRESS` and `TACTICS_LOCKED +
     *    simulationCompletedAt`, so a row already flipped to COMPLETED
     *    is never seen again;
     *  - an unrecoverable state when the process dies between the
     *    status CAS and the `queue.add`: the match is COMPLETED but
     *    unsettled, and a manual re-add is a silent BullMQ no-op
     *    (`jobId: complete-<id>` still exists, no `removeOnComplete`);
     *  - a 24h window after which a late duplicate re-applies
     *    standings / ELO / minutes / fan / ticket revenue.
     *
     * `MatchSchedulerService.reconcileUnsettledMatches` sweeps
     * `status = COMPLETED AND settled_at IS NULL` and re-enqueues.
     * Nullable + no default → existing rows are "not yet settled" and
     * the sweep picks them up; migration 1788000000030 backfills rows
     * that completed more than a day before it ran.
     */
    @Column({ name: 'settled_at', type: 'timestamptz', nullable: true })
    settledAt?: Date | null;

    /** 比赛天气 */
    @Column({ name: 'weather', type: 'varchar', length: 20, nullable: true })
    weather?: WeatherType;

    /** 上座人数(主场比赛)。由 `MatchCompletionService.calculateStadiumRevenue`
     *  在比赛结算时算好并回写;同一次结算会再发出 `attendance_announcement`
     *  事件给前端做行内展示。该列是 Stadium 页面计算赛季平均上座率、
     *  `MatchEngine` 启动时读取并向 minute-0 注入观众数的单一来源。
     *  历史迁移(`AddMatchAttendance1719200000000`) 之前的旧比赛该列
     *  为 null,前端走 `DEFAULT_FILL_RATE = 0.7` 兜底。 */
    @Column({ name: 'attendance', type: 'int', nullable: true })
    attendance?: number | null;

    /**
     * Gate receipts for THIS match, credited to the home team at settlement.
     * Denormalised from the TICKET_INCOME ledger row (which stays the source
     * of truth); null when the venue was not built, the match predates this
     * column, or the fixture was away-only for revenue purposes.
     */
    @Column({ name: 'ticket_revenue', type: 'int', nullable: true })
    ticketRevenue?: number | null;

    /**
     * 赛前锁盘固化的双方动态能力评级快照 (`rosterPower + perfDelta`)。
     * 用于赛后士气、球迷情绪与 `perfDelta` 确定性结算，不对客户端暴露。
     */
    @Column({ name: 'home_power_snapshot', type: 'float', nullable: true })
    homePowerSnapshot?: number | null;

    @Column({ name: 'away_power_snapshot', type: 'float', nullable: true })
    awayPowerSnapshot?: number | null;

    /**
     * [RFC 0001] When this is non-null, the match is a youth-league match
     * (taken over from the dropped `youth_match` table). The senior
     * `match` table now serves both senior and youth fixtures, with this
     * column as the discriminator. Combined with the `type` column above
     * which already includes `'youth_league'`, this is fully redundant;
     * we keep `youthLeagueId` to preserve the 1:1 mapping to the
     * `youth_league` table and to make JOINs cheap.
     */
    @Column({ name: 'youth_league_id', type: 'int', nullable: true })
    youthLeagueId?: number | null;

    @ManyToOne(() => require('./youth-league.entity').YouthLeagueEntity, {
      nullable: true,
    })
    @JoinColumn({ name: 'youth_league_id' })
    youthLeague?: any;

    /**
     * Venue where this match is played. For home/away league matches this is
     * the home team's stadium (set by the match scheduler / seed); for
     * neutral-venue fixtures (cup finals, all-star games) it can be any
     * stadium row. Nullable so historic matches pre-dating the column
     * remain valid even if their team has since been deleted.
     */
    @Column({ name: 'stadium_id', type: 'int', nullable: true })
    stadiumId?: number | null;

    @ManyToOne(() => StadiumEntity, { nullable: true, onDelete: 'SET NULL' })
    @JoinColumn({ name: 'stadium_id' })
    stadium?: StadiumEntity;

    constructor(partial?: Partial<MatchEntity>) {
        super();
        Object.assign(this, partial);
    }
}
