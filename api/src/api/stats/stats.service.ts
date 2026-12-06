import {
  LeagueEntity,
  MatchEntity,
  MatchEventEntity,
  MatchStatus,
  MatchTacticsEntity,
  MatchTeamStatsEntity,
  PlayerCompetitionStatsEntity,
  PlayerEntity,
  TeamEntity,
  type CompetitionType,
} from '@goalxi/database';
import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import {
  CompetitionStatsEntryDto,
  LeaderboardResDto,
} from './dto/leaderboard.res.dto';
import { ComputedTeamStats, MatchStatsResDto } from './dto/match-stats.res.dto';
import {
  PlayerCareerStatsDto,
  PlayerSeasonStatsEntryDto,
  PlayerSeasonStatsResDto,
} from './dto/player-season-stats.res.dto';
import {
  PlayerMatchLogEntryDto,
  PlayerMatchLogResDto,
} from './dto/player-match-log.res.dto';
import { TeamStatsResDto } from './dto/team-stats.res.dto';

@Injectable()
export class StatsService {
  constructor(
    @InjectRepository(MatchEntity)
    private readonly matchRepository: Repository<MatchEntity>,
    @InjectRepository(MatchEventEntity)
    private readonly eventRepository: Repository<MatchEventEntity>,
    @InjectRepository(MatchTeamStatsEntity)
    private readonly matchStatsRepository: Repository<MatchTeamStatsEntity>,
    @InjectRepository(TeamEntity)
    private readonly teamRepository: Repository<TeamEntity>,
    @InjectRepository(LeagueEntity)
    private readonly leagueRepository: Repository<LeagueEntity>,
    @InjectRepository(PlayerCompetitionStatsEntity)
    private readonly competitionStatsRepo: Repository<PlayerCompetitionStatsEntity>,
    @InjectRepository(PlayerEntity)
    private readonly playerRepo: Repository<PlayerEntity>,
    @InjectRepository(MatchTacticsEntity)
    private readonly tacticsRepo: Repository<MatchTacticsEntity>,
  ) {}

  async getMatchStats(matchId: number): Promise<MatchStatsResDto> {
    const match = await this.matchRepository.findOne({
      where: { id: matchId },
    });

    if (!match) {
      throw new NotFoundException(`Match with ID ${matchId} not found`);
    }

    // For matches that haven't started yet (SCHEDULED / PENDING / etc.) there
    // are no recorded events or per-team stats. Return a zeroed DTO so the
    // match page can still render basic info (teams, schedule, score) instead
    // of failing with a 404. We only treat "match not found" as a real error.
    if (
      match.status !== MatchStatus.COMPLETED &&
      match.status !== MatchStatus.IN_PROGRESS
    ) {
      return this.buildEmptyMatchStats(matchId);
    }

    const [stats, events] = await Promise.all([
      this.matchStatsRepository.find({ where: { matchId } }),
      this.eventRepository.find({ where: { matchId } }),
    ]);

    const homeStats = stats.find((s) => s.teamId === match.homeTeamId);
    const awayStats = stats.find((s) => s.teamId === match.awayTeamId);

    // If no stats records exist (old matches), create empty stats objects
    // Stats will still be computed from events
    const homeStatsData = homeStats || new MatchTeamStatsEntity();
    const awayStatsData = awayStats || new MatchTeamStatsEntity();

    const computeStats = (
      teamId: number,
      rawStats: MatchTeamStatsEntity,
    ): ComputedTeamStats => {
      const teamEvents = events.filter((e) => e.teamId === teamId);
      const typeNameUpper = (t: string) => t.toUpperCase();

      const goals = teamEvents.filter(
        (e) => typeNameUpper(e.typeName || '') === 'GOAL',
      ).length;

      const saves = teamEvents.filter(
        (e) => typeNameUpper(e.typeName || '') === 'SAVE',
      ).length;

      // Real columns on `match_team_stats`, written by the simulator from the
      // engine's per-side counters. (They used to be counted from event
      // typeNames TACKLE / INTERCEPTION, which the engine never emits, so both
      // were permanently 0.)
      const tackles = rawStats.tackles;

      const interceptions = rawStats.interceptions;

      const clearances = teamEvents.filter(
        (e) => typeNameUpper(e.typeName || '') === 'CLEARANCE',
      ).length;

      return {
        goals,
        saves,
        tackles,
        interceptions,
        clearances,
      };
    };

    return {
      matchId,
      homeTeamStats: homeStatsData,
      awayTeamStats: awayStatsData,
      homeComputed: computeStats(match.homeTeamId, homeStatsData),
      awayComputed: computeStats(match.awayTeamId, awayStatsData),
    };
  }

