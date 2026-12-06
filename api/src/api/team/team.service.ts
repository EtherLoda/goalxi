import { OffsetPaginatedDto } from '@/common/dto/offset-pagination/paginated.dto';
import { Uuid } from '@/common/types/common.type';
import { ErrorCode } from '@/constants/error-code.constant';
import { ValidationException } from '@/exceptions/validation.exception';
import { paginate } from '@/utils/offset-pagination';
import {
  ArchivedSeasonResultEntity,
  BenchConfig,
  calculateRosterPower,
  calculateTeamPowerRating,
  CupEntryEntity,
  DEFAULT_ROSTER_POWER,
  FanEntity,
  generateUniqueShortCode,
  getMoraleDisplayLevel,
  isValidShortCode,
  LeagueEntity,
  LeagueStandingEntity,
  MatchEntity,
  MatchStatus,
  normalizeShortCode,
  SeasonResultEntity,
  StadiumEntity,
  TeamEntity,
  UserEntity,
} from '@goalxi/database';
import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import assert from 'assert';
import { plainToInstance } from 'class-transformer';
import { DataSource, In, Not, Raw } from 'typeorm';
import { CreateTeamReqDto } from './dto/create-team.req.dto';
import { ListTeamReqDto } from './dto/list-team.req.dto';
import { TeamResDto } from './dto/team.res.dto';
import {
  TeamSummaryResDto,
  TeamSummarySeasonHistoryDto,
  TeamSummaryTrophyDto,
} from './dto/team-summary.res.dto';
import { BenchConfigBodyDto } from './dto/update-bench-config.req.dto';
import { UpdateTeamReqDto } from './dto/update-team.req.dto';

import { PlayerEntity } from '@goalxi/database';
import { PlayerService } from '../player/player.service';

@Injectable()
export class TeamService {
  private readonly logger = new Logger(TeamService.name);

  constructor(
    private readonly playerService: PlayerService,
    @InjectDataSource()
    private readonly dataSource: DataSource,
  ) {}

  async findMany(
    reqDto: ListTeamReqDto,
  ): Promise<OffsetPaginatedDto<TeamResDto>> {
    const query = TeamEntity.createQueryBuilder('team').orderBy(
      'team.createdAt',
      'DESC',
    );
    const [teams, metaDto] = await paginate<TeamEntity>(query, reqDto, {
      skipCount: false,
      takeAll: false,
    });

    return new OffsetPaginatedDto(
      teams.map((team) => this.mapToResDto(team)),
      metaDto,
    );
  }

  async findOne(idOrCode: string): Promise<TeamResDto> {
    assert(idOrCode, 'id is required');

    const team = await this.resolveTeam(idOrCode);

    // Auto-generate players if team has none (e.g. for existing teams before this logic)
    const playersCount = await PlayerEntity.countBy({ teamId: team.id });
    if (playersCount === 0) {
      await this.playerService.generateRandom(18, team.id, team.nationality);
    }

    return this.mapToResDto(team);
  }

  /**
   * Resolve a path parameter that may carry either a numeric ID or a 5-char short code.
   * Throws ValidationException if neither format is recognized.
   */
  private async resolveTeam(idOrCode: string): Promise<TeamEntity> {
    if (/^\d+$/.test(idOrCode)) {
      return TeamEntity.findOneByOrFail({ id: Number(idOrCode) });
    }
    if (isValidShortCode(idOrCode)) {
      const team = await TeamEntity.findOneBy({
        shortCode: normalizeShortCode(idOrCode),
      });
      if (team) {
        return team;
      }
    }
    throw new ValidationException(
      ErrorCode.E002,
      'Invalid team identifier (expected numeric ID or 5-char short code)',
    );
  }

