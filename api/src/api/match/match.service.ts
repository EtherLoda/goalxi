import {
  buildYouthSparringSquad,
  calculateExpectedMatchScore,
  calculateTeamPowerRating,
  CupBracketSlotEntity,
  DEFAULT_ROSTER_POWER,
  FanExpectation,
  GAME_SETTINGS,
  getFanExpectation,
  getMoraleDisplayLevel,
  HOME_EXPECTED_SHIFT,
  isMatchAttitude,
  isTeamTacticCode,
  LeagueEntity,
  MatchAttitude,
  MatchEntity,
  MatchEventEntity,
  MatchStatus,
  MatchTacticsEntity,
  MatchTeamStatsEntity,
  MatchType,
  PlayerEntity,
  TacticsPresetEntity,
  TeamAcademyEntity,
  TeamEntity,
  TeamTacticCode,
  UserRole,
  YouthMatchKind,
  YouthPlayerEntity,
} from '@goalxi/database';
import { InjectQueue } from '@nestjs/bullmq';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Queue } from 'bullmq';
import { Cache } from 'cache-manager';
import { ClsService } from 'nestjs-cls';
import { DataSource, In, Repository } from 'typeorm';
import { JwtPayloadType } from '../auth/types/jwt-payload.type';
import { CreateMatchReqDto } from './dto/create-match.req.dto';
import { ListMatchesReqDto } from './dto/list-matches.req.dto';
import { MatchListResDto } from './dto/match-list.res.dto';
import { MatchResDto } from './dto/match.res.dto';
import { SubmitTacticsReqDto } from './dto/submit-tactics.req.dto';
import { TacticsResDto } from './dto/tactics.res.dto';
import { UpdateMatchReqDto } from './dto/update-match.req.dto';
import { computeCurrentInGameMinute } from './match-current-minute';
import { LineupValidator } from './validators/lineup.validator';

@Injectable()
export class MatchService {
  constructor(
    @InjectRepository(MatchEntity)
    private readonly matchRepository: Repository<MatchEntity>,
    @InjectRepository(MatchTacticsEntity)
    private readonly tacticsRepository: Repository<MatchTacticsEntity>,
    @InjectRepository(TacticsPresetEntity)
    private readonly presetRepository: Repository<TacticsPresetEntity>,
    @InjectRepository(TeamEntity)
    private readonly teamRepository: Repository<TeamEntity>,
    @InjectRepository(PlayerEntity)
    private readonly playerRepository: Repository<PlayerEntity>,
    @InjectRepository(MatchEventEntity)
    private readonly eventRepository: Repository<MatchEventEntity>,
    @InjectRepository(MatchTeamStatsEntity)
    private readonly statsRepository: Repository<MatchTeamStatsEntity>,
    @InjectRepository(CupBracketSlotEntity)
    private readonly cupSlotRepository: Repository<CupBracketSlotEntity>,
    @Inject(CACHE_MANAGER) private cacheManager: Cache,
    private readonly dataSource: DataSource,
    private readonly cls: ClsService,
    @InjectQueue('match-simulation')
    private readonly simulationQueue: Queue,
    @Optional()
    @InjectRepository(TeamAcademyEntity)
    private readonly academyRepository?: Repository<TeamAcademyEntity>,
    @Optional()
    @InjectRepository(YouthPlayerEntity)
    private readonly youthPlayerRepository?: Repository<YouthPlayerEntity>,
  ) {}