  /**
   * Builds a zeroed MatchStatsResDto for matches that haven't started yet.
   * Lets the match page render basic info (teams, score 0–0) without a 404.
   */
  private buildEmptyMatchStats(matchId: number): MatchStatsResDto {
    return {
      matchId,
      homeTeamStats: new MatchTeamStatsEntity(),
      awayTeamStats: new MatchTeamStatsEntity(),
      homeComputed: new ComputedTeamStats(),
      awayComputed: new ComputedTeamStats(),
    };
  }

  async getTeamSeasonStats(
    teamId: number,
    season: number,
  ): Promise<TeamStatsResDto> {
    const team = await this.teamRepository.findOne({
      where: { id: teamId },
    });
    if (!team) {
      throw new NotFoundException(`Team with ID ${teamId} not found`);
    }

    // Get all completed matches for this team in the specified season
    const matches = await this.matchRepository.find({
      where: [
        {
          isYouth: false,
          homeTeamId: teamId,
          season,
          status: MatchStatus.COMPLETED,
        },
        {
          isYouth: false,
          awayTeamId: teamId,
          season,
          status: MatchStatus.COMPLETED,
        },
      ],
    });

    const stats: TeamStatsResDto = {
      teamId,
      matchesPlayed: 0,
      wins: 0,
      draws: 0,
      losses: 0,
      goalsFor: 0,
      goalsAgainst: 0,
      goalDifference: 0,
      points: 0,
      cleanSheets: 0,
    };

    for (const match of matches) {
      stats.matchesPlayed++;

      const isHome = match.homeTeamId === teamId;
      const goalsFor = isHome ? match.homeScore : match.awayScore;
      const goalsAgainst = isHome ? match.awayScore : match.homeScore;

      stats.goalsFor += goalsFor;
      stats.goalsAgainst += goalsAgainst;

      if (goalsFor > goalsAgainst) {
        stats.wins++;
        stats.points += 3;
      } else if (goalsFor === goalsAgainst) {
        stats.draws++;
        stats.points += 1;
      } else {
        stats.losses++;
      }

      if (goalsAgainst === 0) {
        stats.cleanSheets++;
      }
    }

    stats.goalDifference = stats.goalsFor - stats.goalsAgainst;

    return stats;
  }

  async getLeaderboard(
    leagueId: number,
    season: number,
    type: 'goals' | 'assists' | 'tackles',
    limit: number = 10,
    offset: number = 0,
  ): Promise<LeaderboardResDto> {
    const orderColumn =
      type === 'goals' ? 'goals' : type === 'assists' ? 'assists' : 'tackles';

    const stats = await this.competitionStatsRepo.find({
      where: { leagueId, season },
      order: { [orderColumn]: 'DESC', playerId: 'ASC' },
      take: limit,
      skip: offset,
    });

    if (stats.length === 0) {
      return { leagueId, season, type, entries: [] };
    }

    // Get player and team info
    const playerIds = stats.map((s) => s.playerId);
    const players = await this.playerRepo.find({
      where: { id: In(playerIds) },
      withDeleted: true,
    });
    const playerMap = new Map(players.map((p) => [p.id, p]));

    const teamIds = [
      ...new Set(
        players
          .map((p) => p.teamId)
          .filter((id): id is number => id != null),
      ),
    ];
    const teams = teamIds.length
      ? await this.teamRepository.find({
          where: { id: In(teamIds) },
        })
      : [];
    const teamMap = new Map(teams.map((t) => [t.id, t]));

    const entries: CompetitionStatsEntryDto[] = stats.map((s) => {
      const player = playerMap.get(s.playerId);
      const team = player?.teamId ? teamMap.get(player.teamId) : undefined;

      return {
        playerId: s.playerId,
        playerName: player?.name || 'Unknown',
        teamId: player?.teamId ?? 0,
        teamName: team?.name || 'Unknown',
        goals: s.goals,
        assists: s.assists,
        tackles: s.tackles,
        yellowCards: s.yellowCards,
        redCards: s.redCards,
        appearances: s.appearances,
        starts: s.starts,
        isReleased: Boolean(player?.deletedAt),
      };
    });

    return { leagueId, season, type, entries };
  }