  /**
   * Public club summary for the club page (`/teams/[id]`) — plan §4.1.
   *
   * The object is assembled field by field rather than returned from a
   * `plainToInstance` of the entity, because the entity carries
   * `userId` / `benchConfig` / `staminaTrainingIntensity` / `eloRating`
   * and `plainToInstance` copies whatever it is given. Whiteness here is
   * structural: the payload literally cannot hold a private column.
   *
   * Collateral reads (standing, stadium, fans, manager, matches) are all
   * independent, so they go out in one `Promise.all` — a club page is a
   * read-heavy page with no user-specific state to sequence around.
   */
  async getPublicSummary(idOrCode: string): Promise<TeamSummaryResDto> {
    assert(idOrCode, 'id is required');

    const team = await this.resolveTeam(idOrCode);

    const [
      league,
      standing,
      manager,
      stadium,
      fan,
      matches,
      seasonResults,
      archivedSeasonResults,
      cupEntries,
    ] = await Promise.all([
      team.leagueId
        ? LeagueEntity.findOneBy({ id: team.leagueId })
        : Promise.resolve(null),
      LeagueStandingEntity.findOne({
        where: { teamId: team.id },
        order: { season: 'DESC' },
      }),
      team.userId
        ? UserEntity.findOneBy({ id: team.userId as Uuid })
        : Promise.resolve(null),
      StadiumEntity.findOneBy({ teamId: team.id }),
      FanEntity.findOneBy({ teamId: team.id }),
      MatchEntity.find({
        where: [
          { homeTeamId: team.id, status: MatchStatus.COMPLETED, isYouth: false },
          { awayTeamId: team.id, status: MatchStatus.COMPLETED, isYouth: false },
        ],
        order: { scheduledAt: 'DESC' },
        take: 5,
      }),
      SeasonResultEntity.find({
        where: { teamId: team.id },
        relations: ['league'],
        order: { season: 'DESC' },
      }),
      ArchivedSeasonResultEntity.find({
        where: { teamId: team.id },
        relations: ['league'],
        order: { season: 'DESC' },
      }),
      CupEntryEntity.find({
        where: [
          { teamId: team.id, finalPosition: 1 },
          { teamId: team.id, finalPosition: 2 },
        ],
        relations: ['cup'],
      }),
    ]);

    const seasonHistory = buildTeamSeasonHistory(
      seasonResults,
      archivedSeasonResults,
    );
    const trophies = buildTeamTrophies(seasonHistory, cupEntries);

    const recentMatches = matches.map((match) => {
      const isHome = match.homeTeamId === team.id;
      const goalsFor = (isHome ? match.homeScore : match.awayScore) ?? 0;
      const goalsAgainst = (isHome ? match.awayScore : match.homeScore) ?? 0;
      const result: 'W' | 'D' | 'L' =
        goalsFor > goalsAgainst ? 'W' : goalsFor < goalsAgainst ? 'L' : 'D';

      return {
        id: match.id,
        opponentId: isHome ? match.awayTeamId : match.homeTeamId,
        opponentName: (isHome ? match.awayTeam?.name : match.homeTeam?.name) ?? '',
        isHome,
        goalsFor,
        goalsAgainst,
        result,
        scheduledAt: match.scheduledAt,
        type: match.type,
      };
    });

    return {
      id: team.id,
      name: team.name,
      shortCode: team.shortCode,
      country: team.country || team.nationality || 'CN',
      province: team.province ?? null,
      foundedYear: team.foundedYear ?? null,
      managerSince: team.managerSince ?? null,
      bio: team.bio ?? null,
      isBot: team.isBot,
      logoUrl: team.logoUrl,
      jerseyColorPrimary: team.jerseyColorPrimary,
      jerseyColorSecondary: team.jerseyColorSecondary,
      jerseyColorTertiary: team.jerseyColorTertiary,
      league: league
        ? {
            id: league.id,
            name: league.name,
            country: league.country || 'CN',
            tier: league.tier,
            tierDivision: league.tierDivision,
          }
        : null,
      manager: manager
        ? {
            id: manager.id,
            name: manager.nickname || manager.username,
            avatarUrl: manager.avatar || null,
          }
        : null,
      stadium: stadium
        ? { id: stadium.id, name: stadium.name, capacity: stadium.capacity }
        : null,
      fans: fan ? { totalFans: fan.totalFans } : null,
      moraleLevel: getMoraleDisplayLevel(team.morale),
      powerRating: Math.round(
        calculateTeamPowerRating(
          team.rosterPower ?? DEFAULT_ROSTER_POWER,
          team.perfDelta ?? 0,
        ),
      ),
      standing: standing
        ? {
            season: standing.season,
            position: standing.position,
            played: standing.played,
            wins: standing.wins,
            draws: standing.draws,
            losses: standing.losses,
            goalsFor: standing.goalsFor,
            goalsAgainst: standing.goalsAgainst,
            goalDifference: standing.goalDifference,
            points: standing.points,
          }
        : null,
      recentMatches,
      trophies,
      seasonHistory,
    };
  }

