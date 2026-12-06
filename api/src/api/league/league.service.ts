import { GameStateService } from '@/api/game/game-state.service';
import { OffsetPaginatedDto } from '@/common/dto/offset-pagination/paginated.dto';
import { paginate } from '@/utils/offset-pagination';
import {
  ArchivedSeasonResultEntity,
  LeagueEntity,
  LeagueStandingEntity,
  MatchStatus,
  MatchType,
  SeasonResultEntity,
} from '@goalxi/database';
import { Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import assert from 'assert';
import { plainToInstance } from 'class-transformer';
import { DataSource } from 'typeorm';
import { CreateLeagueReqDto } from './dto/create-league.req.dto';
import {
  LeagueContextResDto,
  LeagueNeighbourDto,
} from './dto/league-context.res.dto';
import {
  LeagueFixturesResDto,
  LeagueMatchSummaryDto,
  LeagueOverviewResDto,
  LeagueSeasonProgressDto,
} from './dto/league-overview.res.dto';
import { LeagueStandingResDto } from './dto/league-standing.res.dto';
import {
  LeagueAttendanceRecordDto,
  LeagueBoardEntryDto,
  LeagueBoardMetric,
  LeagueBoardResDto,
  LeagueCardEntryDto,
  LeagueDisciplineDto,
  LeagueGoalRecordDto,
  LeagueRecordMatchDto,
  LeagueStatsRecordsDto,
  LeagueStatsResDto,
  LeagueTeamStatsRowDto,
} from './dto/league-stats.res.dto';
import { LeagueTeamStatusResDto } from './dto/league-team-status.res.dto';
import { LeagueResDto } from './dto/league.res.dto';
import { ListLeagueReqDto } from './dto/list-league.req.dto';
import { UpdateLeagueReqDto } from './dto/update-league.req.dto';
import { LEAGUE_CACHE_TTL, LeagueCacheService } from './league-cache.service';
import { computeCurrentInGameMinute } from '../match/match-current-minute';

/**
 * How many completed matches the FE's recent-form strip shows per team.
 * The DTO contract is 5 (`recentMatches[0]` is "last match").
 */
const RECENT_FORM_MATCHES = 5;

/**
 * How far back the arrival/departure counters reach.
 *
 * Season-scoped was the obvious alternative and it is wrong: an eleven-week
 * season leaves every club with a non-zero count by mid-season, so the column
 * stops distinguishing anyone. A week is roughly one transfer window's worth
 * of activity in this game's pacing.
 */
const TRANSFER_WINDOW_DAYS = 7;

/**
 * How many rows each leaderboard returns.
 *
 * Ten fits one card without scrolling on a 1440px screen, which is what makes
 * the boards comparable at a glance; the "see all" link opens a page that asks
 * for up to `MAX_BOARD_SIZE` rows instead.
 */
const BOARD_SIZE = 10;

/**
 * Ceiling for the standalone board page.
 *
 * A division holds at most a few hundred players, so 100 is the whole board
 * for every league that exists today, and it keeps a caller from asking for
 * the entire table by passing `limit=999999`.
 */
const MAX_BOARD_SIZE = 100;

/**
 * The stat boards that read one integer column straight off
 * `player_competition_stats`.
 *
 * Kept apart from `LeagueBoardMetric` because `cards` is not a column — it
 * ranks on a sum of two colours and travels in its own DTO shape. The column
 * name is the metric name itself, and the union type is the whitelist that
 * makes interpolating it safe.
 */
type BoardStatMetric = 'goals' | 'assists' | 'saves' | 'tackles';

/** One `GROUP BY team_id` counter row. */
interface CountRow {
  teamId: number;
  count: number;
}

/** One arrival/departure aggregate row. */
interface TransferRow {
  teamId: number;
  joined: number;
  left: number;
}

/** One row of a player board query (aliases are mapped in SQL). */
interface LeagueBoardRow {
  playerId: string | number;
  name: string;
  position: string | null;
  teamId: number | string | null;
  teamName: string | null;
  value: number | string;
  appearances: number | string;
  isReleased?: boolean;
}

/** One row of the discipline board. */
interface LeagueCardRow {
  playerId: string | number;
  name: string;
  position: string | null;
  teamId: number | string | null;
  teamName: string | null;
  yellow: number | string;
  red: number | string;
  isReleased?: boolean;
}

/** One club's summed season row, before the averages are computed. */
interface TeamRow {
  teamId: number | string;
  name: string;
  played: number | string;
  goalsFor: number | string | null;
  goalsAgainst: number | string | null;
  possession: number | string | null;
  shots: number | string | null;
  shotsOnTarget: number | string | null;
  fouls: number | string | null;
  yellow: number | string | null;
  red: number | string | null;
}

/** Season totals summed from the players' rows, per club. */
interface TeamSeasonTotalsRow {
  teamId: number | string;
  assists: number | string | null;
  tackles: number | string | null;
}

/** One row of the recent-form query (snake_case aliases are mapped in SQL). */
interface RecentFormRow {
  teamId: number;
  matchId: number;
  homeTeamId: number;
  awayTeamId: number;
  homeScore: number;
  awayScore: number;
  homeTeamName: string | null;
  awayTeamName: string | null;
  completedAtIso: string | null;
  scheduledAtIso: string | null;
}

/** Cached pyramid row (plain JSON-serialisable snapshot of LeagueEntity). */
interface PyramidLeagueNode {
  id: number;
  name: string;
  country: string;
  tier: number;
  tierDivision: number;
  maxTeams: number;
  promotionSlots: number;
  playoffSlots: number;
  relegationSlots: number;
  status: string;
  parentLeagueId: number | null;
  createdAt: Date | string;
  updatedAt: Date | string;
}

/** One aggregated `(week, round)` bucket from `match`. */
interface MatchdayAggRow {
  week: number | string;
  round: number | string;
  firstKickoff: Date | string;
  allCompleted: boolean;
  lastCompletedKickoff: Date | string | null;
  nextUpcomingKickoff: Date | string | null;
  hasLive: boolean;
}

/** Lightweight match row returned by `getOverview` and `getFixtures`. */
interface LeagueMatchSummaryRow {
  id: number | string;
  leagueId: number | string;
  season: number | string;
  week: number | string;
  round: number | string | null;
  status: MatchStatus;
  type: MatchType;
  scheduledAt: Date | string;
  homeScore: number | string | null;
  awayScore: number | string | null;
  homeTeamId: number | string;
  homeTeamName: string | null;
  awayTeamId: number | string;
  awayTeamName: string | null;
  firstHalfInjuryTime?: number | null;
  secondHalfInjuryTime?: number | null;
  hasExtraTime?: boolean | null;
}

@Injectable()
export class LeagueService {
  /**
   * `loadRecentForm` needs a raw SQL escape hatch — see the note on that
   * method for why the QueryBuilder cannot express it. That needs a
   * DataSource, which is why this is not a zero-dependency service.
   *
   * `gameState` is the season clock. See `currentSeason()` for why the
   * league must not answer "which season is it" from its own tables.
   */
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly gameState: GameStateService,
    @Optional() private readonly leagueCache?: LeagueCacheService,
  ) {}

  async findMany(
    reqDto: ListLeagueReqDto,
  ): Promise<OffsetPaginatedDto<LeagueResDto>> {
    const query = LeagueEntity.createQueryBuilder('league').orderBy(
      'league.createdAt',
      'DESC',
    );
    const [leagues, metaDto] = await paginate<LeagueEntity>(query, reqDto, {
      skipCount: false,
      takeAll: false,
    });

    return new OffsetPaginatedDto(
      leagues.map((league) => this.mapToResDto(league)),
      metaDto,
    );
  }

  async findOne(id: number | string): Promise<LeagueResDto> {
    if (this.leagueCache) {
      const pyramid = await this.loadPyramidLeagues();
      const league = this.findInPyramid(pyramid, id);
      if (!league) {
        throw new NotFoundException(`League with ID or name "${id}" not found`);
      }
      return this.mapNodeToResDto(league);
    }

    let league;
    if (this.isNumericId(id)) {
      league = await LeagueEntity.findOne({ where: { id: Number(id) } });
    } else {
      // Try to find by slug/name (simple fallback for elite-league)
      const name = this.slugToName(String(id));
      league = await LeagueEntity.findOne({ where: { name } });
    }

    if (!league) {
      throw new NotFoundException(`League with ID or name "${id}" not found`);
    }

    return this.mapToResDto(league);
  }

  /**
   * Where this league sits in the pyramid, plus its four neighbours.
   *
   * Backs the "◀ division 48 / division 50 ▶ · level 4 of 4" strip in the
   * league header. The sideways neighbours are read off one ordered query
   * for the whole tier (at most 64 rows today) rather than with two
   * `tierDivision ± 1` lookups, because divisions are not guaranteed
   * contiguous — a league deleted between two others would make a
   * `division - 1` lookup return nothing and strand the user mid-list.
   */
  async getContext(id: number | string): Promise<LeagueContextResDto> {
    if (this.leagueCache) {
      const pyramid = await this.loadPyramidLeagues();
      const league = this.findInPyramid(pyramid, id);
      if (!league) {
        throw new NotFoundException(`League "${id}" not found`);
      }

      const siblings = pyramid
        .filter((row) => row.tier === league.tier)
        .sort((a, b) => a.tierDivision - b.tierDivision);
      const maxTier = pyramid.reduce(
        (max, row) => Math.max(max, row.tier),
        league.tier,
      );

      const index = siblings.findIndex((row) => row.id === league.id);
      const prev = index > 0 ? siblings[index - 1] : null;
      const next =
        index >= 0 && index < siblings.length - 1 ? siblings[index + 1] : null;

      const up =
        league.tier > 1
          ? (league.parentLeagueId
              ? pyramid.find((row) => row.id === league.parentLeagueId)
              : undefined) ??
            pyramid
              .filter((row) => row.tier === league.tier - 1)
              .sort((a, b) => a.tierDivision - b.tierDivision)[0] ??
            null
          : null;

      const down =
        pyramid
          .filter((row) => row.parentLeagueId === league.id)
          .sort((a, b) => a.tierDivision - b.tierDivision)[0] ??
        pyramid
          .filter((row) => row.tier === league.tier + 1)
          .sort((a, b) => a.tierDivision - b.tierDivision)[0] ??
        null;

      return plainToInstance(LeagueContextResDto, {
        league: this.toNeighbour(league),
        tierCount: maxTier,
        divisionsInTier: siblings.length,
        prev: prev ? this.toNeighbour(prev) : null,
        next: next ? this.toNeighbour(next) : null,
        up: up ? this.toNeighbour(up) : null,
        down: down ? this.toNeighbour(down) : null,
      });
    }

    const leagueId = await this.resolveLeagueId(id);
    const league = await LeagueEntity.findOne({ where: { id: leagueId } });
    if (!league) {
      throw new NotFoundException(`League "${id}" not found`);
    }

    const [siblings, tierRange] = await Promise.all([
      LeagueEntity.find({
        where: { tier: league.tier },
        order: { tierDivision: 'ASC' },
      }),
      LeagueEntity.createQueryBuilder('league')
        .select('MAX(league.tier)', 'maxTier')
        .getRawOne<{ maxTier: string | null }>(),
    ]);

    const index = siblings.findIndex((row) => row.id === league.id);
    const prev = index > 0 ? siblings[index - 1] : null;
    const next =
      index >= 0 && index < siblings.length - 1 ? siblings[index + 1] : null;

    // `up` prefers the explicit parent link the pyramid generator writes,
    // falling back to the first league of the tier above so that a
    // hand-created league still gets a usable link instead of a dead end.
    const up =
      league.tier > 1
        ? league.parentLeagueId
          ? await LeagueEntity.findOne({
              where: { id: league.parentLeagueId },
            })
          : await LeagueEntity.findOne({
              where: { tier: league.tier - 1 },
              order: { tierDivision: 'ASC' },
            })
        : null;

    // `down` is one of possibly four children; the first by division is the
    // one a reader expects when stepping down a level.
    const down =
      (await LeagueEntity.findOne({
        where: { parentLeagueId: league.id },
        order: { tierDivision: 'ASC' },
      })) ??
      (await LeagueEntity.findOne({
        where: { tier: league.tier + 1 },
        order: { tierDivision: 'ASC' },
      }));

    return plainToInstance(LeagueContextResDto, {
      league: this.toNeighbour(league),
      tierCount: Number(tierRange?.maxTier ?? league.tier),
      divisionsInTier: siblings.length,
      prev: prev ? this.toNeighbour(prev) : null,
      next: next ? this.toNeighbour(next) : null,
      up: up ? this.toNeighbour(up) : null,
      down: down ? this.toNeighbour(down) : null,
    });
  }

  private toNeighbour(league: {
    id: number;
    name: string;
    country?: string;
    tier: number;
    tierDivision: number;
  }): LeagueNeighbourDto {
    return {
      id: league.id,
      name: league.name,
      country: league.country || 'CN',
      tier: league.tier,
      tierDivision: league.tierDivision,
    };
  }

  private async loadPyramidLeagues(): Promise<PyramidLeagueNode[]> {
    const loader = async (): Promise<PyramidLeagueNode[]> => {
      const leagues = await LeagueEntity.find({
        order: { tier: 'ASC', tierDivision: 'ASC' },
      });
      return leagues.map((l) => ({
        id: l.id,
        name: l.name,
        country: l.country || 'CN',
        tier: l.tier,
        tierDivision: l.tierDivision,
        maxTeams: l.maxTeams,
        promotionSlots: l.promotionSlots,
        playoffSlots: l.playoffSlots,
        relegationSlots: l.relegationSlots,
        status: l.status,
        parentLeagueId: l.parentLeagueId ?? null,
        createdAt: l.createdAt,
        updatedAt: l.updatedAt,
      }));
    };

    if (!this.leagueCache) {
      return loader();
    }

    return this.leagueCache.getOrSet(
      this.leagueCache.pyramidKey(),
      LEAGUE_CACHE_TTL.PYRAMID_MS,
      loader,
    );
  }

  private findInPyramid(
    pyramid: PyramidLeagueNode[],
    id: number | string,
  ): PyramidLeagueNode | undefined {
    if (this.isNumericId(id)) {
      const numId = Number(id);
      return pyramid.find((row) => row.id === numId);
    }
    const name = this.slugToName(String(id));
    return pyramid.find((row) => row.name === name);
  }

  private slugToName(slug: string): string {
    return slug
      .split('-')
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ');
  }

  private mapNodeToResDto(league: PyramidLeagueNode): LeagueResDto {
    return plainToInstance(LeagueResDto, {
      id: league.id,
      name: league.name,
      country: league.country || 'CN',
      tier: league.tier,
      tierDivision: league.tierDivision,
      maxTeams: league.maxTeams,
      promotionSlots: league.promotionSlots,
      playoffSlots: league.playoffSlots,
      relegationSlots: league.relegationSlots,
      status: league.status,
      createdAt: league.createdAt,
      updatedAt: league.updatedAt,
    });
  }

  /**
   * Squad condition for every club in one league.
   *
   * Four counters from four different tables, all of the shape "count rows
   * for a set of team ids". They run as four grouped queries and are merged
   * in Node rather than as one JOIN: a single query would need four LEFT
   * JOINs, which multiply rows (a club with 3 injured and 2 listed yields 6
   * rows) and force COUNT(DISTINCT) corrections on every column. Four small
   * indexed scans are cheaper to read and cheaper to keep correct.
   *
   * Rank order is the standings order, so the board lines up with the table
   * above it and a manager can read "who is 3rd and also has two players
   * suspended" without re-sorting anything.
   */
  async getTeamStatus(
    id: number | string,
    season?: number,
  ): Promise<LeagueTeamStatusResDto> {
    const leagueId = await this.resolveLeagueId(id);
    const seasonToUse = season ?? this.currentSeason();

    const loader = async (): Promise<LeagueTeamStatusResDto> => {
      // Same sort key as `getStandings`, including the tie-breaks, so the two
      // tables can never disagree about who is above whom.
      const ranked: { teamId: number; teamName: string }[] =
        await this.dataSource.query(
          `
            SELECT s.team_id AS "teamId", t.name AS "teamName"
            FROM league_standing s
            JOIN team t ON t.id = s.team_id
            WHERE s.league_id = $1 AND s.season = $2
            ORDER BY s.points DESC,
                     (s.goals_for - s.goals_against) DESC,
                     s.goals_for DESC,
                     s.wins DESC,
                     s.goals_against ASC,
                     s.team_id ASC
          `,
          [leagueId, seasonToUse],
        );

      if (ranked.length === 0) {
        return plainToInstance(
          LeagueTeamStatusResDto,
          {
            items: [],
            season: seasonToUse,
            transferWindowDays: TRANSFER_WINDOW_DAYS,
          },
          { excludeExtraneousValues: true },
        );
      }

      const teamIds = ranked.map((row) => row.teamId);

      const [redCards, injured, listed, transfers] = await Promise.all([
        this.dataSource.query(
          `
            WITH latest_match AS (
              SELECT DISTINCT ON (t.team_id)
                t.team_id,
                t.match_id
              FROM (
                SELECT m.home_team_id AS team_id, m.id AS match_id, m.completed_at, m.scheduled_at
                FROM "match" m
                WHERE m.league_id = $1
                  AND m.season = $2
                  AND m.type = 'league'
                  AND m.is_youth = false
                  AND m.status = 'completed'
                  AND m.home_team_id = ANY($3::int[])
                UNION ALL
                SELECT m.away_team_id AS team_id, m.id AS match_id, m.completed_at, m.scheduled_at
                FROM "match" m
                WHERE m.league_id = $1
                  AND m.season = $2
                  AND m.type = 'league'
                  AND m.is_youth = false
                  AND m.status = 'completed'
                  AND m.away_team_id = ANY($3::int[])
              ) t
              ORDER BY t.team_id, t.completed_at DESC NULLS LAST, t.scheduled_at DESC, t.match_id DESC
            )
            SELECT lm.team_id AS "teamId", COUNT(DISTINCT e.player_id)::int AS "count"
            FROM latest_match lm
            JOIN match_event e
              ON e.match_id = lm.match_id
             AND e.team_id = lm.team_id
            JOIN player p
              ON p.id = e.player_id
             AND p.team_id = lm.team_id
             AND p.is_youth = false
             AND p.deleted_at IS NULL
            WHERE e.type_name = 'red_card'
              -- A forced exit ("injured, nobody left to bring on") is
              -- stored as a red_card so the pitch state is right, but it
              -- is not a suspension: the player already misses time
              -- through the injury itself.
              AND COALESCE(e.data->>'reason', '') <> 'injury_no_sub'
            GROUP BY lm.team_id
          `,
          [leagueId, seasonToUse, teamIds],
        ) as Promise<CountRow[]>,
        this.dataSource.query(
          `
            SELECT p.team_id AS "teamId", COUNT(*)::int AS "count"
            FROM player p
            WHERE p.team_id = ANY($1::int[])
              AND p.is_youth = false
              AND p.current_injury_value > 0
              AND p.deleted_at IS NULL
            GROUP BY p.team_id
          `,
          [teamIds],
        ) as Promise<CountRow[]>,
        this.dataSource.query(
          `
            SELECT a.team_id AS "teamId", COUNT(DISTINCT a.player_id)::int AS "count"
            FROM auction a
            JOIN player p ON p.id = a.player_id
            WHERE a.team_id = ANY($1::int[])
              AND a.status = 'ACTIVE'
              AND a.expires_at > now()
              AND p.team_id = a.team_id
              AND p.is_youth = false
              AND p.deleted_at IS NULL
            GROUP BY a.team_id
          `,
          [teamIds],
        ) as Promise<CountRow[]>,
        this.dataSource.query(
          `
            SELECT x.team_id AS "teamId",
                   SUM(x.joined)::int AS "joined",
                   SUM(x.departed)::int AS "left"
            FROM (
              SELECT to_team_id AS team_id, 1 AS joined, 0 AS departed
              FROM transfer_transaction
              WHERE status = 'COMPLETED'
                AND COALESCE(settled_at, created_at) >= now() - make_interval(days => $2::int)
                AND to_team_id = ANY($1::int[])
              UNION ALL
              SELECT from_team_id AS team_id, 0 AS joined, 1 AS departed
              FROM transfer_transaction
              WHERE status = 'COMPLETED'
                AND COALESCE(settled_at, created_at) >= now() - make_interval(days => $2::int)
                AND from_team_id = ANY($1::int[])
            ) x
            GROUP BY x.team_id
          `,
          [teamIds, TRANSFER_WINDOW_DAYS],
        ) as Promise<TransferRow[]>,
      ]);

      const byTeam = <T extends { teamId: number }>(rows: T[]) =>
        new Map(rows.map((row) => [Number(row.teamId), row]));

      const redCardMap = byTeam(redCards);
      const injuredMap = byTeam(injured);
      const listedMap = byTeam(listed);
      const transferMap = byTeam(transfers);

      return plainToInstance(
        LeagueTeamStatusResDto,
        {
          items: ranked.map((row, index) => ({
            teamId: row.teamId,
            teamName: row.teamName,
            position: index + 1,
            redCards: redCardMap.get(row.teamId)?.count ?? 0,
            injured: injuredMap.get(row.teamId)?.count ?? 0,
            listed: listedMap.get(row.teamId)?.count ?? 0,
            joined: transferMap.get(row.teamId)?.joined ?? 0,
            left: transferMap.get(row.teamId)?.left ?? 0,
          })),
          season: seasonToUse,
          transferWindowDays: TRANSFER_WINDOW_DAYS,
        },
        { excludeExtraneousValues: true },
      );
    };

    if (!this.leagueCache) {
      return loader();
    }

    return this.leagueCache.getOrSet(
      this.leagueCache.teamStatusKey(leagueId, seasonToUse),
      LEAGUE_CACHE_TTL.TEAM_STATUS_MS,
      loader,
    );
  }

  /**
   * The season the world is in right now.
   *
   * Not derived from this league's tables on purpose. Season is a property of
   * the game clock (`system_config.init_date` + `currentSeasonWeek()`), and
   * every other surface — training ticks, finance, transfers, the page header
   * — already reads it from there. Re-deriving it per league from
   * `MAX(match.season)` / `MAX(league_standing.season)` invents a second
   * source that drifts the moment a league's schedule lags: the header would
   * say "season 2" while this page showed season 1 numbers, with nothing to
   * indicate which one was lying.
   *
   * The one thing the tables are still good for is *which seasons exist to be
   * looked at* — that is `collectStatsSeasons()` below, a different question.
   */
  isHistoricalSeason(season?: number): boolean {
    return season !== undefined && season < this.currentSeason();
  }

  private currentSeason(): number {
    return this.gameState.getCurrentSeasonWeek().season;
  }

  private isNumericId(id: number | string): boolean {
    if (typeof id === 'number') {
      return Number.isInteger(id) && id > 0;
    }
    return /^\d+$/.test(id.trim());
  }

  async create(reqDto: CreateLeagueReqDto): Promise<LeagueResDto> {
    const league = new LeagueEntity({
      name: reqDto.name,
      status: reqDto.status || 'active',
      tier: reqDto.tier || 1,
      tierDivision: reqDto.tierDivision || 1,
      maxTeams: reqDto.maxTeams || 16,
      promotionSlots: reqDto.promotionSlots ?? 1,
      playoffSlots: reqDto.playoffSlots ?? 4,
      relegationSlots: reqDto.relegationSlots ?? 4,
      parentLeagueId: reqDto.parentLeagueId ?? null,
    });

    await league.save();
    await this.leagueCache?.invalidatePyramid();

    return this.mapToResDto(league);
  }

  async update(id: number, reqDto: UpdateLeagueReqDto): Promise<LeagueResDto> {
    assert(id, 'id is required');
    const league = await LeagueEntity.findOneByOrFail({ id });

    if (reqDto.name) league.name = reqDto.name;
    if (reqDto.status) league.status = reqDto.status;
    if (reqDto.tier) league.tier = reqDto.tier;
    if (reqDto.tierDivision) league.tierDivision = reqDto.tierDivision;
    if (reqDto.maxTeams) league.maxTeams = reqDto.maxTeams;
    if (reqDto.promotionSlots !== undefined)
      league.promotionSlots = reqDto.promotionSlots;
    if (reqDto.playoffSlots !== undefined)
      league.playoffSlots = reqDto.playoffSlots;
    if (reqDto.relegationSlots !== undefined)
      league.relegationSlots = reqDto.relegationSlots;
    if (reqDto.parentLeagueId !== undefined)
      league.parentLeagueId = reqDto.parentLeagueId;

    await league.save();
    await this.leagueCache?.invalidatePyramid();

    return this.mapToResDto(league);
  }

  async delete(id: number): Promise<void> {
    assert(id, 'id is required');
    const league = await LeagueEntity.findOneByOrFail({ id });
    await league.softRemove();
    await this.leagueCache?.invalidatePyramid();
  }

  /**
   * Aggregated overview payload for the main league page: league metadata,
   * pyramid navigation context, sorted standings with recent form, season
   * matchday progress, and only the last completed + next scheduled matchdays
   * (<= 16 lightweight match rows instead of all 500).
   */
  async getOverview(
    id: number | string,
    season?: number,
  ): Promise<LeagueOverviewResDto> {
    const leagueId = await this.resolveLeagueId(id);
    const seasonToUse = season ?? this.currentSeason();

    const loader = async (): Promise<LeagueOverviewResDto> => {
      const [league, context, standings, summary] = await Promise.all([
        this.findOne(leagueId),
        this.getContext(leagueId),
        this.getStandings(leagueId, seasonToUse),
        this.loadMatchdaySummary(leagueId, seasonToUse),
      ]);

      return plainToInstance(
        LeagueOverviewResDto,
        {
          league,
          context,
          standings,
          progress: summary.progress,
          lastMatchweek: summary.lastMatchweek,
          nextMatchweek: summary.nextMatchweek,
          lastRound: summary.lastRound,
          nextRound: summary.nextRound,
          lastMatchday: summary.lastMatchday,
          nextMatchday: summary.nextMatchday,
          hasLiveMatch: summary.hasLiveMatch,
        },
        { excludeExtraneousValues: true },
      );
    };

    if (!this.leagueCache) {
      return loader();
    }

    const current = this.currentSeason();
    return this.leagueCache.getOrSet(
      this.leagueCache.overviewKey(leagueId, seasonToUse),
      (res) =>
        seasonToUse < current
          ? LEAGUE_CACHE_TTL.HISTORICAL_MS
          : res.hasLiveMatch
            ? LEAGUE_CACHE_TTL.LIVE_MS
            : LEAGUE_CACHE_TTL.OVERVIEW_MS,
      loader,
    );
  }

  /**
   * Lightweight season fixture list for `/league/[id]/fixtures`.
   * Excludes cup matches, stadium/tactics joins, and masks live match scores.
   */
  async getFixtures(
    id: number | string,
    season?: number,
  ): Promise<LeagueFixturesResDto> {
    const leagueId = await this.resolveLeagueId(id);
    const seasonToUse = season ?? this.currentSeason();

    const loader = async (): Promise<LeagueFixturesResDto> => {
      const [league, rows] = await Promise.all([
        this.findOne(leagueId),
        this.dataSource.query(
          `
            SELECT
              m.id AS "id",
              m.league_id AS "leagueId",
              m.season::int AS "season",
              m.week::int AS "week",
              m.round::int AS "round",
              m.status AS "status",
              m.type AS "type",
              m.scheduled_at AS "scheduledAt",
              CASE WHEN m.status = 'completed' THEN m.home_score::int ELSE NULL END AS "homeScore",
              CASE WHEN m.status = 'completed' THEN m.away_score::int ELSE NULL END AS "awayScore",
              m.home_team_id AS "homeTeamId",
              ht.name AS "homeTeamName",
              m.away_team_id AS "awayTeamId",
              at.name AS "awayTeamName"
            FROM "match" m
            JOIN "team" ht ON ht.id = m.home_team_id
            JOIN "team" at ON at.id = m.away_team_id
            WHERE m.league_id = $1
              AND m.season = $2
              AND m.type = 'league'
              AND m.is_youth = false
            ORDER BY m.scheduled_at ASC, m.id ASC
          `,
          [leagueId, seasonToUse],
        ) as Promise<LeagueMatchSummaryRow[]>,
      ]);

      const matches = rows.map((row) => this.mapMatchSummaryRow(row));
      const hasLiveMatch = matches.some(
        (m) => m.status === MatchStatus.IN_PROGRESS,
      );

      return plainToInstance(
        LeagueFixturesResDto,
        {
          league,
          season: seasonToUse,
          hasLiveMatch,
          matches,
        },
        { excludeExtraneousValues: true },
      );
    };

    if (!this.leagueCache) {
      return loader();
    }

    const current = this.currentSeason();
    return this.leagueCache.getOrSet(
      this.leagueCache.fixturesKey(leagueId, seasonToUse),
      (res) =>
        seasonToUse < current
          ? LEAGUE_CACHE_TTL.HISTORICAL_MS
          : res.hasLiveMatch
            ? LEAGUE_CACHE_TTL.LIVE_MS
            : LEAGUE_CACHE_TTL.OVERVIEW_MS,
      loader,
    );
  }

  private async loadMatchdaySummary(
    leagueId: number,
    season: number,
  ): Promise<{
    progress: LeagueSeasonProgressDto;
    lastMatchweek: number | null;
    nextMatchweek: number | null;
    lastRound: number | null;
    nextRound: number | null;
    lastMatchday: LeagueMatchSummaryDto[];
    nextMatchday: LeagueMatchSummaryDto[];
    hasLiveMatch: boolean;
  }> {
    const aggRows = (await this.dataSource.query(
      `
        SELECT
          m.week::int AS "week",
          COALESCE(m.round, 1)::int AS "round",
          MIN(m.scheduled_at) AS "firstKickoff",
          BOOL_AND(m.status = 'completed') AS "allCompleted",
          MAX(m.scheduled_at) FILTER (WHERE m.status = 'completed') AS "lastCompletedKickoff",
          MIN(m.scheduled_at) FILTER (WHERE m.status IN ('scheduled', 'tactics_locked')) AS "nextUpcomingKickoff",
          BOOL_OR(m.status = 'in_progress') AS "hasLive"
        FROM "match" m
        WHERE m.league_id = $1
          AND m.season = $2
          AND m.type = 'league'
          AND m.is_youth = false
        GROUP BY m.week, COALESCE(m.round, 1)
        ORDER BY MIN(m.scheduled_at) ASC
      `,
      [leagueId, season],
    )) as MatchdayAggRow[];

    const total = aggRows.length;
    const completed = aggRows.filter((row) => Boolean(row.allCompleted)).length;
    const current = total === 0 ? 1 : Math.min(total, completed + 1);
    const hasLiveMatch = aggRows.some((row) => Boolean(row.hasLive));

    let currentWeek = 1;
    let liveGroup: {
      week: number;
      round: number;
      ordinal: number;
      ts: number;
    } | null = null;
    let lastCompletedGroup: {
      week: number;
      round: number;
      ordinal: number;
      ts: number;
    } | null = null;

    for (let index = 0; index < aggRows.length; index++) {
      const row = aggRows[index];
      const week = Number(row.week);
      const round = Number(row.round);
      const ordinal = index + 1;

      if (row.hasLive) {
        if (week > currentWeek) currentWeek = week;
        const ts = new Date(row.firstKickoff).getTime();
        if (!liveGroup || ts > liveGroup.ts) {
          liveGroup = { week, round, ordinal, ts };
        }
      }

      if (row.lastCompletedKickoff != null) {
        if (week > currentWeek) currentWeek = week;
        const ts = new Date(row.lastCompletedKickoff).getTime();
        if (!lastCompletedGroup || ts > lastCompletedGroup.ts) {
          lastCompletedGroup = { week, round, ordinal, ts };
        }
      }
    }

    const activeGroup = liveGroup ?? lastCompletedGroup;

    let nextGroup: {
      week: number;
      round: number;
      ordinal: number;
      ts: number;
    } | null = null;

    for (let index = 0; index < aggRows.length; index++) {
      const row = aggRows[index];
      if (row.nextUpcomingKickoff == null) continue;
      const week = Number(row.week);
      const round = Number(row.round);
      const ordinal = index + 1;
      if (
        liveGroup &&
        week === liveGroup.week &&
        round === liveGroup.round
      ) {
        continue;
      }
      const ts = new Date(row.nextUpcomingKickoff).getTime();
      if (!nextGroup || ts < nextGroup.ts) {
        nextGroup = { week, round, ordinal, ts };
      }
    }

    const progress: LeagueSeasonProgressDto = {
      season,
      week: currentWeek,
      current,
      total,
      completed,
    };

    if (!activeGroup && !nextGroup) {
      return {
        progress,
        lastMatchweek: null,
        nextMatchweek: null,
        lastRound: null,
        nextRound: null,
        lastMatchday: [],
        nextMatchday: [],
        hasLiveMatch,
      };
    }

    const clauses: string[] = [];
    const params: unknown[] = [leagueId, season];

    if (activeGroup) {
      const wIdx = params.push(activeGroup.week);
      const rIdx = params.push(activeGroup.round);
      clauses.push(
        liveGroup
          ? `(m.week = $${wIdx} AND COALESCE(m.round, 1) = $${rIdx} AND m.status IN ('in_progress', 'completed', 'scheduled', 'tactics_locked'))`
          : `(m.week = $${wIdx} AND COALESCE(m.round, 1) = $${rIdx} AND m.status = 'completed')`,
      );
    }
    if (nextGroup) {
      const wIdx = params.push(nextGroup.week);
      const rIdx = params.push(nextGroup.round);
      clauses.push(
        `(m.week = $${wIdx} AND COALESCE(m.round, 1) = $${rIdx} AND m.status IN ('scheduled', 'tactics_locked'))`,
      );
    }

    const matchRows = (await this.dataSource.query(
      `
        SELECT
          m.id AS "id",
          m.league_id AS "leagueId",
          m.season::int AS "season",
          m.week::int AS "week",
          m.round::int AS "round",
          m.status AS "status",
          m.type AS "type",
          m.scheduled_at AS "scheduledAt",
          CASE WHEN m.status = 'completed' THEN m.home_score::int ELSE NULL END AS "homeScore",
          CASE WHEN m.status = 'completed' THEN m.away_score::int ELSE NULL END AS "awayScore",
          m.home_team_id AS "homeTeamId",
          ht.name AS "homeTeamName",
          m.away_team_id AS "awayTeamId",
          at.name AS "awayTeamName",
          m.first_half_injury_time AS "firstHalfInjuryTime",
          m.second_half_injury_time AS "secondHalfInjuryTime",
          m.has_extra_time AS "hasExtraTime"
        FROM "match" m
        JOIN "team" ht ON ht.id = m.home_team_id
        JOIN "team" at ON at.id = m.away_team_id
        WHERE m.league_id = $1
          AND m.season = $2
          AND m.type = 'league'
          AND m.is_youth = false
          AND (${clauses.join(' OR ')})
        ORDER BY m.scheduled_at ASC, m.id ASC
      `,
      params,
    )) as LeagueMatchSummaryRow[];

    const lastMatchday: LeagueMatchSummaryDto[] = [];
    const nextMatchday: LeagueMatchSummaryDto[] = [];
    const rowByMatchId = new Map<number, LeagueMatchSummaryRow>();

    for (const row of matchRows) {
      rowByMatchId.set(Number(row.id), row);
      const dto = this.mapMatchSummaryRow(row);
      const roundVal = dto.round ?? 1;
      const matchesActiveGroup =
        activeGroup &&
        dto.week === activeGroup.week &&
        roundVal === activeGroup.round &&
        (liveGroup
          ? dto.status === MatchStatus.IN_PROGRESS ||
            dto.status === MatchStatus.COMPLETED ||
            dto.status === MatchStatus.SCHEDULED ||
            dto.status === MatchStatus.TACTICS_LOCKED
          : dto.status === MatchStatus.COMPLETED);

      if (matchesActiveGroup) {
        lastMatchday.push(dto);
      } else if (
        nextGroup &&
        (dto.status === MatchStatus.SCHEDULED ||
          dto.status === MatchStatus.TACTICS_LOCKED) &&
        dto.week === nextGroup.week &&
        roundVal === nextGroup.round
      ) {
        nextMatchday.push(dto);
      }
    }

    const liveMatches = lastMatchday.filter(
      (dto) => dto.status === MatchStatus.IN_PROGRESS,
    );
    if (liveMatches.length > 0) {
      const liveRows = (await this.dataSource.query(
        `
          SELECT
            e.match_id AS "matchId",
            COUNT(*) FILTER (WHERE e.type_name IN ('goal', 'penalty_goal') AND e.is_home = true)::int AS "homeGoals",
            COUNT(*) FILTER (WHERE e.type_name IN ('goal', 'penalty_goal') AND e.is_home = false)::int AS "awayGoals"
          FROM match_event e
          WHERE e.match_id = ANY($1::int[])
            AND e.is_revealed = true
          GROUP BY e.match_id
        `,
        [liveMatches.map((m) => m.id)],
      )) as { matchId: number | string; homeGoals: number | string; awayGoals: number | string }[];

      const scoreByMatch = new Map(
        liveRows.map((r) => [
          Number(r.matchId),
          { home: Number(r.homeGoals), away: Number(r.awayGoals) },
        ]),
      );

      for (const dto of liveMatches) {
        const score = scoreByMatch.get(dto.id);
        dto.homeScore = score?.home ?? 0;
        dto.awayScore = score?.away ?? 0;
        const raw = rowByMatchId.get(dto.id);
        dto.currentMinute = computeCurrentInGameMinute({
          scheduledAt: new Date(dto.scheduledAt),
          firstHalfInjuryTime: raw?.firstHalfInjuryTime,
          secondHalfInjuryTime: raw?.secondHalfInjuryTime,
          hasExtraTime: Boolean(raw?.hasExtraTime),
        });
      }
    }

    if (!liveGroup) {
      // Reverse completed matchday kickoff order to match `matchdayGroups`
      // ("most recent completed matchday first") when timestamps differ.
      lastMatchday.sort((a, b) => b.scheduledAt.localeCompare(a.scheduledAt));
    }

    return {
      progress,
      lastMatchweek: lastMatchday[0]?.week ?? null,
      nextMatchweek: nextMatchday[0]?.week ?? null,
      lastRound:
        lastMatchday[0]?.round ?? (activeGroup ? activeGroup.ordinal : null),
      nextRound:
        nextMatchday[0]?.round ?? (nextGroup ? nextGroup.ordinal : null),
      lastMatchday,
      nextMatchday,
      hasLiveMatch,
    };
  }

  private mapMatchSummaryRow(row: LeagueMatchSummaryRow): LeagueMatchSummaryDto {
    const scheduledAt =
      row.scheduledAt instanceof Date
        ? row.scheduledAt.toISOString()
        : new Date(row.scheduledAt).toISOString();

    return {
      id: Number(row.id),
      leagueId: Number(row.leagueId),
      season: Number(row.season),
      week: Number(row.week),
      round: row.round !== null && row.round !== undefined ? Number(row.round) : null,
      status: row.status,
      type: row.type ?? MatchType.LEAGUE,
      scheduledAt,
      homeScore:
        row.homeScore !== null && row.homeScore !== undefined
          ? Number(row.homeScore)
          : null,
      awayScore:
        row.awayScore !== null && row.awayScore !== undefined
          ? Number(row.awayScore)
          : null,
      homeTeam: {
        id: Number(row.homeTeamId),
        name: row.homeTeamName ?? 'TBD',
      },
      awayTeam: {
        id: Number(row.awayTeamId),
        name: row.awayTeamName ?? 'TBD',
      },
    };
  }

  async getStandings(
    id: number | string,
    season?: number,
  ): Promise<LeagueStandingResDto[]> {
    const leagueId = await this.resolveLeagueId(id);
    const seasonToUse = season ?? this.currentSeason();

    const loader = async (): Promise<LeagueStandingResDto[]> => {
      // Sort in the DB so the FE receives rows already in rank order, using
      // the SAME key as `MatchCompletionService.recalculateLeaguePositions`
      // and `league-structure.service.ts`.
      const standings = await LeagueStandingEntity.createQueryBuilder('s')
        .leftJoinAndSelect('s.team', 'team')
        .where('s.leagueId = :leagueId', { leagueId })
        .andWhere('s.season = :season', { season: seasonToUse })
        .orderBy('s.points', 'DESC')
        .addOrderBy('s.goalsFor - s.goalsAgainst', 'DESC')
        .addOrderBy('s.goalsFor', 'DESC')
        .addOrderBy('s.wins', 'DESC')
        .addOrderBy('s.goalsAgainst', 'ASC')
        .addOrderBy('s.teamId', 'ASC')
        .getMany();

      const recentMatchesByTeam = await this.loadRecentForm(
        leagueId,
        seasonToUse,
      );

      // Build recentMatches with details for each team
      const teamRecentMatches: Record<number, any[]> = {};
      for (const standing of standings) {
        const teamMatches = recentMatchesByTeam.get(standing.teamId) ?? [];

        const matches = [];
        for (const m of teamMatches) {
          const isHome = m.homeTeamId === standing.teamId;
          const myScore = isHome ? m.homeScore : m.awayScore;
          const oppScore = isHome ? m.awayScore : m.homeScore;
          const opponentName = isHome
            ? (m.awayTeamName ?? 'Unknown')
            : (m.homeTeamName ?? 'Unknown');

          let result: 'W' | 'D' | 'L';
          if (myScore > oppScore) result = 'W';
          else if (myScore < oppScore) result = 'L';
          else result = 'D';

          matches.push({
            matchId: Number(m.matchId),
            result,
            homeScore: m.homeScore,
            awayScore: m.awayScore,
            opponentName,
            isHome,
            scheduledAt: m.completedAtIso || m.scheduledAtIso || '',
          });
        }
        teamRecentMatches[standing.teamId] = matches;
      }

      const result = standings.map((s) => {
        const recentMatches = teamRecentMatches[s.teamId] || [];
        return {
          ...s,
          goalDifference: s.goalsFor - s.goalsAgainst,
          teamName: s.team?.name || 'Unknown',
          recentMatches,
        };
      });

      result.forEach((item, index) => {
        item.position = index + 1;
      });

      return plainToInstance(LeagueStandingResDto, result, {
        excludeExtraneousValues: true,
      });
    };

    if (!this.leagueCache) {
      return loader();
    }

    const ttl =
      seasonToUse < this.currentSeason()
        ? LEAGUE_CACHE_TTL.HISTORICAL_MS
        : LEAGUE_CACHE_TTL.STANDINGS_MS;

    return this.leagueCache.getOrSet(
      this.leagueCache.standingsKey(leagueId, seasonToUse),
      ttl,
      loader,
    );
  }

  /**
   * The last `RECENT_FORM_MATCHES` completed matches for every team in a
   * league+season, as a Map keyed by teamId and already ordered most
   * recent first.
   *
   * ## Why raw SQL
   *
   * The shape needed is "top N per group", which needs a window
   * function. TypeORM's query builder has no portable API for that, and
   * the previous implementation approximated it in Node — loading the
   * whole season and filtering it once per team.
   *
   * The query:
   *   1. `per_team` — a `UNION ALL` that expands each match into one row
   *      per participant, carrying the OPPONENT's name along. Both halves
   *      hit `(league_id, season, status, completed_at)`.
   *   2. `ranked` — `ROW_NUMBER() OVER (PARTITION BY team_id ORDER BY
   *      completed_at DESC, id DESC)`; `id DESC` is a deterministic
   *      tie-break so two matches completed in the same millisecond don't
   *      swap places between requests.
   *   3. outer — keep `rn <= 5`.
   *
   * `completed_at DESC NULLS LAST` keeps matches that were completed
   * without a timestamp (older rows / admin replays) out of the "recent"
   * strip rather than letting NULLs sort to the top.
   */
  private async loadRecentForm(
    leagueId: number,
    season: number,
  ): Promise<Map<number, RecentFormRow[]>> {
    // Raw SQL, deliberately, and NOT via QueryBuilder.
    //
    // `.from(<string>, alias)` does not accept a subquery string: TypeORM
    // keeps its own main FROM and treats the string as a *table name*, so
    // it emitted
    //
    //   FROM "match" "MatchEntity", "(SELECT * FROM (...) p" "p"
    //
    // and then applied its property replacement inside that string,
    // rewriting `m.home_team_id` to `m"."home_team_id`. Postgres rejected
    // it with `improper qualified name (too many dotted names)`, which
    // surfaced as a 500 on `GET /leagues/:id/standings` — the whole
    // standings page, not just the form strip.
    //
    // Renaming the inner alias does not help: the outer FROM was still
    // emitted. `QueryBuilder.from()` wants a SelectQueryBuilder, and
    // building this UNION ALL of two window queries as one is far more
    // code than it is worth.
    //
    // `dataSource.query` passes the string through untouched. It is the
    // same connection pool and the same parameter binding ($1/$2/$3), so
    // there is no injection surface — the values are still bound, not
    // interpolated.
    //
    // The window ranks ACROSS both halves. Running ROW_NUMBER() inside each
    // UNION arm (partitioned by home_team_id in one, away_team_id in the
    // other) and filtering `rn <= 5` kept five home AND five away matches per
    // team — ten rows, not five — so the strip's own slice then threw away
    // the newest results.
    const rows = (await this.dataSource.query(
      `
        WITH per_team AS (
          SELECT
            m.home_team_id AS team_id,
            m.id AS match_id,
            m.home_team_id, m.away_team_id,
            m.home_score, m.away_score,
            m.completed_at, m.scheduled_at,
            ht.name AS home_team_name,
            at.name AS away_team_name
          FROM "match" m
          LEFT JOIN "team" ht ON ht.id = m.home_team_id
          LEFT JOIN "team" at ON at.id = m.away_team_id
          WHERE m.league_id = $1
            AND m.season = $2
            AND m.status = 'completed'
          UNION ALL
          SELECT
            m.away_team_id,
            m.id,
            m.home_team_id, m.away_team_id,
            m.home_score, m.away_score,
            m.completed_at, m.scheduled_at,
            ht.name,
            at.name
          FROM "match" m
          LEFT JOIN "team" ht ON ht.id = m.home_team_id
          LEFT JOIN "team" at ON at.id = m.away_team_id
          WHERE m.league_id = $1
            AND m.season = $2
            AND m.status = 'completed'
        ),
        ranked AS (
          SELECT
            p.*,
            ROW_NUMBER() OVER (
              PARTITION BY p.team_id
              ORDER BY p.completed_at DESC NULLS LAST, p.match_id DESC
            ) AS rn
          FROM per_team p
        )
        SELECT
          p.team_id             AS "teamId",
          p.match_id            AS "matchId",
          p.home_score          AS "homeScore",
          p.away_score          AS "awayScore",
          p.home_team_id        AS "homeTeamId",
          p.away_team_id        AS "awayTeamId",
          p.home_team_name      AS "homeTeamName",
          p.away_team_name      AS "awayTeamName",
          p.completed_at        AS "completedAtIso",
          p.scheduled_at        AS "scheduledAtIso"
        FROM ranked p
        WHERE p.rn <= $3
      `,
      [leagueId, season, RECENT_FORM_MATCHES],
    )) as RecentFormRow[];

    const byTeam = new Map<number, RecentFormRow[]>();
    for (const row of rows) {
      const tid = Number(row.teamId);
      const list = byTeam.get(tid) ?? [];
      list.push(row);
      byTeam.set(tid, list);
    }
    // The outer SELECT has no ORDER BY of its own, so restore the
    // per-team most-recent-first ordering the DTO's `recentMatches[0]`
    // relies on.
    for (const [teamId, list] of byTeam) {
      list.sort((a, b) => (a.completedAtIso < b.completedAtIso ? 1 : -1));
      byTeam.set(teamId, list.slice(0, RECENT_FORM_MATCHES));
    }
    return byTeam;
  }

  private mapToResDto(league: LeagueEntity): LeagueResDto {
    return plainToInstance(LeagueResDto, {
      id: league.id,
      name: league.name,
      country: league.country || 'CN',
      tier: league.tier,
      tierDivision: league.tierDivision,
      maxTeams: league.maxTeams,
      promotionSlots: league.promotionSlots,
      playoffSlots: league.playoffSlots,
      relegationSlots: league.relegationSlots,
      status: league.status,
      createdAt: league.createdAt,
      updatedAt: league.updatedAt,
    });
  }

  /**
   * Everything the league data page draws, for one season.
   *
   * One request instead of six: every block is scoped by the same
   * `(league, season)` pair, and a page that fans out five calls can finish
   * painting half of itself on the previous season when the selector changes
   * mid-flight.
   *
   * Season resolution is `season ?? clock`, never "what does this league's
   * data say" — see `currentSeason()`.
   */
  async getLeagueStats(id: number | string, season?: number): Promise<LeagueStatsResDto> {
    const leagueId = await this.resolveLeagueId(id);
    const seasonToUse = season ?? this.currentSeason();

    const loader = async (): Promise<LeagueStatsResDto> => {
      const [
        playedSeasons,
        goals,
        assists,
        saves,
        tackles,
        teams,
        records,
        discipline,
      ] = await Promise.all([
        this.collectStatsSeasons(leagueId),
        this.loadBoard(leagueId, seasonToUse, 'goals'),
        this.loadBoard(leagueId, seasonToUse, 'assists'),
        this.loadBoard(leagueId, seasonToUse, 'saves'),
        this.loadBoard(leagueId, seasonToUse, 'tackles'),
        this.loadTeamRows(leagueId, seasonToUse),
        this.loadRecords(leagueId, seasonToUse),
        this.loadDiscipline(leagueId, seasonToUse),
      ]);

      // The clock's season is always offered, even in pre-season when it has
      // no matches yet: a selector that omitted the live season would leave the
      // page parked on last year while the header reads the new one.
      const seasons = playedSeasons.includes(seasonToUse)
        ? playedSeasons
        : [...playedSeasons, seasonToUse].sort((a, b) => b - a);

      return plainToInstance(
        LeagueStatsResDto,
        {
          season: seasonToUse,
          seasons,
          leaderboards: { goals, assists, saves, tackles },
          teams,
          records,
          discipline,
        },
        { excludeExtraneousValues: true },
      );
    };

    if (!this.leagueCache) {
      return loader();
    }

    const ttl =
      seasonToUse < this.currentSeason()
        ? LEAGUE_CACHE_TTL.HISTORICAL_MS
        : LEAGUE_CACHE_TTL.STATS_MS;

    return this.leagueCache.getOrSet(
      this.leagueCache.statsKey(leagueId, seasonToUse),
      ttl,
      loader,
    );
  }

  /**
   * One board, fully listed — the "see all" page.
   *
   * The summary response ships ten rows per board because that is all a card
   * holds. This one takes a `limit` (capped at `MAX_BOARD_SIZE`) so the
   * standalone page can show the whole list without inventing a second shape
   * for the same data.
   *
   * `total` is counted by the same WHERE clause the list uses, so a caller
   * that asked for 20 of 47 can say so instead of pretending the board ends.
   */
  async getLeagueBoard(
    id: number | string,
    metric: LeagueBoardMetric,
    season?: number,
    limit: number = MAX_BOARD_SIZE,
  ): Promise<LeagueBoardResDto> {
    const leagueId = await this.resolveLeagueId(id);
    const seasonToUse = season ?? this.currentSeason();
    const take = Math.min(Math.max(limit, 1), MAX_BOARD_SIZE);

    const loader = async (): Promise<LeagueBoardResDto> => {
      const [playedSeasons, entries, cardEntries, totals] = await Promise.all([
        this.collectStatsSeasons(leagueId),
        metric === 'cards'
          ? Promise.resolve([] as LeagueBoardEntryDto[])
          : this.loadBoard(
              leagueId,
              seasonToUse,
              metric as BoardStatMetric,
              take,
            ),
        metric === 'cards'
          ? this.loadCardBoard(leagueId, seasonToUse, take)
          : Promise.resolve([] as LeagueCardEntryDto[]),
        this.countBoardRows(leagueId, seasonToUse, metric),
      ]);

      const seasons = playedSeasons.includes(seasonToUse)
        ? playedSeasons
        : [...playedSeasons, seasonToUse].sort((a, b) => b - a);

      return plainToInstance(
        LeagueBoardResDto,
        {
          season: seasonToUse,
          seasons,
          metric,
          entries,
          cardEntries,
          total: totals,
        },
        { excludeExtraneousValues: true },
      );
    };

    if (!this.leagueCache) {
      return loader();
    }

    const ttl =
      seasonToUse < this.currentSeason()
        ? LEAGUE_CACHE_TTL.HISTORICAL_MS
        : LEAGUE_CACHE_TTL.STATS_MS;

    return this.leagueCache.getOrSet(
      this.leagueCache.boardKey(leagueId, metric, seasonToUse, take),
      ttl,
      loader,
    );
  }

  /**
   * How many players qualified for a board, using the same predicates as the
   * list query. Cards count either colour; the stat boards count only rows
   * with a positive value, matching their `> 0` filter.
   */
  private async countBoardRows(
    leagueId: number,
    season: number,
    metric: LeagueBoardMetric,
  ): Promise<number> {
    const predicate =
      metric === 'cards'
        ? '(yellow_cards > 0 OR red_cards > 0)'
        : `${metric} > 0`;

    const rows: { total: string | number }[] = await this.dataSource.query(
      `
        SELECT COUNT(*)::int AS "total"
        FROM player_competition_stats
        WHERE league_id = $1
          AND season = $2
          AND competition_type = 'LEAGUE'
          AND ${predicate}
      `,
      [leagueId, season],
    );

    return Number(rows[0]?.total ?? 0);
  }

  /**
   * Seasons that have at least one match, newest first.
   *
   * "Which seasons can I look at" is a data question, so it is answered from
   * data — unlike "which season is it", which comes from the clock. A season
   * with every fixture postponed still counts: the row exists, the page can
   * show its (empty) table honestly.
   */
  private async collectStatsSeasons(leagueId: number): Promise<number[]> {
    const rows: { season: number | string }[] = await this.dataSource.query(
      'SELECT DISTINCT season FROM match WHERE league_id = $1 ORDER BY season DESC',
      [leagueId],
    );
    return rows
      .map((row) => Number(row.season))
      .filter((season) => Number.isFinite(season) && season > 0);
  }

  /**
   * One player board (goals, assists, saves or tackles).
   *
   * `player_competition_stats` already stores all four plus appearances, so
   * this is one indexed read rather than an event-stream aggregation. The
   * column name is picked from a closed set — it is interpolated into the SQL
   * because Postgres cannot parameterise an identifier.
   */
  private async loadBoard(
    leagueId: number,
    season: number,
    metric: BoardStatMetric,
    limit: number = BOARD_SIZE,
  ): Promise<LeagueBoardEntryDto[]> {
    const column = metric;

    const rows: LeagueBoardRow[] = await this.dataSource.query(
      `
        SELECT p.id            AS "playerId",
               p.name          AS "name",
               p.position      AS "position",
               p.team_id       AS "teamId",
               t.name          AS "teamName",
               s.${column}::int      AS "value",
               s.appearances::int    AS "appearances",
               (p.deleted_at IS NOT NULL) AS "isReleased"
        FROM player_competition_stats s
        JOIN player p ON p.id = s.player_id
        LEFT JOIN team t ON t.id = p.team_id
        WHERE s.league_id = $1
          AND s.season = $2
          AND s.competition_type = 'LEAGUE'
          AND s.${column} > 0
        ORDER BY s.${column} DESC, s.appearances ASC, p.id ASC
        LIMIT $3
      `,
      [leagueId, season, limit],
    );

    return rows.map((row) => ({
      playerId: Number(row.playerId),
      name: row.name,
      position: row.position,
      teamId: row.teamId === null ? null : Number(row.teamId),
      teamName: row.teamName,
      value: Number(row.value),
      appearances: Number(row.appearances),
      isReleased: Boolean(row.isReleased),
    }));
  }

  /**
   * The discipline board: reds weigh double, so a straight red outranks two
   * yellows rather than tying with them.
   */
  private async loadCardBoard(
    leagueId: number,
    season: number,
    limit: number = BOARD_SIZE,
  ): Promise<LeagueCardEntryDto[]> {
    const rows: LeagueCardRow[] = await this.dataSource.query(
      `
        SELECT p.id            AS "playerId",
               p.name          AS "name",
               p.position      AS "position",
               p.team_id       AS "teamId",
               t.name          AS "teamName",
               s.yellow_cards::int AS "yellow",
               s.red_cards::int    AS "red",
               (p.deleted_at IS NOT NULL) AS "isReleased"
        FROM player_competition_stats s
        JOIN player p ON p.id = s.player_id
        LEFT JOIN team t ON t.id = p.team_id
        WHERE s.league_id = $1
          AND s.season = $2
          AND s.competition_type = 'LEAGUE'
          AND (s.yellow_cards > 0 OR s.red_cards > 0)
        ORDER BY (s.red_cards * 2 + s.yellow_cards) DESC,
                 s.yellow_cards DESC,
                 p.id ASC
        LIMIT $3
      `,
      [leagueId, season, limit],
    );

    return rows.map((row) => ({
      playerId: Number(row.playerId),
      name: row.name,
      position: row.position,
      teamId: row.teamId === null ? null : Number(row.teamId),
      teamName: row.teamName,
      yellow: Number(row.yellow),
      red: Number(row.red),
      isReleased: Boolean(row.isReleased),
    }));
  }

  /**
   * Per-club season totals, averaged or summed depending on the field.
   *
   * The join starts at `match_team_stats` (one row per club per match) so a
   * single pass yields both the scores and the style numbers; reading them
   * from two sources is how a table ends up with 40 goals scored and 38
   * conceded for the same match.
   *
   * Ratios are computed here rather than in SQL because a zero denominator
   * has to become `null` (`0/0` in Postgres is a division error, and `NULLIF`
   * would still leave the caller unable to tell "no shots" from "0%").
   */
  private async loadTeamRows(
    leagueId: number,
    season: number,
  ): Promise<LeagueTeamStatsRowDto[]> {
    // Assists and tackles are player facts, so a club's total comes from the
    // players' season rows rather than from the match snapshot. A player who
    // moved mid-season credits his whole season to his current club — the
    // same rule the player boards use, and the only one this schema states.
    const [rows, totals] = await Promise.all([
      this.dataSource.query(
        `
        SELECT t.id   AS "teamId",
               t.name AS "name",
               COUNT(*)::int AS "played",
               SUM(CASE WHEN m.home_team_id = st.team_id
                        THEN m.home_score ELSE m.away_score END)::int AS "goalsFor",
               SUM(CASE WHEN m.home_team_id = st.team_id
                        THEN m.away_score ELSE m.home_score END)::int AS "goalsAgainst",
               AVG(st.possession_percentage)::float AS "possession",
               SUM(st.shots)::int           AS "shots",
               SUM(st.shots_on_target)::int AS "shotsOnTarget",
               SUM(st.fouls)::int           AS "fouls",
               SUM(st.yellow_cards)::int    AS "yellow",
               SUM(st.red_cards)::int       AS "red"
        FROM match_team_stats st
        JOIN match m ON m.id = st.match_id
        JOIN team t ON t.id = st.team_id
        WHERE m.league_id = $1
          AND m.season = $2
          AND m.status = 'completed'
        GROUP BY t.id, t.name
        ORDER BY "goalsFor" DESC, t.name ASC
      `,
        [leagueId, season],
      ) as Promise<TeamRow[]>,
      this.dataSource.query(
        `
        SELECT p.team_id            AS "teamId",
               SUM(s.assists)::int  AS "assists",
               SUM(s.tackles)::int  AS "tackles"
        FROM player_competition_stats s
        JOIN player p ON p.id = s.player_id
        WHERE s.league_id = $1
          AND s.season = $2
          AND s.competition_type = 'LEAGUE'
        GROUP BY p.team_id
      `,
        [leagueId, season],
      ) as Promise<TeamSeasonTotalsRow[]>,
    ]);

    const totalsByTeam = new Map(
      totals
        .filter((row) => row.teamId != null)
        .map((row) => [Number(row.teamId), row]),
    );

    return rows.map((row) => {
      const teamId = Number(row.teamId);
      const played = Number(row.played);
      const shots = Number(row.shots ?? 0);
      const teamTotals = totalsByTeam.get(teamId);

      return {
        teamId,
        name: row.name,
        played,
        goalsFor: Number(row.goalsFor ?? 0),
        goalsAgainst: Number(row.goalsAgainst ?? 0),
        // pg hands possession back as a 0..100 percentage while every other
        // ratio on this row is 0..1; normalise here so the client formats one
        // kind of number.
        possession:
          row.possession === null ? null : Number(row.possession) / 100,
        shots: played > 0 ? shots / played : null,
        shotsOnTarget:
          played > 0 ? Number(row.shotsOnTarget ?? 0) / played : null,
        // A club that has not taken a shot cannot be "0% clinical".
        conversion: shots > 0 ? Number(row.goalsFor ?? 0) / shots : null,
        fouls: played > 0 ? Number(row.fouls ?? 0) / played : null,
        assists: Number(teamTotals?.assists ?? 0),
        tackles: Number(teamTotals?.tackles ?? 0),
        yellow: Number(row.yellow ?? 0),
        red: Number(row.red ?? 0),
      };
    });
  }

  /**
   * Season superlatives.
   *
   * Shootout goals are excluded from the goal-time records: a penalty in a
   * shootout is not "a goal in the 3rd minute", and including it would let a
   * shootout goal hold the fastest-goal record forever.
   */
  private async loadRecords(
    leagueId: number,
    season: number,
  ): Promise<LeagueStatsRecordsDto> {
    const matchFilter = `
      FROM match m
      JOIN team ht ON ht.id = m.home_team_id
      JOIN team at ON at.id = m.away_team_id
      WHERE m.league_id = $1 AND m.season = $2 AND m.status = 'completed'
    `;
    const matchSelect = `
      SELECT m.id::int AS "matchId",
             ht.name    AS "homeTeamName",
             at.name    AS "awayTeamName",
             m.home_score::int AS "homeScore",
             m.away_score::int AS "awayScore"
    `;

    const goalFilter = `
      FROM match_event e
      JOIN match m ON m.id = e.match_id
      LEFT JOIN player p ON p.id = e.player_id
      WHERE m.league_id = $1
        AND m.season = $2
        AND m.status = 'completed'
        AND e.type_name = 'goal'
        AND COALESCE((e.data->>'isPenalty')::boolean, false) = false
    `;

    const params = [leagueId, season];

    const [
      biggestWinRows,
      mostGoalsRows,
      attendanceRows,
      fastestRows,
      latestRows,
    ] = await Promise.all([
      this.dataSource.query<LeagueRecordMatchDto[]>(
        `${matchSelect} ${matchFilter}
         ORDER BY ABS(m.home_score - m.away_score) DESC,
                  (m.home_score + m.away_score) DESC,
                  m.completed_at ASC
         LIMIT 1`,
        params,
      ),
      this.dataSource.query<LeagueRecordMatchDto[]>(
        `${matchSelect} ${matchFilter}
         ORDER BY (m.home_score + m.away_score) DESC,
                  ABS(m.home_score - m.away_score) DESC,
                  m.completed_at ASC
         LIMIT 1`,
        params,
      ),
      this.dataSource.query<LeagueAttendanceRecordDto[]>(
        `${matchSelect}, m.attendance::int AS "attendance" ${matchFilter}
           AND m.attendance IS NOT NULL
         ORDER BY m.attendance DESC, m.completed_at ASC
         LIMIT 1`,
        params,
      ),
      this.dataSource.query<LeagueGoalRecordDto[]>(
        `SELECT m.id::int AS "matchId",
                COALESCE(p.name, '') AS "playerName",
                e.minute::int AS "minute",
                e.second::int AS "second"
         ${goalFilter}
         ORDER BY e.minute ASC, e.second ASC, e.id ASC
         LIMIT 1`,
        params,
      ),
      this.dataSource.query<LeagueGoalRecordDto[]>(
        `SELECT m.id::int AS "matchId",
                COALESCE(p.name, '') AS "playerName",
                e.minute::int AS "minute",
                e.second::int AS "second"
         ${goalFilter}
         ORDER BY e.minute DESC, e.second DESC, e.id DESC
         LIMIT 1`,
        params,
      ),
    ]);

    return {
      biggestWin: biggestWinRows[0] ?? null,
      mostGoals: mostGoalsRows[0] ?? null,
      topAttendance: attendanceRows[0] ?? null,
      fastestGoal: fastestRows[0] ?? null,
      latestGoal: latestRows[0] ?? null,
    };
  }

  /** Card totals plus how many players went off injured. */
  private async loadDiscipline(
    leagueId: number,
    season: number,
  ): Promise<LeagueDisciplineDto> {
    const params = [leagueId, season];

    const [cards] = await this.dataSource.query<
      { yellow: number | string; red: number | string }[]
    >(
      `
        SELECT COALESCE(SUM(st.yellow_cards), 0)::int AS "yellow",
               COALESCE(SUM(st.red_cards), 0)::int    AS "red"
        FROM match_team_stats st
        JOIN match m ON m.id = st.match_id
        WHERE m.league_id = $1 AND m.season = $2 AND m.status = 'completed'
      `,
      params,
    );

    const [injuries] = await this.dataSource.query<
      { count: number | string }[]
    >(
      `
        SELECT COUNT(*)::int AS "count"
        FROM match_event e
        JOIN match m ON m.id = e.match_id
        WHERE m.league_id = $1
          AND m.season = $2
          AND m.status = 'completed'
          AND e.type_name = 'injury'
      `,
      params,
    );

    return {
      yellow: Number(cards?.yellow ?? 0),
      red: Number(cards?.red ?? 0),
      injuries: Number(injuries?.count ?? 0),
    };
  }

  /**
   * List all seasons (past + current) for which a league has at
   * least one standing. Used by the league history page to
   * populate the season filter.
   *
   * Implementation: union distinct `season` values from
   * `season_result` (current season, populated while the season
   * is in progress) and `archived_season_result` (everything
   * past, written by the season-archive cron at season end).
   * Deduplicate via Set; sort descending so the most recent
   * season lands at index 0 — that's what the FE's
   * "select latest by default" UX expects.
   */
  async getPastSeasons(id: number | string): Promise<{ season: number }[]> {
    const leagueId = await this.resolveLeagueId(id);

    const loader = async (): Promise<{ season: number }[]> => {
      const [current, archived] = await Promise.all([
        SeasonResultEntity.find({
          where: { leagueId },
          select: ['season'],
        }),
        ArchivedSeasonResultEntity.find({
          where: { leagueId },
          select: ['season'],
        }),
      ]);

      const set = new Set<number>();
      for (const row of [...current, ...archived]) {
        set.add(row.season);
      }
      return Array.from(set)
        .sort((a, b) => b - a)
        .map((season) => ({ season }));
    };

    if (!this.leagueCache) {
      return loader();
    }

    return this.leagueCache.getOrSet(
      this.leagueCache.pastSeasonsKey(leagueId),
      LEAGUE_CACHE_TTL.PAST_SEASONS_MS,
      loader,
    );
  }

  /**
   * Resolve a league identifier that may be either a positive integer ID or a
   * slug-style name (e.g. `premier-league`). Returns the
   * canonical integer ID used by every other league query.
   */
  private async resolveLeagueId(id: number | string): Promise<number> {
    if (this.isNumericId(id)) {
      return Number(id);
    }
    if (this.leagueCache) {
      const pyramid = await this.loadPyramidLeagues();
      const found = this.findInPyramid(pyramid, id);
      if (!found) {
        throw new NotFoundException(`League "${id}" not found`);
      }
      return found.id;
    }
    const name = this.slugToName(String(id));
    const league = await LeagueEntity.findOne({ where: { name } });
    if (!league) {
      throw new NotFoundException(`League "${id}" not found`);
    }
    return league.id;
  }
}
