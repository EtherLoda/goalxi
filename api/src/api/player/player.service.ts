import { OffsetPaginatedDto } from '@/common/dto/offset-pagination/paginated.dto';
import { paginate } from '@/utils/offset-pagination';
import {
  calculatePlayerPWI,
  calculatePlayerWageFromSkills,
  calculatePotentialAbility,
  currentGameDay,
  gameDayToDate,
  PlayerTransactionEntity,
  derivePotentialLevel,
  estimateRecoveryDays,
  formatPWI,
  GAME_SETTINGS,
  getYouthSkillKeys,
  MAX_SENIOR_SQUAD_SIZE,
  PlayerCompetitionStatsEntity,
  PlayerEntity,
  PlayerSkills,
  PROMOTION_REVEAL_THRESHOLD,
  resolvePlayerJoinedTeamDay,
  rollInitialCondition,
  StaffEntity,
  StaffRole,
  TacticsPresetEntity,
} from '@goalxi/database';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import assert from 'assert';
import { plainToInstance } from 'class-transformer';
import { In } from 'typeorm';
import { GameStateService } from '../game/game-state.service';
import {
  getRandomNameByNationality,
  getRandomNationality,
} from '../../constants/name-database';
import { CreatePlayerReqDto } from './dto/create-player.req.dto';
import { ListPlayerReqDto } from './dto/list-player.req.dto';
import { PlayerTransferResDto } from './dto/player-transfer.res.dto';
import { PlayerPublicResDto, PlayerResDto } from './dto/player.res.dto';
import { UpdatePlayerReqDto } from './dto/update-player.req.dto';
import { normalizePositionLabel, normalizeShirtNumber } from '../../utils/position-label';

@Injectable()
export class PlayerService {
  constructor(
    @Optional()
    private readonly gameState?: GameStateService,
  ) {}

  /**
   * The player's transfer history, newest first. Public, like the profile:
   * price, both clubs and the PWI at the time are what the market saw.
   */
  async findTransfers(playerId: number): Promise<PlayerTransferResDto[]> {
    const rows = await PlayerTransactionEntity.find({
      where: { playerId },
      relations: ['fromTeam', 'toTeam'],
      order: { transactionDate: 'DESC' },
      take: 100,
    });
    // Older rows have no stored age; the birth day and the sale date give
    // the same answer, since age is a pure function of the game clock.
    const player = await PlayerEntity.findOne({
      where: { id: playerId },
      select: ['id', 'createdDay'],
    });
    const DPY = GAME_SETTINGS.DAYS_PER_YEAR;
    return rows.map((r) => {
      const days =
        r.ageDays ??
        (player ? Math.max(0, currentGameDay(r.transactionDate) - player.createdDay) : null);
      return {
      id: r.id,
      date: r.transactionDate.toISOString(),
      season: r.season,
      price: r.price,
      pwi: r.pwi ?? null,
      pwiDisplay: r.pwi != null ? formatPWI(r.pwi) : null,
      ageYears: days === null ? null : Math.floor(days / DPY),
      ageDays: days === null ? null : days % DPY,
      fromTeam: { id: r.fromTeamId, name: r.fromTeam?.name ?? null },
      toTeam: { id: r.toTeamId, name: r.toTeam?.name ?? null },
    };
    });
  }

  async findMany(
    reqDto: ListPlayerReqDto,
  ): Promise<OffsetPaginatedDto<PlayerResDto | PlayerPublicResDto>> {
    const query = PlayerEntity.createQueryBuilder('player');

    const filters: any = {};
    if (reqDto.teamId) filters.teamId = reqDto.teamId;
    // Legacy RFC 0001 filter, kept so old clients do not 400. Youth rows
    // moved to `youth_player` (1789630000000-SplitYouthPlayers), so
    // ?isYouth=true now matches nothing — use GET /academy/players.
    if (reqDto.isYouth !== undefined) filters.isYouth = reqDto.isYouth;

    if (Object.keys(filters).length > 0) {
      query.where(filters);
    }

    query.orderBy('player.createdAt', 'DESC');

    const [players, metaDto] = await paginate<PlayerEntity>(query, reqDto, {
      skipCount: false,
      takeAll: false,
    });

    const DtoClass = reqDto.detailed ? PlayerResDto : PlayerPublicResDto;
    const [doctorLevels, seasonCards] = await Promise.all([
      this.getDoctorLevels(players.map((player) => player.teamId)),
      this.getSeasonCards(players.map((player) => player.id)),
    ]);

    return new OffsetPaginatedDto(
      players.map((player) =>
        this.mapToResDto(
          player,
          DtoClass as any,
          player.teamId ? (doctorLevels.get(player.teamId) ?? 0) : 0,
          seasonCards.get(player.id),
        ),
      ),
      metaDto,
    );
  }