  async findByUserId(userId: Uuid): Promise<TeamResDto | null> {
    assert(userId, 'userId is required');
    const team = await TeamEntity.findOneBy({ userId });

    return team ? this.mapToResDto(team) : null;
  }

  /**
   * Cheap ownership probe — used by the controller to gate
   * `PATCH /teams/:id` so a logged-in user can no longer rename
   * another manager's team. We deliberately do not hydrate the
   * full team row here; the controller follows up with
   * `update(id, ...)` which loads it again. A two-query
   * ownership check + update is fine for an endpoint that
   * fires at most once per onboarding flow.
   */
  async isOwnedBy(teamId: number, userId: Uuid): Promise<boolean> {
    assert(teamId, 'teamId is required');
    assert(userId, 'userId is required');
    const team = await TeamEntity.findOne({
      where: { id: teamId },
      select: { id: true, userId: true },
    });
    return team?.userId === userId;
  }

  /**
   * Update the team owned by the given user. Resolves the
   * teamId from `userId` so the caller (typically the
   * post-onboarding "name your club" form) doesn't have to
   * know its own teamId.
   *
   * Throws ValidationException(E001) if the user has no team
   * yet — should never happen for a manager who has finished
   * the onboarding flow, but a defensive 404 keeps the API
   * honest if a future migration splits the user/team row
   * creation.
   */
  async updateByUserId(
    userId: Uuid,
    reqDto: UpdateTeamReqDto,
  ): Promise<TeamResDto> {
    assert(userId, 'userId is required');
    const team = await TeamEntity.findOne({
      where: { userId },
      select: { id: true },
    });
    if (!team) {
      throw new ValidationException(
        ErrorCode.E002,
        'User does not own a team yet',
      );
    }
    return this.update(team.id, reqDto);
  }

  async create(reqDto: CreateTeamReqDto): Promise<TeamResDto> {
    const trimmedName = reqDto.name.trim();

    // Check if user already has a team (one-to-one relationship)
    const existingTeam = await TeamEntity.findOneBy({ userId: reqDto.userId });
    if (existingTeam) {
      throw new ValidationException(ErrorCode.E001, 'User already has a team');
    }

    const duplicateName = await TeamEntity.exists({
      where: {
        name: Raw((alias) => `LOWER(${alias}) = :name`, {
          name: trimmedName.toLowerCase(),
        }),
      },
    });
    if (duplicateName) {
      throw new ValidationException(ErrorCode.E001, 'Team name already exists');
    }

    // Generate a unique short code (5 chars, ambiguous chars excluded)
    const shortCode = await generateUniqueShortCode(async (code) => {
      const hit = await TeamEntity.findOne({
        where: { shortCode: code },
        select: { id: true },
      });
      return hit !== null;
    });

    const country = reqDto.country || reqDto.nationality || 'CN';
    const team = new TeamEntity({
      userId: reqDto.userId,
      name: trimmedName,
      shortCode,
      nationality: country,
      country,
      province: reqDto.province ?? null,
      leagueId: reqDto.leagueId || null,
      logoUrl: reqDto.logoUrl || '',
      jerseyColorPrimary: reqDto.jerseyColorPrimary || '#FF0000',
      jerseyColorSecondary: reqDto.jerseyColorSecondary || '#FFFFFF',
      jerseyColorTertiary: reqDto.jerseyColorTertiary || '#000000',
      // `foundedYear` is registration-locked: stamped to the
      // current year for every fresh team so a fresh row never
      // lands in the DB as null. The PATCH endpoint refuses
      // subsequent edits - see `UpdateTeamReqDto` for the rationale.
      foundedYear: reqDto.foundedYear ?? new Date().getFullYear(),
      bio: reqDto.bio ?? null,
    });

    try {
      await team.save();
    } catch (err) {
      const pgErr = err as { code?: string; driverError?: { code?: string } };
      if ((pgErr?.code ?? pgErr?.driverError?.code) === '23505') {
        throw new ValidationException(
          ErrorCode.E001,
          'Team name already exists',
        );
      }
      throw err;
    }

    // Initialize team with a starting squad of 18 players.
    // Staff are deliberately NOT created here: a new club must hire
    // its own coaches, including the fitness coach.
    await this.playerService.generateRandom(18, team.id, team.country);

    const startingSquad = await PlayerEntity.find({
      where: { teamId: team.id },
    });
    if (startingSquad.length > 0) {
      team.rosterPower = calculateRosterPower(startingSquad);
      await team.save();
    }

    return this.mapToResDto(team);
  }