  async findAll(filters: ListMatchesReqDto): Promise<MatchListResDto> {
    const {
      leagueId,
      teamId,
      season,
      week,
      round,
      status,
      type,
      page = 1,
      limit = 20,
    } = filters;

    const query = this.matchRepository
      .createQueryBuilder('match')
      .leftJoinAndSelect('match.homeTeam', 'homeTeam')
      .leftJoinAndSelect('match.awayTeam', 'awayTeam')
      .leftJoinAndSelect('match.league', 'league')
      // `match.stadium` is needed for the FE's `venue` field
      // (`mapToResDto` returns `match.stadium?.name ?? null`).
      // `findOne` already had `stadium` in its `relations`
      // array; the list path missed it, so the dashboard's
      // "next match" card and the matches list always showed
      // "TBD" even when `match.stadiumId` was populated by the
      // schedule generator (commit `79ee912`). Pin the join
      // here so the list endpoint behaves the same as the
      // single-match fetch.
      .leftJoinAndSelect('match.stadium', 'stadium')
      // RFC 0002: youth academy fixtures share this table and reuse
      // `type = 'friendly'`. Default to senior matches (`isYouth = false`)
      // unless the caller explicitly requests `isYouth = true` (e.g. youth
      // recent lineups loader).
      .where('match.isYouth = :isYouth', { isYouth: filters.isYouth === true });

    if (leagueId) {
      let actualLeagueId: number;
      if (/^\d+$/.test(leagueId)) {
        actualLeagueId = Number(leagueId);
      } else {
        const name = leagueId
          .split('-')
          .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
          .join(' ');
        const league = await LeagueEntity.findOne({ where: { name } });
        actualLeagueId = league ? league.id : -1;
      }
      query.andWhere('match.leagueId = :leagueId', {
        leagueId: actualLeagueId,
      });
    }

    if (teamId) {
      query.andWhere(
        '(match.homeTeamId = :teamId OR match.awayTeamId = :teamId)',
        {
          teamId,
        },
      );
    }

    if (season) {
      query.andWhere('match.season = :season', { season });
    }

    if (week) {
      query.andWhere('match.week = :week', { week });
    }

    if (round !== undefined) {
      query.andWhere('match.round = :round', { round });
    }

    if (status) {
      query.andWhere('match.status = :status', { status });
    }

    if (type) {
      query.andWhere('match.type = :type', { type });
    }

    query.orderBy('match.scheduledAt', 'DESC');

    const [matches, total] = await query
      .skip((page - 1) * limit)
      .take(limit)
      .getManyAndCount();

    const dtos = matches.map((match) =>
      this.mapToResDto(match, { cupId: null, cupRound: null }),
    );

    // A running match's row already holds the final score — the sim writes
    // `home_score` when it finishes, hours before the reveal timeline ends.
    // Serving that verbatim leaked the result onto the dashboard card, so
    // live rows get the score of the goals revealed so far plus the clock.
    await this.attachLiveScores(matches, dtos);

    const matchIds = matches.map((m) => m.id);
    if (matchIds.length > 0) {
      let tactics;

      // Optimize: If season is provided, query all tactics for that season at once
      // instead of just the current page's matchIds
      if (season) {
        const tacticsQuery = this.tacticsRepository
          .createQueryBuilder('tactics')
          .innerJoin('tactics.match', 'match')
          .where('match.season = :season', { season })
          .select(['tactics.matchId', 'tactics.teamId']);

        // Apply additional filters if they exist
        if (leagueId) {
          let actualLeagueId: number;
          if (/^\d+$/.test(leagueId)) {
            actualLeagueId = Number(leagueId);
          } else {
            const name = leagueId
              .split('-')
              .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
              .join(' ');
            const league = await LeagueEntity.findOne({ where: { name } });
            actualLeagueId = league ? league.id : -1;
          }
          tacticsQuery.andWhere('match.leagueId = :leagueId', {
            leagueId: actualLeagueId,
          });
        }

        if (teamId) {
          tacticsQuery.andWhere(
            '(match.homeTeamId = :teamId OR match.awayTeamId = :teamId)',
            { teamId },
          );
        }

        tactics = await tacticsQuery.getMany();
      } else {
        // Fallback to original query if no season filter
        tactics = await this.tacticsRepository.find({
          where: { matchId: In(matchIds) },
          select: ['matchId', 'teamId'],
        });
      }

      const tacticsSet = new Set(
        tactics.map((t) => `${t.matchId}:${t.teamId}`),
      );
      dtos.forEach((dto) => {
        dto.homeTacticsSet = tacticsSet.has(`${dto.id}:${dto.homeTeamId}`);
        dto.awayTacticsSet = tacticsSet.has(`${dto.id}:${dto.awayTeamId}`);
      });
    }

    return {
      data: dtos,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async findOne(id: number): Promise<MatchResDto> {
    // `v6`: exposes `isYouth` and `youthKind` for youth academy live/tactics UI.
    const cacheKey = `match:v6:${id}`;
    const cachedMatch = await this.cacheManager.get<MatchResDto>(cacheKey);

    if (cachedMatch) {
      return cachedMatch;
    }

    const match = await this.matchRepository.findOne({
      where: { id },
      relations: ['homeTeam', 'awayTeam', 'league', 'stadium'],
    });

    if (!match) {
      throw new NotFoundException(`Match with ID ${id} not found`);
    }

    // For cup matches, resolve the bracket context (cupId + round)
    // via a single slot lookup. The two perspectives of a match
    // share the same `matchId`, so one row is enough. We only do
    // this on the single-match fetch (findOne) — list responses
    // don't need it because the FE filter just keys off `type`.
    let cupId: number | null = null;
    let cupRound: number | null = null;
    if (match.type === MatchType.CUP) {
      const slot = await this.cupSlotRepository.findOne({
        where: { matchId: id },
        select: ['cupId', 'roundNumber'],
      });
      cupId = slot?.cupId ?? null;
      cupRound = slot?.roundNumber ?? null;
    }

    const result = this.mapToResDto(match, {
      cupId,
      cupRound,
    });

    // Cache completed matches for 1 hour, others for 1 minute
    const ttl = match.status === MatchStatus.COMPLETED ? 3600000 : 60000;
    await this.cacheManager.set(cacheKey, result, ttl);

    return result;
  }

  async create(dto: CreateMatchReqDto): Promise<MatchResDto> {
    // Validate teams exist and are different
    if (dto.homeTeamId === dto.awayTeamId) {
      throw new BadRequestException('Home and away teams must be different');
    }

    const [homeTeam, awayTeam] = await Promise.all([
      this.teamRepository.findOne({ where: { id: dto.homeTeamId } }),
      this.teamRepository.findOne({ where: { id: dto.awayTeamId } }),
    ]);

    if (!homeTeam) {
      throw new NotFoundException(
        `Home team with ID ${dto.homeTeamId} not found`,
      );
    }

    if (!awayTeam) {
      throw new NotFoundException(
        `Away team with ID ${dto.awayTeamId} not found`,
      );
    }

    // Validate scheduled time is in the future
    const scheduledAt = new Date(dto.scheduledAt);
    if (scheduledAt <= new Date()) {
      throw new BadRequestException('Scheduled time must be in the future');
    }

    const match = this.matchRepository.create({
      ...dto,
      scheduledAt,
      status: MatchStatus.SCHEDULED,
    });

    const savedMatch = await this.matchRepository.save(match);

    return this.findOne(savedMatch.id);
  }

  async update(id: number, dto: UpdateMatchReqDto): Promise<MatchResDto> {
    const match = await this.matchRepository.findOne({ where: { id } });

    if (!match) {
      throw new NotFoundException(`Match with ID ${id} not found`);
    }

    Object.assign(match, dto);

    if (dto.scheduledAt) {
      match.scheduledAt = new Date(dto.scheduledAt);
    }

    await this.matchRepository.save(match);

    return this.findOne(id);
  }

  async delete(id: number): Promise<void> {
    const match = await this.matchRepository.findOne({ where: { id } });

    if (!match) {
      throw new NotFoundException(`Match with ID ${id} not found`);
    }

    if (match.status !== MatchStatus.SCHEDULED) {
      throw new BadRequestException('Can only delete scheduled matches');
    }

    await this.matchRepository.remove(match);
  }

  /**
   * Queue a match for simulation
   * @param matchId - The ID of the match to simulate
   * @returns Status of the queued job
   */
  async queueSimulation(
    matchId: number,
  ): Promise<{ status: string; matchId: number }> {
    const match = await this.matchRepository.findOne({
      where: { id: matchId },
      relations: ['homeTeam', 'awayTeam'],
    });

    if (!match) {
      throw new NotFoundException(`Match with ID ${matchId} not found`);
    }

    if (match.status === MatchStatus.COMPLETED) {
      throw new BadRequestException('Match is already completed');
    }

    if (match.status === MatchStatus.IN_PROGRESS) {
      throw new BadRequestException('Match simulation is already in progress');
    }

    // Check if both teams have submitted tactics
    const [homeTactics, awayTactics] = await Promise.all([
      this.tacticsRepository.findOne({
        where: { matchId, teamId: match.homeTeamId },
      }),
      this.tacticsRepository.findOne({
        where: { matchId, teamId: match.awayTeamId },
      }),
    ]);

    if (!homeTactics && !awayTactics) {
      throw new BadRequestException(
        `Both teams (${match.homeTeam?.name || 'Home'} and ${match.awayTeam?.name || 'Away'}) need to submit tactics before simulation can start`,
      );
    }

    if (!homeTactics) {
      throw new BadRequestException(
        `${match.homeTeam?.name || 'Home team'} needs to submit tactics before simulation can start`,
      );
    }

    if (!awayTactics) {
      throw new BadRequestException(
        `${match.awayTeam?.name || 'Away team'} needs to submit tactics before simulation can start`,
      );
    }

    // Add job to simulation queue
    await this.simulationQueue.add('simulate', {
      matchId,
      traceId: this.cls.get<string>('traceId'),
    });

    return { status: 'queued', matchId };
  }

  async getTactics(
    matchId: number,
    user: JwtPayloadType,
  ): Promise<{
    homeTactics: TacticsResDto | null;
    awayTactics: TacticsResDto | null;
  }> {
    const match = await this.matchRepository.findOne({
      where: { id: matchId },
      relations: ['homeTeam', 'awayTeam'],
    });

    if (!match) {
      throw new NotFoundException(`Match with ID ${matchId} not found`);
    }

    // RBAC visibility:
    //   - admins see both sides regardless of match state
    //   - everyone else only sees the side they own (or nothing if they
    //     own neither)
    //   - completed matches are public for non-admins too — once the
    //     whistle blows, there's no tactical secrecy left
    const isAdmin = user.role === UserRole.ADMIN;
    const userId = user.id;

    if (isAdmin || match.status === MatchStatus.COMPLETED) {
      const [homeTactics, awayTactics, ownedTeams] = await Promise.all([
        this.tacticsRepository.findOne({
          where: { matchId, teamId: match.homeTeamId },
        }),
        this.tacticsRepository.findOne({
          where: { matchId, teamId: match.awayTeamId },
        }),
        isAdmin
          ? Promise.resolve([])
          : this.teamRepository.find({
              where: { userId, id: In([match.homeTeamId, match.awayTeamId]) },
              select: ['id'],
            }),
      ]);
      const ownedSet = new Set(ownedTeams.map((t) => t.id));
      return {
        homeTactics: homeTactics
          ? this.mapTacticsToResDto(
              homeTactics,
              isAdmin || ownedSet.has(match.homeTeamId),
            )
          : null,
        awayTactics: awayTactics
          ? this.mapTacticsToResDto(
              awayTactics,
              isAdmin || ownedSet.has(match.awayTeamId),
            )
          : null,
      };
    }

    // Non-admin, non-completed: load the user's owned team ids to
    // figure out which side (if any) they can see. We do a single
    // query for both candidate teams rather than two separate lookups.
    const ownedTeams = await this.teamRepository.find({
      where: { userId, id: In([match.homeTeamId, match.awayTeamId]) },
      select: ['id'],
    });
    const ownedTeamIds = new Set(ownedTeams.map((t) => t.id));

    const canSeeHome = ownedTeamIds.has(match.homeTeamId);
    const canSeeAway = ownedTeamIds.has(match.awayTeamId);

    const [homeTactics, awayTactics] = await Promise.all([
      canSeeHome
        ? this.tacticsRepository.findOne({
            where: { matchId, teamId: match.homeTeamId },
          })
        : Promise.resolve(null),
      canSeeAway
        ? this.tacticsRepository.findOne({
            where: { matchId, teamId: match.awayTeamId },
          })
        : Promise.resolve(null),
    ]);

    return {
      homeTactics: homeTactics ? this.mapTacticsToResDto(homeTactics) : null,
      awayTactics: awayTactics ? this.mapTacticsToResDto(awayTactics) : null,
    };
  }

  async submitTactics(
    matchId: number,
    teamId: number,
    dto: SubmitTacticsReqDto,
  ): Promise<TacticsResDto> {
    const match = await this.matchRepository.findOne({
      where: { id: matchId },
    });

    if (!match) {
      throw new NotFoundException(`Match with ID ${matchId} not found`);
    }

    // Verify team is participating
    if (match.homeTeamId !== teamId && match.awayTeamId !== teamId) {
      throw new ForbiddenException('Team is not participating in this match');
    }

    // Check if tactics are already locked
    if (match.tacticsLocked) {
      throw new BadRequestException(
        'Tactics are already locked for this match. The deadline has passed.',
      );
    }

    // Check deadline (30 minutes before kickoff)
    const deadlineMinutes = GAME_SETTINGS.MATCH_TACTICS_DEADLINE_MINUTES;
    const deadline = new Date(
      match.scheduledAt.getTime() - deadlineMinutes * 60 * 1000,
    );
    const now = new Date();

    if (now >= deadline) {
      throw new BadRequestException(
        `Tactics submission deadline has passed. Tactics must be submitted at least ${deadlineMinutes} minutes before match start.`,
      );
    }

    // Match attitude gate: only competitive senior matches may choose
    // RELAXED / ALL_OUT (friendlies and youth fixtures are locked to NORMAL).
    const isCompetitiveSenior =
      !match.isYouth && match.type !== MatchType.FRIENDLY;
    if (
      !isCompetitiveSenior &&
      dto.matchAttitude !== undefined &&
      dto.matchAttitude !== MatchAttitude.NORMAL
    ) {
      throw new BadRequestException(
        'Match attitude can only be set for competitive senior matches',
      );
    }
    const requestedAttitude = isCompetitiveSenior
      ? dto.matchAttitude
      : MatchAttitude.NORMAL;

    // If presetId provided, load preset
    let lineup = dto.lineup;
    let formation = dto.formation;
    let instructions = dto.instructions;
    let substitutions = dto.substitutions;

    // The three tactical parameters, resolved the same way as the lineup: an
    // explicit field in the request wins, otherwise the preset supplies it.
    // Kept as `undefined` when neither does, which means "leave the stored
    // value alone" on an update and "use the column default" on an insert.
    let pitchWidth = dto.pitchWidth;
    let defensiveLine = dto.defensiveLine;
    let teamTactic: TeamTacticCode | null | undefined = dto.teamTactic;
    let freeKickTakerId: number | null | undefined = dto.freeKickTakerId;
    let penaltyTakerId: number | null | undefined = dto.penaltyTakerId;

    if (dto.presetId) {
      const preset = await this.presetRepository.findOne({
        where: { id: dto.presetId, teamId, isYouth: Boolean(match.isYouth) },
      });

      if (!preset) {
        throw new NotFoundException(`Preset with ID ${dto.presetId} not found`);
      }

      // Merge preset with provided data (provided data takes precedence)
      const presetLineup =
        preset.lineupV2 && Object.keys(preset.lineupV2).length > 0
          ? preset.lineupV2
          : preset.lineup;
      lineup = dto.lineup || presetLineup;
      formation = dto.formation || preset.formation;
      instructions = dto.instructions || preset.instructions;
      substitutions =
        dto.substitutions ||
        (preset.substitutionsV2 as typeof dto.substitutions) ||
        preset.substitutions;

      // A preset is a complete tactical snapshot: applying it restores all
      // three parameters, including clearing the team tactic when the preset
      // carries none (`null`, not "unspecified"). Without this, picking a
      // preset would restore eleven players but leave whatever tactic was
      // already on the match row.
      pitchWidth = dto.pitchWidth ?? (preset.pitchWidth as typeof pitchWidth);
      defensiveLine =
        dto.defensiveLine ?? (preset.defensiveLine as typeof defensiveLine);
      teamTactic =
        dto.teamTactic !== undefined
          ? dto.teamTactic
          : isTeamTacticCode(preset.teamTactic)
            ? preset.teamTactic
            : null;
      freeKickTakerId =
        dto.freeKickTakerId !== undefined
          ? dto.freeKickTakerId
          : (preset.freeKickTakerId ?? null);
      penaltyTakerId =
        dto.penaltyTakerId !== undefined
          ? dto.penaltyTakerId
          : (preset.penaltyTakerId ?? null);
    }

    // Validate lineup — youth matches validate against `youth_player` of the
    // club's academy; senior matches validate against `player`.
    let teamPlayers: Array<{ id: number; isGoalkeeper: boolean }>;
    if (match.isYouth) {
      const academy = this.academyRepository
        ? await this.academyRepository.findOne({ where: { teamId } })
        : null;
      if (!academy) {
        throw new BadRequestException('Academy has not been founded yet');
      }
      const youthRows = this.youthPlayerRepository
        ? await this.youthPlayerRepository.find({
            where: { academyId: academy.id },
            select: ['id', 'isGoalkeeper'],
          })
        : [];
      teamPlayers = youthRows.map((p) => ({
        id: p.id,
        isGoalkeeper: p.isGoalkeeper,
      }));
    } else {
      teamPlayers = await this.playerRepository.find({
        where: { teamId },
        select: ['id', 'isGoalkeeper'],
      });
    }
    const teamPlayerIds = teamPlayers.map((p) => p.id);

    // Map of playerId -> isGoalkeeper for validation. The validator now
    // normalises ids to strings internally, so we can hand it the raw int
    // ids here without the previous `String(p.id)` wrapping.
    const playerRoles = new Map<string, boolean>();
    teamPlayers.forEach((p) => {
      playerRoles.set(String(p.id), p.isGoalkeeper);
    });

    const validation = LineupValidator.validate(
      lineup,
      teamPlayerIds,
      playerRoles,
    );
    if (!validation.valid) {
      throw new BadRequestException(validation.errors.join(', '));
    }

    // Normalise the wire payload into the v2 (int-keyed) shape that
    // `match_tactics.lineupV2` / `substitutionsV2` expect. The legacy jsonb
    // columns were wiped by the `MatchTacticsLineupToInt` migration and
    // remain placeholder `{}` / NULL — anything we wrote there would not
    // round-trip with the current `Player.id` being an int.
    const lineupV2 = this.normaliseLineup(lineup);
    const substitutionsV2 = this.normaliseSubstitutions(substitutions);

    // Note: currently-suspended players are intentionally allowed at tactic
    // submission time so managers can set lineups for future matches after a
    // ban expires. Actual match-day suspension eligibility is enforced at
    // kickoff by `SimulationProcessor`.
    const resolvedFreeKickTakerId =
      freeKickTakerId !== undefined
        ? this.normaliseSetPieceTaker(freeKickTakerId, lineupV2)
        : undefined;
    const resolvedPenaltyTakerId =
      penaltyTakerId !== undefined
        ? this.normaliseSetPieceTaker(penaltyTakerId, lineupV2)
        : undefined;

    // Team-tactic gate. This is a HARD requirement: a tactic is either
    // deployable or it isn't — there is no half-strength version and no
    // partial credit for satisfying 3 of 4 slots. The check reads the slot
    // keys of the normalised lineup, i.e. the positions the players actually
    // occupy, not their natural positions.
    //
    // `undefined` (field omitted) keeps whatever the row already had, so
    // resubmitting only the pitch width does not wipe a previously chosen
    // tactic;
    // Team tactics are free to pair with any valid 11-player lineup (no slot gate).
    const requestedTactic = teamTactic;

    // Check for existing tactics
    let tactics = await this.tacticsRepository.findOne({
      where: { matchId, teamId },
    });

    if (tactics) {
      // Update existing
      tactics.formation = formation;
      tactics.lineup = {} as Record<string, never>;
      tactics.lineupV2 = lineupV2;
      tactics.instructions = instructions || null;
      tactics.substitutions = null;
      tactics.substitutionsV2 = substitutionsV2;
      tactics.presetId = dto.presetId || null;
      tactics.submittedAt = new Date();
      if (pitchWidth) tactics.pitchWidth = pitchWidth;
      if (defensiveLine) tactics.defensiveLine = defensiveLine;
      if (requestedTactic !== undefined) {
        tactics.teamTactic = requestedTactic;
      }
      if (requestedAttitude !== undefined) {
        tactics.matchAttitude = requestedAttitude;
      }
      if (resolvedFreeKickTakerId !== undefined) {
        tactics.freeKickTakerId = resolvedFreeKickTakerId;
      } else {
        tactics.freeKickTakerId = this.normaliseSetPieceTaker(
          tactics.freeKickTakerId,
          lineupV2,
        );
      }
      if (resolvedPenaltyTakerId !== undefined) {
        tactics.penaltyTakerId = resolvedPenaltyTakerId;
      } else {
        tactics.penaltyTakerId = this.normaliseSetPieceTaker(
          tactics.penaltyTakerId,
          lineupV2,
        );
      }
    } else {
      // Create new
      tactics = this.tacticsRepository.create({
        matchId,
        teamId,
        formation,
        lineup: {} as Record<string, never>,
        lineupV2,
        instructions: instructions || null,
        substitutions: null,
        substitutionsV2,
        presetId: dto.presetId || null,
        submittedAt: new Date(),
        pitchWidth: pitchWidth || 'balanced',
        defensiveLine: defensiveLine || 'mid',
        teamTactic: requestedTactic ?? null,
        matchAttitude: requestedAttitude ?? MatchAttitude.NORMAL,
        freeKickTakerId: resolvedFreeKickTakerId ?? null,
        penaltyTakerId: resolvedPenaltyTakerId ?? null,
      });
    }

    const savedTactics = await this.tacticsRepository.save(tactics);

    return this.mapTacticsToResDto(savedTactics);
  }

  /**
   * Coerce the wire `lineup` payload (slot → playerId) into the int-keyed
   * shape `lineupV2` requires. Drops falsy values (empty slots) and casts
   * any stringified id back to a number — the DTO accepts `Record<string,
   * number>` but legacy callers (seed scripts, curl probes) may still send
   * string ids, and we want to be tolerant.
   */
  private normaliseLineup(
    lineup: Record<string, string | number | null | undefined> | undefined,
  ): Record<string, number> {
    if (!lineup) return {};
    const out: Record<string, number> = {};
    for (const [slot, raw] of Object.entries(lineup)) {
      if (raw === null || raw === undefined || raw === '') continue;
      const id =
        typeof raw === 'number' ? raw : Number.parseInt(String(raw), 10);
      if (Number.isFinite(id)) out[slot] = id;
    }
    return out;
  }

  /**
   * Coerce wire `substitutions` into the int-keyed `substitutionsV2` shape.
   * Returns `undefined` (which TypeORM persists as NULL) when the caller
   * didn't send any, matching the entity column being nullable.
   *
   * Forwards `condition` (always / leading / trailing / tied / notLeading /
   * notTrailing) so the engine's `shouldFire` can gate the sub on the
   * match score. The DTO already validates the value; here we just pass
   * it through. `undefined` means `always` per the engine's contract.
   */
  private normaliseSubstitutions(
    substitutions:
      | Array<{
          minute: number;
          out: string | number;
          in: string | number;
          condition?: string;
        }>
      | null
      | undefined,
  ):
    | Array<{ minute: number; out: number; in: number; condition?: string }>
    | undefined {
    if (!substitutions || substitutions.length === 0) return undefined;
    return substitutions.map((s) => ({
      minute: Number(s.minute),
      out:
        typeof s.out === 'number' ? s.out : Number.parseInt(String(s.out), 10),
      in: typeof s.in === 'number' ? s.in : Number.parseInt(String(s.in), 10),
      // `condition` is optional. We only forward the values the engine
      // recognises (mirrors `EventCondition` in
      // engine/src/engine/types/simulation.types.ts) so a future typo
      // or stale FE build doesn't poison the row. The DTO already
      // validates this with `@IsEnum(EventCondition)`, so any value
      // that reaches here is either a known condition or undefined.
      ...(s.condition &&
      [
        'always',
        'leading',
        'trailing',
        'tied',
        'notLeading',
        'notTrailing',
      ].includes(s.condition)
        ? { condition: s.condition }
        : {}),
    }));
  }

  async validateTeamOwnership(
    userId: string,
    teamId: number,
  ): Promise<boolean> {
    const team = await this.teamRepository.findOne({
      where: { id: teamId, userId },
    });
    if (!team) {
      throw new ForbiddenException('User does not own this team');
    }
    return true;
  }

  /**
   * Replace the score of every IN_PROGRESS row with the goals that have been
   * revealed so far, and attach the live clock.
   *
   * One `GROUP BY matchId` query for the whole page instead of one per row —
   * the matches list is a paged endpoint that can be called on every
   * navigation. Completed and scheduled rows are left untouched: a completed
   * match is fully revealed by definition, and a scheduled one has no goals.
   */
  private async attachLiveScores(
    matches: MatchEntity[],
    dtos: MatchResDto[],
  ): Promise<void> {
    const liveMatches = matches.filter(
      (match) => match.status === MatchStatus.IN_PROGRESS,
    );
    if (liveMatches.length === 0) {
      return;
    }

    const rows = await this.eventRepository
      .createQueryBuilder('e')
      .select('e.matchId', 'matchId')
      .addSelect(
        `COUNT(*) FILTER (WHERE e.typeName IN ('goal', 'penalty_goal') AND e.isHome = true)`,
        'homeGoals',
      )
      .addSelect(
        `COUNT(*) FILTER (WHERE e.typeName IN ('goal', 'penalty_goal') AND e.isHome = false)`,
        'awayGoals',
      )
      .where('e.matchId IN (:...matchIds)', {
        matchIds: liveMatches.map((match) => match.id),
      })
      .andWhere('e.isRevealed = :revealed', { revealed: true })
      .groupBy('e.matchId')
      .getRawMany<{
        matchId: number | string;
        homeGoals: string;
        awayGoals: string;
      }>();

    const scoreByMatch = new Map(
      rows.map((row) => [
        Number(row.matchId),
        { home: Number(row.homeGoals), away: Number(row.awayGoals) },
      ]),
    );

    const dtoById = new Map(dtos.map((dto) => [dto.id, dto]));
    for (const match of liveMatches) {
      const dto = dtoById.get(match.id);
      if (!dto) continue;
      const score = scoreByMatch.get(match.id);
      dto.homeScore = score?.home ?? 0;
      dto.awayScore = score?.away ?? 0;
      dto.currentMinute = computeCurrentInGameMinute(match);
    }
  }

  /**
   * Public-safe roster metadata for a youth match so the live/report match UI
   * and PlayerCardPanel can resolve youth players (and BOT sparring squads)
   * without querying senior `player` rows or leaking fogged skills/PWI.
   */
  async getYouthMatchRoster(matchId: number) {
    const match = await this.matchRepository.findOne({
      where: { id: matchId },
      relations: ['homeTeam', 'awayTeam'],
    });
    if (!match) {
      throw new NotFoundException(`Match with ID ${matchId} not found`);
    }
    if (!match.isYouth) {
      return { home: [], away: [] };
    }

    const loadSide = async (
      teamId: number,
      teamName: string,
      isSparring: boolean,
    ) => {
      if (isSparring) {
        const sparring = buildYouthSparringSquad(teamId);
        return sparring.players.map((p) => {
          const frozen = sparring.frozenNames[String(p.id)];
          return {
            id: p.id,
            name: frozen?.name ?? p.name,
            latinName: frozen?.latinName ?? null,
            position: p.position === 'GK' ? 'GK' : p.position,
            isGoalkeeper: p.position === 'GK',
            age: p.exactAge[0],
            ageDays: p.exactAge[1],
            teamId,
            teamName,
            isSparring: true,
            specialty: null,
          };
        });
      }
      if (!this.academyRepository || !this.youthPlayerRepository) return [];
      const academy = await this.academyRepository.findOne({
        where: { teamId },
      });
      if (!academy) return [];
      const youths = await this.youthPlayerRepository.find({
        where: { academyId: academy.id },
        withDeleted: true,
        order: { id: 'ASC' },
      });
      return youths.map((p) => ({
        id: p.id,
        name: p.name,
        latinName: p.latinName ?? null,
        position: p.position ?? null,
        isGoalkeeper: p.isGoalkeeper,
        age: p.age,
        ageDays: Math.max(0, p.daysAlive - p.age * GAME_SETTINGS.DAYS_PER_YEAR),
        teamId,
        teamName,
        isSparring: false,
        isReleased: Boolean(p.deletedAt),
        specialty:
          p.specialtyRevealed && p.coreSpecialty
            ? { code: p.coreSpecialty, tier: p.coreSpecialtyTier ?? null }
            : null,
      }));
    };

    const [home, away] = await Promise.all([
      loadSide(match.homeTeamId, match.homeTeam?.name ?? '', false),
      loadSide(
        match.awayTeamId,
        match.awayTeam?.name ?? '',
        match.youthKind === YouthMatchKind.SPARRING,
      ),
    ]);

    return { home, away };
  }

  private mapToResDto(
    match: MatchEntity,
    extra: {
      cupId: number | null;
      cupRound: number | null;
    } = {
      cupId: null,
      cupRound: null,
    },
  ): MatchResDto {
    const homePower =
      match.homePowerSnapshot ??
      calculateTeamPowerRating(
        match.homeTeam?.rosterPower ?? DEFAULT_ROSTER_POWER,
        match.homeTeam?.perfDelta ?? 0,
      );
    const awayPower =
      match.awayPowerSnapshot ??
      calculateTeamPowerRating(
        match.awayTeam?.rosterPower ?? DEFAULT_ROSTER_POWER,
        match.awayTeam?.perfDelta ?? 0,
      );

    let homeFanExpectation: FanExpectation | null = null;
    let awayFanExpectation: FanExpectation | null = null;
    if (
      !match.isYouth &&
      match.type !== MatchType.FRIENDLY &&
      match.homeTeam &&
      match.awayTeam
    ) {
      const isNeutralVenue = Boolean(
        match.stadium?.teamId && match.stadium.teamId !== match.homeTeamId,
      );
      const homeExpected = calculateExpectedMatchScore(
        homePower,
        awayPower,
        isNeutralVenue ? 0 : HOME_EXPECTED_SHIFT,
      );
      homeFanExpectation = getFanExpectation(homeExpected);
      awayFanExpectation = getFanExpectation(1 - homeExpected);
    }

    return {
      id: match.id,
      leagueId: match.leagueId,
      season: match.season,
      week: match.week,
      round: match.round,
      homeTeamId: match.homeTeamId,
      awayTeamId: match.awayTeamId,
      homeScore: match.homeScore,
      awayScore: match.awayScore,
      status: match.status,
      type: match.type,
      isYouth: Boolean(match.isYouth),
      youthKind: match.youthKind ?? null,
      scheduledAt: match.scheduledAt,
      simulationCompletedAt: match.simulationCompletedAt,
      homeTeam: {
        id: match.homeTeam.id,
        name: match.homeTeam.name,
        logo: match.homeTeam.logoUrl || null,
        ...(match.isYouth
          ? {}
          : {
              moraleLevel: getMoraleDisplayLevel(match.homeTeam.morale),
              powerRating: Math.round(homePower),
            }),
      },
      awayTeam: {
        id: match.awayTeam.id,
        name: match.awayTeam.name,
        logo: match.awayTeam.logoUrl || null,
        ...(match.isYouth
          ? {}
          : {
              moraleLevel: getMoraleDisplayLevel(match.awayTeam.morale),
              powerRating: Math.round(awayPower),
            }),
      },
      // Phase 4 fields
      tacticsLocked: match.tacticsLocked,
      homeForfeit: match.homeForfeit,
      awayForfeit: match.awayForfeit,
      firstHalfInjuryTime: match.firstHalfInjuryTime,
      secondHalfInjuryTime: match.secondHalfInjuryTime,
      hasExtraTime: match.hasExtraTime,
      // Match-day context — prefer the entity fields so the frontend never
      // has to dig through events. `venue` is only populated when the
      // caller joined the `stadium` relation. Post-RFC split, weather and
      // attendance are separate events; the simulator still emits both
      // for completeness but the FE should prefer these denormalised
      // columns when present.
      weather: match.weather ?? null,
      attendance: match.attendance ?? null,
      venue: match.stadium?.name ?? null,
      leagueName: match.league?.name ?? null,
      capacity: match.stadium?.capacity ?? null,
      // The venue is addressed by the stadium, not by a club: a neutral-venue
      // final belongs to a team that is not in this match.
      stadiumId: match.stadium?.id ?? null,
      ticketRevenue: match.ticketRevenue ?? null,
      // Cup context — only set for single-match fetches (see findOne
      // above). List responses always pass `null` for both because
      // the FE matches/archive/type-filter don't need them.
      cupId: extra.cupId,
      cupRound: extra.cupRound,
      homeFanExpectation,
      awayFanExpectation,
    };
  }

  private mapTacticsToResDto(
    tactics: MatchTacticsEntity,
    includeAttitude: boolean = true,
  ): TacticsResDto {
    // Read the int-keyed v2 columns in priority. Fall back to legacy only if
    // a row somehow predates the migration (it shouldn't — the migration
    // wiped the legacy column to `{}` and sets `lineupV2` on the next save
    // — but keep the fallback for safety on historical completed matches).
    const lineup =
      tactics.lineupV2 && Object.keys(tactics.lineupV2).length > 0
        ? tactics.lineupV2
        : ((tactics.lineup as Record<string, number>) ?? {});

    const substitutions =
      tactics.substitutionsV2 && tactics.substitutionsV2.length > 0
        ? tactics.substitutionsV2
        : ((tactics.substitutions as Array<{
            minute: number;
            out: number;
            in: number;
          }> | null) ?? null);

    return {
      id: tactics.id,
      matchId: tactics.matchId,
      teamId: tactics.teamId,
      formation: tactics.formation,
      lineup,
      instructions: tactics.instructions,
      substitutions,
      submittedAt: tactics.submittedAt,
      presetId: tactics.presetId,
      pitchWidth: (tactics.pitchWidth || 'balanced') as any,
      defensiveLine: (tactics.defensiveLine || 'mid') as any,
      teamTactic: (tactics.teamTactic as TeamTacticCode) ?? null,
      freeKickTakerId: tactics.freeKickTakerId ?? null,
      penaltyTakerId: tactics.penaltyTakerId ?? null,
      ...(includeAttitude
        ? {
            matchAttitude: isMatchAttitude(tactics.matchAttitude)
              ? tactics.matchAttitude
              : MatchAttitude.NORMAL,
          }
        : {}),
    };
  }

  /**
   * Ensure a designated set-piece taker is an active non-GK starter in `lineupV2`.
   * Otherwise returns `null` so the engine falls back to auto-best.
   */
  private normaliseSetPieceTaker(
    rawId: number | null | undefined,
    lineupV2: Record<string, number>,
  ): number | null {
    if (rawId === null || rawId === undefined) return null;
    const id = Number(rawId);
    if (!Number.isInteger(id)) return null;
    for (const [slot, pid] of Object.entries(lineupV2)) {
      if (slot !== 'GK' && !slot.startsWith('BENCH_') && pid === id) {
        return id;
      }
    }
    return null;
  }
}