  async findOne(id: string): Promise<PlayerResDto> {
    assert(id, 'id is required');

    const numericId = parseInt(id, 10);
    if (isNaN(numericId)) {
      throw new NotFoundException('Invalid player ID (expected numeric)');
    }

    const player = await PlayerEntity.findOne({
      where: { id: numericId },
      relations: { team: true },
    });
    if (!player) {
      throw new NotFoundException('Player not found');
    }

    const [doctorLevels, seasonCards] = await Promise.all([
      player.teamId
        ? this.getDoctorLevels([player.teamId])
        : Promise.resolve(new Map<number, number>()),
      this.getSeasonCards([player.id]),
    ]);
    const doctorLevel = player.teamId
      ? (doctorLevels.get(player.teamId) ?? 0)
      : 0;

    return this.mapToResDto(
      player,
      PlayerResDto,
      doctorLevel,
      seasonCards.get(player.id),
    );
  }

  async create(reqDto: CreatePlayerReqDto): Promise<PlayerResDto> {
    if (reqDto.teamId) {
      await this.assertSquadCapacity(reqDto.teamId);
    }

    const [currentSkills, potentialSkills] = this.generateRandomSkills(
      reqDto.isGoalkeeper || false,
    );

    const player = new PlayerEntity({
      name: reqDto.name,
      nationality: reqDto.nationality,
      teamId: reqDto.teamId,
      motherClubId: reqDto.teamId ?? null,
      createdDay: reqDto.createdDay,
      joinedTeamDay: reqDto.teamId ? currentGameDay() : null,
      isGoalkeeper: reqDto.isGoalkeeper,
      currentSkills,
      potentialSkills,
      potentialAbility: reqDto.potentialAbility,
      currentWage: calculatePlayerWageFromSkills(
        currentSkills,
        reqDto.isGoalkeeper || false,
        { isMotherClub: Boolean(reqDto.teamId) },
      ),
    });

    await player.save();

    return this.mapToResDto(player);
  }

  async update(id: number, reqDto: UpdatePlayerReqDto): Promise<PlayerResDto> {
    assert(id, 'id is required');
    const player = await PlayerEntity.findOneByOrFail({ id });

    if (reqDto.name) player.name = reqDto.name;
    if (reqDto.nationality !== undefined)
      player.nationality = reqDto.nationality;
    if (reqDto.teamId !== undefined && reqDto.teamId !== player.teamId) {
      if (reqDto.teamId) {
        await this.assertSquadCapacity(reqDto.teamId);
      }
      player.teamId = reqDto.teamId;
      player.joinedTeamDay = reqDto.teamId ? currentGameDay() : null;
    }
    if (reqDto.createdDay !== undefined) player.createdDay = reqDto.createdDay;
    if (reqDto.isGoalkeeper !== undefined)
      player.isGoalkeeper = reqDto.isGoalkeeper;
    if (reqDto.onTransfer !== undefined) player.onTransfer = reqDto.onTransfer;
    if (reqDto.potentialAbility !== undefined)
      player.potentialAbility = reqDto.potentialAbility;

    await player.save();

    return this.mapToResDto(player);
  }

  /**
   * 2026-11-24: the owning manager sets (or clears) the free-text position
   * label and/or the shirt number of one of their senior players. Only the
   * fields present in the body change; null clears a field.
   */
  async updateOwnerLabels(
    userId: string,
    id: number,
    body: { position?: unknown; shirtNumber?: unknown },
  ): Promise<{ id: number; position: string | null; shirtNumber: number | null }> {
    const player = await PlayerEntity.findOne({
      where: { id },
      relations: { team: true },
    });
    if (!player) throw new NotFoundException('Player not found');
    if (!player.team || player.team.userId !== userId) {
      throw new ForbiddenException('Not a player of your club');
    }
    const patch: Partial<PlayerEntity> = {};
    if (body && 'position' in body) {
      const position = normalizePositionLabel(body.position);
      // Keepers are GK by definition; only outfield players pick one.
      if (player.isGoalkeeper && position !== null) {
        throw new BadRequestException('Goalkeepers are always GK; no position to set');
      }
      patch.position = position;
    }
    if (body && 'shirtNumber' in body) {
      const shirtNumber = normalizeShirtNumber(body.shirtNumber);
      if (shirtNumber !== null) {
        const taken = await PlayerEntity.findOne({
          where: { teamId: player.teamId!, shirtNumber },
          select: ['id', 'name'],
        });
        if (taken && taken.id !== id) {
          throw new BadRequestException(
            `Shirt number ${shirtNumber} is already worn by ${taken.name}`,
          );
        }
      }
      patch.shirtNumber = shirtNumber;
    }
    if (Object.keys(patch).length > 0) {
      try {
        await PlayerEntity.update({ id }, patch);
      } catch (err) {
        // Unique index race: someone took the number between check and write.
        if ((err as { code?: string })?.code === '23505') {
          throw new BadRequestException('That shirt number is already taken');
        }
        throw err;
      }
      Object.assign(player, patch);
    }
    return {
      id,
      position: player.position ?? null,
      shirtNumber: player.shirtNumber ?? null,
    };
  }