  async update(id: number, reqDto: UpdateTeamReqDto): Promise<TeamResDto> {
    assert(id, 'id is required');
    const team = await TeamEntity.findOneByOrFail({ id });

    if (reqDto.name) {
      const trimmedName = reqDto.name.trim();
      if (trimmedName.toLowerCase() !== team.name.toLowerCase()) {
        const duplicateName = await TeamEntity.exists({
          where: {
            id: Not(id),
            name: Raw((alias) => `LOWER(${alias}) = :name`, {
              name: trimmedName.toLowerCase(),
            }),
          },
        });
        if (duplicateName) {
          throw new ValidationException(
            ErrorCode.E001,
            'Team name already exists',
          );
        }
      }
      team.name = trimmedName;
    }
    if (reqDto.leagueId !== undefined) team.leagueId = reqDto.leagueId || null;
    if (reqDto.logoUrl !== undefined) team.logoUrl = reqDto.logoUrl;
    if (reqDto.jerseyColorPrimary)
      team.jerseyColorPrimary = reqDto.jerseyColorPrimary;
    if (reqDto.jerseyColorSecondary)
      team.jerseyColorSecondary = reqDto.jerseyColorSecondary;
    if (reqDto.jerseyColorTertiary)
      team.jerseyColorTertiary = reqDto.jerseyColorTertiary;
    if (reqDto.bio !== undefined) team.bio = reqDto.bio ?? null;
    // `nationality`, `city`, and `foundedYear` are deliberately
    // NOT written here. They are set at team creation (or, for
    // manager-owned teams, at the onboarding-claim moment) and
    // must never change afterwards. See `UpdateTeamReqDto` for
    // the lock-down rationale; the DTO has been stripped of
    // those fields as well, but the service is the second
    // line of defence in case a future refactor puts the
    // fields back into the DTO.
    if (reqDto.staminaTrainingIntensity !== undefined) {
      // §5.4: at most one training-intensity change per real-world
      // week. The check is on the server, not just the client
      // (the Medical & Fitness page has the matching UI gate) — anything else
      // is bypassable with a curl. The 7-day window matches the
      // `WEEK_MS` constant in TrainingSlider so the two stay in sync.
      assertTrainingIntensityChangeAllowed(
        team.trainingIntensityLastChangedAt,
        team.staminaTrainingIntensity,
        reqDto.staminaTrainingIntensity,
      );
      team.staminaTrainingIntensity = reqDto.staminaTrainingIntensity;
      // §5.4: reset the weekly change timer on every training intensity update
      team.trainingIntensityLastChangedAt = new Date();
    }

    try {
      await team.save();
    } catch (err) {
      const pgErr = err as { code?: string; driverError?: { code?: string } };
      if ((pgErr?.code ?? pgErr?.driverError?.code) === '23505') {
        throw new ValidationException(
          ErrorCode.E001,
          'Team name already exists',
        );
      }
      throw err;
    }

    return this.mapToResDto(team);
  }