  async getPlayerCompetitionStats(
    playerId: number,
    leagueId: number,
    season: number,
  ): Promise<CompetitionStatsEntryDto | null> {
    const stats = await this.competitionStatsRepo.findOne({
      where: { playerId, leagueId, season },
    });

    if (!stats) {
      return null;
    }

    const player = await this.playerRepo.findOne({
      where: { id: playerId },
      withDeleted: true,
    });
    const team = player?.teamId
      ? await this.teamRepository.findOne({
          where: { id: player.teamId },
        })
      : undefined;

    return {
      playerId: stats.playerId,
      playerName: player?.name || 'Unknown',
      teamId: player?.teamId ?? 0,
      teamName: team?.name || 'Unknown',
      goals: stats.goals,
      assists: stats.assists,
      tackles: stats.tackles,
      yellowCards: stats.yellowCards,
      redCards: stats.redCards,
      appearances: stats.appearances,
      starts: stats.starts,
      isReleased: Boolean(player?.deletedAt),
    };
  }

  /**
   * Career + per-season competition stats for a single player.
   *
   * The data source is `PlayerCompetitionStatsEntity`, which the
   * simulator writes inside its atomic transaction and the
   * match-completion service never touches (the per-season, per-
   * competition split is the single source of truth for these
   * numbers). The DTO intentionally surfaces `leagueId = null` rows
   * (cup / youth) so the FE can label them rather than drop them.
   *
   * Returned `seasons` is sorted by season DESC, then by league id
   * ASC for stability within a season. The FE renders this in a
   * table; ordering at the API level keeps the table deterministic
   * across page reloads without the FE having to re-sort.
   */
  async getPlayerSeasonStats(
    playerId: number,
  ): Promise<PlayerSeasonStatsResDto> {
    if (!Number.isFinite(playerId)) {
      throw new NotFoundException(`Invalid player id: ${playerId}`);
    }

    const player = await this.playerRepo.findOne({
      where: { id: playerId },
      withDeleted: true,
    });
    if (!player) {
      throw new NotFoundException(`Player ${playerId} not found`);
    }

    // 1. Pull every (league, season) row for this player.
    const rows = await this.competitionStatsRepo.find({
      where: { playerId },
      order: { season: 'DESC', leagueId: 'ASC' },
    });

    // 2. Resolve league names in one shot (avoid N+1 fanout).
    //
    // The competition-stats table doesn't carry a `team_id`
    // column (each row is keyed by player + (league, season) and
    // a player can change teams mid-career). The FE labels every
    // row with the player's CURRENT team — good enough for the
    // MVP stats card. Adding a per-row `team_id` would require a
    // migration + simulator change; deferred until the per-season
    // team-tracking is productised (likely tied to the transfer
    // history feature, not the stats card).
    const leagueIds = Array.from(
      new Set(rows.map((r) => r.leagueId).filter((id): id is number => id != null)),
    );
    const [leagues, currentTeam] = await Promise.all([
      leagueIds.length
        ? this.leagueRepository.find({
            where: { id: In(leagueIds) },
            select: ['id', 'name'],
          })
        : Promise.resolve([] as LeagueEntity[]),
      player.teamId
        ? this.teamRepository.findOne({
            where: { id: player.teamId },
            select: ['id', 'name'],
          })
        : Promise.resolve(null),
    ]);
    const leagueById = new Map(leagues.map((l) => [l.id, l.name]));
    const teamId = player.teamId ?? 0;
    const teamName = currentTeam?.name ?? 'Unknown';

    // 3. Project rows to DTO entries.
    const seasons: PlayerSeasonStatsEntryDto[] = rows.map((r) => ({
      leagueId: r.leagueId ?? null,
      leagueName: r.leagueId ? (leagueById.get(r.leagueId) ?? null) : null,
      // Forward the competitionType the simulator wrote on
      // insert. Defaults to 'LEAGUE' for rows that pre-date
      // the migration; the migration backfilled 'CUP' for
      // any null-leagueId rows that existed at apply time.
      competitionType: (r.competitionType ?? 'LEAGUE') as CompetitionType,
      season: r.season,
      teamId,
      teamName,
      goals: r.goals,
      assists: r.assists,
      tackles: r.tackles,
      yellowCards: r.yellowCards,
      redCards: r.redCards,
      appearances: r.appearances,
      starts: r.starts,
      substituteAppearances: r.substituteAppearances,
    }));

    // 4. Aggregate career totals across every row. Sums are safe to
    //    compute by `reduce` — PlayerCompetitionStatsEntity is the
    //    single write-side (simulator), and each row corresponds to a
    //    distinct (league, season) so there's no double-count.
    const career: PlayerCareerStatsDto = rows.reduce(
      (acc, r) => ({
        goals: acc.goals + r.goals,
        assists: acc.assists + r.assists,
        tackles: acc.tackles + r.tackles,
        yellowCards: acc.yellowCards + r.yellowCards,
        redCards: acc.redCards + r.redCards,
        appearances: acc.appearances + r.appearances,
        starts: acc.starts + r.starts,
        substituteAppearances:
          acc.substituteAppearances + r.substituteAppearances,
        seasonsPlayed: acc.seasonsPlayed,
      }),
      {
        goals: 0,
        assists: 0,
        tackles: 0,
        yellowCards: 0,
        redCards: 0,
        appearances: 0,
        starts: 0,
        substituteAppearances: 0,
        seasonsPlayed: 0,
      },
    );
    // `seasonsPlayed` is the count of distinct (league, season) rows,
    // not the number of seasons — a player who played in two leagues
    // in the same season counts as 2. That matches the granularity
    // of the data on the table.
    career.seasonsPlayed = rows.length;

    return {
      playerId,
      playerName: player.name,
      seasons,
      career,
    };
  }