  /**
   * Owner-only release: detaches a senior player from the club, soft-deletes
   * the row so active views/searches no longer expose him (Option A), and
   * strips stale references from the club's senior tactics presets while
   * keeping historical match/transfer/leaderboard rows intact.
   */
  async release(
    userId: string,
    id: number,
  ): Promise<{ id: number; released: boolean }> {
    const player = await PlayerEntity.findOne({
      where: { id },
      relations: { team: true },
    });
    if (!player) throw new NotFoundException('Player not found');
    if (!player.team || player.team.userId !== userId) {
      throw new ForbiddenException('Not a player of your club');
    }
    if (player.onTransfer) {
      throw new BadRequestException(
        'Cannot release a player while listed on the transfer market',
      );
    }
    const formerTeamId = player.teamId;
    await PlayerEntity.update(
      { id },
      {
        teamId: null,
        shirtNumber: null,
        joinedTeamDay: null,
        onTransfer: false,
      },
    );
    await PlayerEntity.getRepository().softDelete({ id });

    if (formerTeamId) {
      await this.stripPlayerFromPresets(formerTeamId, id, false);
    }

    return { id, released: true };
  }

  private async stripPlayerFromPresets(
    teamId: number,
    playerId: number,
    isYouth: boolean,
  ): Promise<void> {
    const presets = await TacticsPresetEntity.find({
      where: { teamId, isYouth },
    });
    for (const preset of presets) {
      let changed = false;
      if (preset.lineupV2) {
        const nextLineup: Record<string, number> = {};
        for (const [slot, pid] of Object.entries(preset.lineupV2)) {
          if (pid === playerId) {
            changed = true;
          } else {
            nextLineup[slot] = pid;
          }
        }
        if (changed) preset.lineupV2 = nextLineup;
      }
      if (preset.substitutionsV2?.length) {
        const nextSubs = preset.substitutionsV2.filter(
          (s) => s.out !== playerId && s.in !== playerId,
        );
        if (nextSubs.length !== preset.substitutionsV2.length) {
          preset.substitutionsV2 = nextSubs.length > 0 ? nextSubs : undefined;
          changed = true;
        }
      }
      if (Array.isArray(preset.instructions?.moves)) {
        const nextMoves = preset.instructions.moves.filter(
          (m: { player?: number }) => m.player !== playerId,
        );
        if (nextMoves.length !== preset.instructions.moves.length) {
          preset.instructions = { ...preset.instructions, moves: nextMoves };
          changed = true;
        }
      }
      if (preset.freeKickTakerId === playerId) {
        preset.freeKickTakerId = null;
        changed = true;
      }
      if (preset.penaltyTakerId === playerId) {
        preset.penaltyTakerId = null;
        changed = true;
      }
      if (changed) {
        await preset.save();
      }
    }
  }

  async delete(id: number): Promise<void> {
    assert(id, 'id is required');
    const player = await PlayerEntity.findOneByOrFail({ id });
    await player.softRemove();
  }

  async generateRandom(
    count: number = 1,
    teamId?: number,
    nationality?: string,
  ): Promise<PlayerResDto[]> {
    if (teamId) {
      await this.assertSquadCapacity(teamId, count);
    }

    const players: PlayerResDto[] = [];

    for (let i = 0; i < count; i++) {
      // Currently China-only: default to 'CN' unless explicitly specified.
      const playerCountry = nationality || 'CN';
      const generatedName = getRandomNameByNationality(playerCountry);
      const isGoalkeeper = Math.random() < 0.1; // 10% chance to be a GK

      const [currentSkills, potentialSkills] =
        this.generateRandomSkills(isGoalkeeper);
      const potentialAbility = calculatePotentialAbility(
        potentialSkills,
        isGoalkeeper,
      );

      const player = new PlayerEntity({
        name: generatedName.fullName,
        latinName: generatedName.latinName,
        nationality: playerCountry,
        country: playerCountry,
        teamId: teamId || null,
        motherClubId: teamId || null,
        joinedTeamDay: teamId ? currentGameDay() : null,
        isGoalkeeper,
        currentSkills,
        potentialSkills,
        potentialAbility,
        form: rollInitialCondition(),
        stamina: rollInitialCondition(),
        currentWage: calculatePlayerWageFromSkills(
          currentSkills,
          isGoalkeeper,
          { isMotherClub: Boolean(teamId) },
        ),
      });

      await player.save();
      players.push(this.mapToResDto(player));
    }

    return players;
  }