  /**
   * Replace the team's bench configuration (6 substitution slots).
   *
   * Previously this method was a naked JSON write — any authenticated
   * caller could `PATCH /teams/:id/bench-config` with an arbitrary
   * body (`{"centerBack": 99999999}`) and the value would land in
   * `team.bench_config` without any check. The DTO at the controller
   * boundary now blocks malformed shapes (422), and this method
   * adds the cross-table validations:
   *
   *   1. Every non-null playerId must belong to the team (`teamId`
   *      matches the URL id). The lookup is a single `IN (...)` query
   *      rather than N round-trips, so a 6-slot bench still costs one
   *      read.
   *   2. The `goalkeeper` slot must reference a player with
   *      `is_goalkeeper = true`. This is the only positional product
   *      rule (a player can play any outfield slot, but a GK slot
   *      can only be filled by a real GK).
   *
   * Both checks run inside a `dataSource.transaction` together with
   * the save, so a bad payload rolls back the whole write rather than
   * leaving a half-updated row.
   *
   * Slot semantics for the engine (`POSITION_TO_BENCH_KEY` in
   * `engine/src/engine/match.engine.ts:136`) are unchanged: the 6
   * keys here (`goalkeeper` / `centerBack` / `fullback` / `winger` /
   * `centralMidfield` / `forward`) are the same 6 logical buckets the
   * engine already understands.
   */
  async updateBenchConfig(
    id: number,
    benchConfigBody: BenchConfigBodyDto,
  ): Promise<TeamResDto> {
    assert(id, 'id is required');

    // Normalize the wire DTO (`number | null | undefined`) to the
    // entity's `BenchConfig` shape (`number | null`). The entity
    // interface does not allow `undefined`, so the transaction body
    // works with a clean, fully-typed value.
    const benchConfig: BenchConfig = {
      goalkeeper: benchConfigBody.goalkeeper ?? null,
      centerBack: benchConfigBody.centerBack ?? null,
      fullback: benchConfigBody.fullback ?? null,
      winger: benchConfigBody.winger ?? null,
      centralMidfield: benchConfigBody.centralMidfield ?? null,
      forward: benchConfigBody.forward ?? null,
    };

    return this.dataSource.transaction(async (manager) => {
      const teamRepo = manager.getRepository(TeamEntity);
      const playerRepo = manager.getRepository(PlayerEntity);

      const team = await teamRepo.findOneByOrFail({ id });

      // Collect all non-null playerIds to validate in a single query.
      const candidateIds = [
        benchConfig.goalkeeper,
        benchConfig.centerBack,
        benchConfig.fullback,
        benchConfig.winger,
        benchConfig.centralMidfield,
        benchConfig.forward,
      ].filter((pid): pid is number => pid !== null);

      if (candidateIds.length > 0) {
        const squadPlayers = await playerRepo.find({
          where: { id: In(candidateIds) },
          select: { id: true, teamId: true, isGoalkeeper: true },
        });

        const squadById = new Map(squadPlayers.map((p) => [p.id, p]));

        // (1) Squad membership — every playerId must belong to THIS team.
        for (const pid of candidateIds) {
          const player = squadById.get(pid);
          if (!player) {
            throw new BadRequestException(`Player ${pid} does not exist`);
          }
          if (player.teamId !== id) {
            throw new BadRequestException(
              `Player ${pid} does not belong to team ${id}`,
            );
          }
        }

        // (2) GK slot — only a real goalkeeper can fill it.
        if (benchConfig.goalkeeper !== null) {
          const gk = squadById.get(benchConfig.goalkeeper);
          if (!gk?.isGoalkeeper) {
            throw new BadRequestException(
              `Player ${benchConfig.goalkeeper} is not a goalkeeper and cannot fill the goalkeeper bench slot`,
            );
          }
        }
      }

      team.benchConfig = benchConfig;
      await teamRepo.save(team);

      return this.mapToResDto(team);
    });
  }

  async delete(id: number): Promise<void> {
    assert(id, 'id is required');
    const team = await TeamEntity.findOneByOrFail({ id });
    await team.softRemove();
  }