  /**
   * A player's match log, newest first.
   *
   * `match_event` is the only per-match, per-player row the simulation writes,
   * so the log is built from the matches in which the player has a recorded
   * event. A quiet 90 minutes leaves no trace here; projecting the persisted
   * lineups would be the way to a true appearance list, and that is a larger
   * change than this endpoint.
   */
  async getPlayerMatches(
    playerId: number,
    options: { limit: number; season?: number },
  ): Promise<PlayerMatchLogResDto> {
    const player = await this.playerRepo.findOne({
      where: { id: playerId },
      withDeleted: true,
    });
    if (!player) {
      throw new NotFoundException(`Player ${playerId} not found`);
    }

    // Appearances come from the persisted lineups, not from `match_event`:
    // a quiet 90 minutes leaves no event row, so the old event-only source
    // dropped most of a defender's matches. A player appeared when he is on
    // the pitch in `lineup_v2` (BENCH_* slots excluded) or came on via a
    // substitution event. Only COMPLETED senior matches are listed.
    const playerIdStr = String(playerId);
    const starterRows = await this.tacticsRepo
      .createQueryBuilder('t')
      .select('t.match_id', 'matchId')
      .innerJoin(MatchEntity, 'm', 'm.id = t.match_id')
      .where('m.status = :status', { status: MatchStatus.COMPLETED })
      .andWhere(
        `EXISTS (SELECT 1 FROM jsonb_each_text(t.lineup_v2) kv
                 WHERE kv.key NOT LIKE 'BENCH_%' AND kv.value = :pid)`,
        { pid: playerIdStr },
      )
      .getRawMany<{ matchId: number }>();

    const subRows = await this.eventRepository
      .createQueryBuilder('e')
      .select('DISTINCT e.match_id', 'matchId')
      .innerJoin(MatchEntity, 'm', 'm.id = e.match_id')
      .where('m.status = :status', { status: MatchStatus.COMPLETED })
      .andWhere('e.player_id = :playerId', { playerId })
      .andWhere("LOWER(e.type_name) = 'substitution'")
      .getRawMany<{ matchId: number }>();

    const touched = await this.eventRepository
      .createQueryBuilder('e')
      .select('e.match_id', 'matchId')
      .addSelect('COUNT(*)', 'eventCount')
      .where('e.player_id = :playerId', { playerId })
      .groupBy('e.match_id')
      .getRawMany<{ matchId: number; eventCount: string }>();

    const countByMatch = new Map(
      touched.map((row) => [Number(row.matchId), Number(row.eventCount)]),
    );
    const appearedIds = new Set<number>([
      ...starterRows.map((r) => Number(r.matchId)),
      ...subRows.map((r) => Number(r.matchId)),
    ]);

    if (appearedIds.size === 0) {
      return { items: [], seasons: [] };
    }

    const matches = await this.matchRepository.find({
      where: { id: In([...appearedIds]), status: MatchStatus.COMPLETED },
      order: { scheduledAt: 'DESC' },
    });

    const seasons = [...new Set(matches.map((match) => match.season))].sort(
      (a, b) => b - a,
    );

    const visible =
      options.season === undefined
        ? matches
        : matches.filter((match) => match.season === options.season);

    const page = visible.slice(0, options.limit);

    // Match rating (2026-11-24): written once by the simulator at settlement
    // into `player_match_rating` (engine avgStars, 0-20+). Read only.
    const ratingByMatch = new Map<number, number>();
    if (page.length > 0) {
      const rows: { matchId: number; rating: number | string }[] =
        await this.eventRepository.query(
          `SELECT match_id AS "matchId", rating
             FROM player_match_rating
            WHERE player_id = $1 AND match_id = ANY($2::int[])`,
          [playerId, page.map((m) => m.id)],
        );
      for (const row of rows) {
        const value = Number(row.rating);
        if (Number.isFinite(value)) ratingByMatch.set(Number(row.matchId), value);
      }
    }

    const items = page.map((match) => {
      const isHome = match.homeTeamId === player.teamId;
      const opponent = isHome ? match.awayTeam : match.homeTeam;
      const teamScore = isHome ? match.homeScore : match.awayScore;
      const opponentScore = isHome ? match.awayScore : match.homeScore;

      let result: PlayerMatchLogEntryDto['result'] = 'pending';
      if (typeof teamScore === 'number' && typeof opponentScore === 'number') {
        result =
          teamScore > opponentScore
            ? 'win'
            : teamScore < opponentScore
              ? 'loss'
              : 'draw';
      }

      return {
        matchId: match.id,
        season: match.season,
        round: match.round ?? null,
        scheduledAt: match.scheduledAt.toISOString(),
        matchType: match.type,
        isHome,
        homeTeamName: match.homeTeam?.name ?? '',
        awayTeamName: match.awayTeam?.name ?? '',
        homeScore: match.homeScore ?? null,
        awayScore: match.awayScore ?? null,
        opponentName: opponent?.name ?? '',
        opponentShortCode: opponent?.shortCode ?? null,
        teamScore: teamScore ?? null,
        opponentScore: opponentScore ?? null,
        result,
        eventCount: countByMatch.get(match.id) ?? 0,
        rating: ratingByMatch.get(match.id) ?? null,
      };
    });

    return { items, seasons };
  }
}