  /** Reject any roster-ingress path that would exceed the senior cap. */
  private async assertSquadCapacity(
    teamId: number,
    incoming: number = 1,
  ): Promise<void> {
    const current = await PlayerEntity.count({
      where: { teamId, isYouth: false },
    });
    if (current + incoming > MAX_SENIOR_SQUAD_SIZE) {
      throw new BadRequestException(
        `Squad is full (max ${MAX_SENIOR_SQUAD_SIZE} senior players)`,
      );
    }
  }

  private generateRandomSkills(
    isGoalkeeper: boolean,
  ): [PlayerSkills, PlayerSkills] {
    const rand = (min: number, max: number) =>
      Number((Math.random() * (max - min) + min).toFixed(2));

    // Helper to create attribute sets for each category
    const createPhysical = () => ({
      pace: rand(isGoalkeeper ? 5 : 10, 20),
      strength: rand(5, 20),
    });

    const createTechnicalGK = () => ({
      reflexes: rand(10, 20),
      handling: rand(10, 20),
      aerial: rand(5, 18),
      positioning: rand(10, 20),
    });

    const createTechnicalOutfield = () => ({
      finishing: rand(5, 20),
      passing: rand(5, 20),
      dribbling: rand(5, 20),
      defending: rand(5, 20),
    });

    const createMental = () => ({
      vision: rand(5, 20),
      positioning: rand(5, 20),
      awareness: rand(5, 20),
      composure: rand(5, 20),
      aggression: rand(5, 20),
    });

    const currentPhysical = createPhysical();
    const currentTechnical = isGoalkeeper
      ? createTechnicalGK()
      : createTechnicalOutfield();
    const currentMental = createMental();

    // Potential values start as a copy of current then possibly increase
    const potentialPhysical = { ...currentPhysical };
    const potentialTechnical = { ...currentTechnical };
    const potentialMental = { ...currentMental };

    // Randomly increase potential values
    (
      Object.keys(potentialPhysical) as Array<keyof typeof potentialPhysical>
    ).forEach((key) => {
      potentialPhysical[key] = Math.max(
        potentialPhysical[key],
        currentPhysical[key] + rand(0, 5),
      );
    });

    const pTech = potentialTechnical as Record<string, number>;
    const cTech = currentTechnical as Record<string, number>;
    Object.keys(pTech).forEach((key) => {
      pTech[key] = Math.max(pTech[key], cTech[key] + rand(0, 5));
    });

    (
      Object.keys(potentialMental) as Array<keyof typeof potentialMental>
    ).forEach((key) => {
      potentialMental[key] = Math.max(
        potentialMental[key],
        currentMental[key] + rand(0, 5),
      );
    });

    const currentSkills: PlayerSkills = {
      physical: currentPhysical,
      technical: currentTechnical,
      mental: currentMental,
      setPieces: { freeKicks: 10, penalties: 10 },
    };

    const potentialSkills: PlayerSkills = {
      physical: potentialPhysical,
      technical: potentialTechnical,
      mental: potentialMental,
      setPieces: { freeKicks: 10, penalties: 10 },
    };

    return [currentSkills, potentialSkills];
  }

  /**
   * Batch-resolve the active team doctor level for every team represented in a
   * page of players. The level is needed to turn `currentInjuryValue` into the
   * same recovery estimate the medical room shows.
   */
  private async getDoctorLevels(
    teamIds: Array<number | null | undefined>,
  ): Promise<Map<number, number>> {
    const uniqueTeamIds = [
      ...new Set(teamIds.filter((teamId): teamId is number => teamId != null)),
    ];
    if (uniqueTeamIds.length === 0) return new Map();

    const doctors = await StaffEntity.find({
      where: {
        teamId: In(uniqueTeamIds),
        role: StaffRole.TEAM_DOCTOR,
        isActive: true,
      },
    });

    return new Map(
      doctors.map((doctor) => [doctor.teamId, Number(doctor.level)]),
    );
  }