  /**
   * (Removed from HTTP surface) List BOT teams available for
   * takeover. Kept here as a private helper for future admin
   * tooling; the onboarding flow no longer exposes this list
   * to end users.
   *
   * If you re-introduce a route for this, route it through
   * AuthGuard + RolesGuard(ADMIN) and consider whether the
   * `lowestTier`-only filter still makes sense (the new
   * algorithm fills ANY league up to 50% before round-robin).
   */
  private async listAvailableBotTeams(
    leagueId?: number,
  ): Promise<TeamResDto[]> {
    // Find the maximum tier (lowest league level)
    const maxTierResult = await LeagueEntity.createQueryBuilder('league')
      .select('MAX(league.tier)', 'maxTier')
      .getRawOne();
    const lowestTier = maxTierResult?.maxTier || 4;

    const query = TeamEntity.createQueryBuilder('team')
      .leftJoinAndSelect('team.league', 'league')
      .where('team.isBot = :isBot', { isBot: true })
      .andWhere('team.leagueId IS NOT NULL')
      .andWhere('league.tier = :lowestTier', { lowestTier });

    if (leagueId) {
      query.andWhere('team.leagueId = :leagueId', { leagueId });
    }

    const teams = await query.getMany();
    return teams.map((team) => this.mapToResDto(team));
  }

  /**
   * (Removed) Apply to take over a BOT team.
   *
   * The HTTP route `POST /teams/:id/apply` was @Public() and
   * took a `userId` in the body — a deliberate "any caller can
   * gift a BOT to any user" hole. The replacement is
   * `POST /onboarding/claim` (see
   * `api/src/api/onboarding/`), which is auth-gated, runs
   * asynchronously, and uses the JWT identity.
   *
   * If a future admin tool ever needs an explicit synchronous
   * takeover, re-introduce it with `@UseGuards(AuthGuard)` and
   * a `RolesGuard` check for `UserRole.ADMIN`. The mechanism
   * underneath should be `OnboardingAssigner.claim(dataSource,
   * userId)` from `@goalxi/database`, not a hand-rolled
   * assignment like the old body of this method — that is
   * why no replacement is left here.
   */

  private mapToResDto(team: TeamEntity): TeamResDto {
    return plainToInstance(TeamResDto, {
      id: team.id,
      userId: team.userId,
      leagueId: team.leagueId,
      name: team.name,
      shortCode: team.shortCode,
      nationality: team.nationality,
      country: team.country || team.nationality || 'CN',
      province: team.province ?? null,
      logoUrl: team.logoUrl,
      jerseyColorPrimary: team.jerseyColorPrimary,
      jerseyColorSecondary: team.jerseyColorSecondary,
      jerseyColorTertiary: team.jerseyColorTertiary,
      foundedYear: team.foundedYear,
      managerSince: team.managerSince ?? null,
      bio: team.bio,
      benchConfig: team.benchConfig,
      staminaTrainingIntensity: team.staminaTrainingIntensity,
      moraleLevel: getMoraleDisplayLevel(team.morale),
      powerRating: Math.round(
        calculateTeamPowerRating(
          team.rosterPower ?? DEFAULT_ROSTER_POWER,
          team.perfDelta ?? 0,
        ),
      ),
      trainingIntensityLastChangedAt: team.trainingIntensityLastChangedAt,
      createdAt: team.createdAt,
      updatedAt: team.updatedAt,
    });
  }
}

// ---------- §5.4 weekly-intensity cooldown helper ----------

/** Cooldown window in milliseconds — must match the Medical & Fitness page cooldown. */
const TRAINING_INTENSITY_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Enforce §5.4: training intensity can change at most once per
 * real-world week. The check is exported as a pure function so it
 * can be unit-tested without spinning up a full TypeORM context.
 *
 * Rules:
 *   - If `lastChangedAt` is null, the team has never tuned intensity
 *     before — the very first write goes through.
 *   - If the new value equals the current value, this is a no-op
 *     and the cooldown does not apply (so the UI can re-submit
 *     without the user actually changing anything).
 *   - Otherwise, the call must land AFTER the cooldown window.
 */