  /**
   * Batch-resolve current-season yellow/red card totals for a set of players
   * across all competitions (league + cup).
   */
  private async getSeasonCards(
    playerIds: number[],
  ): Promise<Map<number, { yellowCards: number; redCards: number }>> {
    const uniqueIds = [...new Set(playerIds.filter((id) => Number.isFinite(id)))];
    if (uniqueIds.length === 0 || !this.gameState) return new Map();

    const season = this.gameState.getCurrentSeasonWeek().season;
    const rows = await PlayerCompetitionStatsEntity.find({
      where: {
        playerId: In(uniqueIds),
        season,
      },
      select: ['playerId', 'yellowCards', 'redCards'],
    });

    const totals = new Map<number, { yellowCards: number; redCards: number }>();
    for (const row of rows) {
      const prev = totals.get(row.playerId) ?? { yellowCards: 0, redCards: 0 };
      prev.yellowCards += row.yellowCards ?? 0;
      prev.redCards += row.redCards ?? 0;
      totals.set(row.playerId, prev);
    }
    return totals;
  }

  private mapToResDto(
    player: PlayerEntity,
    DtoClass: any = PlayerResDto,
    doctorLevel = 0,
    seasonCards?: { yellowCards: number; redCards: number },
  ): any {
    const [years, days] = player.getExactAge();
    const pwiResult = calculatePlayerPWI(player);
    const exactAge = years + days / GAME_SETTINGS.DAYS_PER_YEAR;
    const joinedTeamDay = resolvePlayerJoinedTeamDay(player);
    const joinedAt =
      joinedTeamDay !== null ? gameDayToDate(joinedTeamDay) : null;
    const daysAtClub =
      joinedTeamDay !== null ? Math.max(0, currentGameDay() - joinedTeamDay) : null;
    const estimatedRecoveryDays =
      player.currentInjuryValue > 0
        ? estimateRecoveryDays(
            player.currentInjuryValue,
            exactAge,
            doctorLevel,
          )
        : undefined;

    return plainToInstance(DtoClass, {
      id: player.id,
      teamId: player.teamId,
      motherClubId: player.motherClubId ?? null,
      isMotherClub: Boolean(
        player.motherClubId &&
          player.teamId &&
          player.motherClubId === player.teamId,
      ),
      joinedTeamDay,
      joinedAt,
      daysAtClub,
      teamName: player.team?.name ?? null,
      name: player.name,
      latinName: player.latinName ?? null,
      nationality: player.nationality,
      country: player.country || player.nationality || 'CN',
      createdDay: player.createdDay,
      isYouth: player.isYouth,
      age: years,
      ageDays: days,
      isGoalkeeper: player.isGoalkeeper,
      position: player.position ?? null,
      shirtNumber: player.shirtNumber ?? null,
      overall: pwiResult.pwi,
      pwi: pwiResult.pwi,
      pwiDisplay: formatPWI(pwiResult.pwi),
      onTransfer: player.onTransfer,
      // Legacy v1 specialty — kept for the migration window. New
      // callers should read `coreSpecialty` + `coreSpecialtyTier`
      // instead. The P7 migration script overwrites `specialty`
      // with the v2 code (matching `coreSpecialty`).
      specialty: player.specialty,
      // v2 — primary path.
      coreSpecialty: player.coreSpecialty ?? null,
      coreSpecialtyTier: player.coreSpecialtyTier ?? 'SILVER',
      currentSkills: player.currentSkills,
      potentialSkills: player.potentialSkills,
      potentialAbility: player.potentialAbility,
      // 0-20, same scale and labels as skills. Hidden while a youth
      // player's ceiling is still fogged.
      potentialLevel: player.potentialRevealed
        ? derivePotentialLevel(player.potentialSkills)
        : null,
      experience: player.experience,
      form: player.form,
      stamina: player.stamina,
      currentInjuryValue: player.currentInjuryValue ?? 0,
      injuryType: player.injuryType ?? null,
      injuryState: player.injuryState ?? null,
      injuredAt: player.injuredAt ?? null,
      estimatedRecoveryDays,
      yellowCards: seasonCards?.yellowCards ?? 0,
      redCards: seasonCards?.redCards ?? 0,
      activeYellowCards: player.activeYellowCards ?? 0,
      suspendedMatches: player.suspendedMatches ?? 0,
      currentWage: player.currentWage,
      createdAt: player.createdAt,
      updatedAt: player.updatedAt,
    });
  }
}