export function assertTrainingIntensityChangeAllowed(
  lastChangedAt: Date | null | undefined,
  currentValue: number,
  newValue: number,
  now: Date = new Date(),
): void {
  if (!lastChangedAt) return;
  if (currentValue === newValue) return;
  if (
    now.getTime() - new Date(lastChangedAt).getTime() >=
    TRAINING_INTENSITY_COOLDOWN_MS
  ) {
    return;
  }
  throw new BadRequestException(
    'Training intensity can only be changed once per week. Wait until the cooldown ends.',
  );
}

// ---------- Club page history & trophy helpers ----------

type SeasonResultLike = {
  season: number;
  leagueId: number;
  league?: { name: string; tier: number } | null;
  finalPosition: number;
  points: number;
  wins: number;
  draws: number;
  losses: number;
  goalsFor: number;
  goalsAgainst: number;
  promoted: boolean;
  relegated: boolean;
  createdAt?: Date | string | null;
  archivedAt?: Date | string | null;
};

type CupEntryLike = {
  cupId: number;
  tier: number;
  finalPosition?: number | null;
  cup?: { season: number; name: string } | null;
};

/**
 * Merge live `season_result` and `archived_season_result` rows for a club,
 * deduplicating by season (live rows take precedence) and ordering newest first.
 */
export function buildTeamSeasonHistory(
  currentResults: readonly SeasonResultLike[],
  archivedResults: readonly SeasonResultLike[],
): TeamSummarySeasonHistoryDto[] {
  const bySeason = new Map<number, TeamSummarySeasonHistoryDto>();

  const toIso = (value: Date | string | null | undefined): string | null => {
    if (!value) return null;
    if (value instanceof Date) return value.toISOString();
    return String(value);
  };

  const toRow = (row: SeasonResultLike): TeamSummarySeasonHistoryDto => ({
    season: row.season,
    leagueId: row.leagueId,
    leagueName: row.league?.name ?? `L${row.leagueId}`,
    leagueTier: row.league?.tier ?? 1,
    finalPosition: row.finalPosition,
    points: row.points,
    wins: row.wins,
    draws: row.draws,
    losses: row.losses,
    goalsFor: row.goalsFor,
    goalsAgainst: row.goalsAgainst,
    promoted: row.promoted,
    relegated: row.relegated,
    recordedAt: toIso(row.archivedAt ?? row.createdAt),
  });

  for (const row of archivedResults) {
    bySeason.set(row.season, toRow(row));
  }
  for (const row of currentResults) {
    bySeason.set(row.season, toRow(row));
  }

  return [...bySeason.values()].sort((a, b) => b.season - a.season);
}

/**
 * Derive a club's trophy cabinet from completed league titles (`finalPosition === 1`)
 * and cup finals (`finalPosition === 1` champion, `finalPosition === 2` runner-up).
 */
export function buildTeamTrophies(
  seasonHistory: readonly TeamSummarySeasonHistoryDto[],
  cupEntries: readonly CupEntryLike[],
): TeamSummaryTrophyDto[] {
  const trophies: TeamSummaryTrophyDto[] = [];

  for (const row of seasonHistory) {
    if (row.finalPosition === 1) {
      trophies.push({
        id: `league-s${row.season}`,
        kind: 'league',
        season: row.season,
        title: row.leagueName,
        tier: row.leagueTier,
        placement: 'champion',
      });
    }
  }

  for (const entry of cupEntries) {
    if (entry.finalPosition !== 1 && entry.finalPosition !== 2) continue;
    trophies.push({
      id: `cup-${entry.cupId}`,
      kind: 'cup',
      season: entry.cup?.season ?? 0,
      title: entry.cup?.name ?? 'Cup',
      tier: entry.tier ?? null,
      placement: entry.finalPosition === 1 ? 'champion' : 'runner_up',
    });
  }

  return trophies.sort((a, b) => {
    if (a.placement !== b.placement) {
      return a.placement === 'champion' ? -1 : 1;
    }
    if (b.season !== a.season) return b.season - a.season;
    if (a.kind !== b.kind) return a.kind === 'cup' ? -1 : 1;
    return (a.tier ?? 99) - (b.tier ?? 99);
  });
}
