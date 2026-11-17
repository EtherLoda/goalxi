import { Injectable, BadRequestException, NotFoundException, ForbiddenException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import {
  AcademyHallOfFameEntity,
  DEFAULT_TIER_DISTRIBUTION,
  GAME_SETTINGS,
  MatchEntity,
  PlayerEntity,
  YouthPlayerEntity,
  SCOUT_ABILITY_CHANCE,
  SCOUT_ABILITY_POOL,
  SCOUT_GOALKEEPER_CHANCE,
  SCOUT_IMPACT_COEFFICIENTS,
  SCOUT_OUTFIELD_POSITIONS,
  SCOUT_POSITION_SKILL_IMPACT,
  TeamAcademyEntity,
  TeamEntity,
  Uuid,
  YOUTH_DRAW_CAP,
  YOUTH_INTAKE_MAX,
  YOUTH_INTAKE_SIZE,
  YouthFixtureRequestEntity,
  YouthOfferEntity,
  YouthOfferStatus,
  YouthTrainingLogEntity,
  YOUTH_SLOT_COUNT,
  YOUTH_PHYSICAL_KEYS,
  YOUTH_SELL_ON_PCT,
  YOUTH_PROMOTION_DEFAULT_WAGE,
  YouthPromiseEntity,
  YouthPromiseStatus,
  YouthPromiseType,
  PROMISE_DEFAULT_APPS,
  PROMISE_MIN_APPS,
  intakeBoomSize,
  promisePercent,
  ratingFromPoints,
  sellOnExpirySeason,
  calculatePlayerPWI,
  currentGameDay,
  currentSeasonWeek,
  derivePotentialTier,
  endOfCurrentWeek,
  generateScoutCandidate,
  getSkillLevel,
  resolveGameStart,
  fogAwareness,
  fogKnown,
  normalizeYouthFog,
  pickFogTarget,
  revealSkill,
  skillInterval,
  youthReadiness,
} from '@goalxi/database';
import { getRandomNameByNationality } from '../../constants/name-database';
import { calculatePotentialAbility } from '../../utils/player-generator';

/** Weekly attention budget (blueprint 6.1). */
const OBSERVATION_POINTS_PER_WEEK = 3;
const OBSERVE_COST = 1;
const REVIEW_COST = 2;

/**
 * Founding XI (2026-11-17): one keeper, ten outfield, spread over the
 * pitch so the first training week has a sensible lineup.
 */
const STARTER_SQUAD_LAYOUT = [
  'GK', 'CB', 'CB', 'LB', 'RB', 'DM', 'CM', 'CM', 'AM', 'ST', 'ST',
];
/** Ordinary quality: the scouts find mean-12 ceilings, the founding eleven get 8. */
const STARTER_SQUAD_GAUSSIAN_MEAN = 8;
const STARTER_SQUAD_GAUSSIAN_STDDEV = 1.8;

const OUTFIELD_KEYS = [
  'pace', 'strength', 'finishing', 'passing', 'dribbling',
  'defending', 'positioning', 'composure', 'freeKicks', 'penalties',
];
const GK_KEYS = [
  'reflexes', 'handling', 'aerial', 'pace', 'strength',
  'positioning', 'composure', 'freeKicks', 'penalties',
];

export interface AcademySkillDto {
  key: string;
  /** 0 = unknown, 1 = +/-4, 2 = +/-2, 3 = exact. */
  awareness: number;
  min: number;
  max: number;
  /** Present only at awareness 3, so the client cannot leak a hidden number. */
  value: number | null;
}

export interface AcademyPlayerDto {
  id: number;
  name: string;
  age: number;
  position: string | null;
  isGoalkeeper: boolean;
  overall: number;
  /** null while the potential tier is still under fog. */
  potentialTier: string | null;
  potentialKnown: boolean;
  readiness: { score: number; band: 'blocked' | 'caution' | 'ready' };
  slotIndex: number | null;
  awareness: number;
  skills: AcademySkillDto[];
  lastTraining: {
    season: number;
    week: number;
    skillKey: string | null;
    tp: number;
  } | null;
}

@Injectable()
export class AcademyService {
  private readonly gameStart: Date;

  constructor(
    @InjectRepository(TeamAcademyEntity)
    private readonly academyRepo: Repository<TeamAcademyEntity>,
    @InjectRepository(PlayerEntity)
    private readonly playerRepo: Repository<PlayerEntity>,
    @InjectRepository(YouthPlayerEntity)
    private readonly youthRepo: Repository<YouthPlayerEntity>,
    @InjectRepository(TeamEntity)
    private readonly teamRepo: Repository<TeamEntity>,
    @InjectRepository(YouthTrainingLogEntity)
    private readonly logRepo: Repository<YouthTrainingLogEntity>,
    @InjectRepository(YouthFixtureRequestEntity)
    private readonly requestRepo: Repository<YouthFixtureRequestEntity>,
    @InjectRepository(MatchEntity)
    private readonly matchRepo: Repository<MatchEntity>,
    @InjectRepository(YouthOfferEntity)
    private readonly offerRepo: Repository<YouthOfferEntity>,
    @InjectRepository(YouthPromiseEntity)
    private readonly promiseRepo: Repository<YouthPromiseEntity>,
    @InjectRepository(AcademyHallOfFameEntity)
    private readonly hallRepo: Repository<AcademyHallOfFameEntity>,
  ) {
    this.gameStart = resolveGameStart(process.env.GAME_START_DATE);
  }

  private seasonWeek() {
    return currentSeasonWeek(new Date(), this.gameStart);
  }

  private async ownedTeam(userId: Uuid): Promise<TeamEntity> {
    const team = await this.teamRepo.findOneBy({ userId });
    if (!team) throw new ForbiddenException('You do not own a team');
    return team;
  }

  /**
   * Founding is explicit (2026-11-17): a manager with a new club has no
   * academy until they open the page and press the button. Founding also
   * seeds an ordinary eleven so the first week is playable.
   */
  async found(userId: Uuid) {
    const team = await this.ownedTeam(userId);
    const existing = await this.findAcademy(team);
    if (!existing) {
      const academy = await this.createAcademy(team);
      await this.seedStarterSquad(team, academy);
    }
    return this.overview(userId);
  }

  private findAcademy(team: TeamEntity): Promise<TeamAcademyEntity | null> {
    return this.academyRepo.findOneBy({ teamId: team.id });
  }

  /** Rename the academy. A blank name falls back to the club name. */
  async rename(userId: Uuid, name: string) {
    const team = await this.ownedTeam(userId);
    const academy = await this.requireAcademy(team);
    const trimmed = (name ?? '').trim().slice(0, 80);
    academy.name = trimmed.length ? trimmed : null;
    await this.academyRepo.save(academy);
    return { name: academy.name ?? team.name + ' Academy' };
  }

  /**
   * Every mutating endpoint needs an academy that already exists; throwing
   * here keeps a half-open academy (no roster, no coach) from being used.
   */
  private async requireAcademy(team: TeamEntity): Promise<TeamAcademyEntity> {
    const academy = await this.findAcademy(team);
    if (!academy) {
      throw new BadRequestException('Academy has not been founded yet');
    }
    return academy;
  }

  private async createAcademy(team: TeamEntity): Promise<TeamAcademyEntity> {
    const rating =
      team.eloRating >= 1600 ? 4 : team.eloRating >= 1450 ? 3 : team.eloRating >= 1300 ? 2 : 1;
    const capacity = rating >= 5 ? 20 : rating >= 4 ? 18 : 16;
    const { season, week } = this.seasonWeek();
    const created = this.academyRepo.create({
      teamId: team.id,
      name: (team.name + ' Academy').slice(0, 80),
      rating,
      ratingPoints: rating * 100,
      capacity,
      facilityLevel: 1,
      coachStaffId: null,
      foundedWeek: season * 100 + week,
      seasonIntakeBonus: 0,
      slotPlayerIds: [],
    });
    return this.academyRepo.save(created);
  }

  /**
   * Founding XI: one keeper and ten outfield players, all 15-16 and
   * deliberately ordinary (mean potential 8, not the 12 a scout finds).
   * They are academy players, not signings, so they never touch an offer.
   */
  private async seedStarterSquad(
    team: TeamEntity,
    academy: TeamAcademyEntity,
  ): Promise<void> {
    const players = STARTER_SQUAD_LAYOUT.map((position) => {
      const player = this.buildCandidateOnce(team, {
        position,
        gaussianMean: STARTER_SQUAD_GAUSSIAN_MEAN,
        gaussianStdDev: STARTER_SQUAD_GAUSSIAN_STDDEV,
      });
      player.academyId = academy.id;
      return player;
    });
    await this.youthRepo.save(players);
  }

  async overview(userId: Uuid) {
    const team = await this.ownedTeam(userId);
    const { season, week } = this.seasonWeek();
    const academy = await this.findAcademy(team);
    if (!academy) {
      return {
        academy: null,
        season,
        week,
        counts: { total: 0, ready: 0, caution: 0, blocked: 0, trainedThisWeek: 0 },
        thisWeek: { played: false, request: null, incoming: [] },
      };
    }
    const players = await this.youthRepo.find({
      where: { academyId: academy.id },
    });
    const logs = await this.logRepo.find({
      where: { season, week, teamId: team.id },
    });
    const bench = await this.seniorMedians(team.id);
    const ready = players.filter((p) => this.readinessOf(p, bench).band === 'ready').length;
    const caution = players.filter((p) => this.readinessOf(p, bench).band === 'caution').length;
    const request = await this.requestRepo.findOneBy({
      season,
      week,
      fromTeamId: team.id,
    });
    const incoming = await this.requestRepo.find({
      where: { season, week, toTeamId: team.id, status: 'open' },
    });
    const played = await this.matchRepo.exists({
      where: { season, week, isYouth: true, homeTeamId: team.id },
    });
    const coach = academy.coachStaffId
      ? await this.coachSummary(academy.coachStaffId)
      : null;

    return {
      academy: {
        id: academy.id,
        name: academy.name ?? team.name + ' Academy',
        rating: academy.rating,
        ratingPoints: academy.ratingPoints,
        capacity: academy.capacity,
        facilityLevel: academy.facilityLevel,
        intakeBoom: academy.seasonIntakeBonus > 0,
        season: {
          promotions: academy.seasonPromotions,
          starterApps: academy.seasonStarterApps,
          wins: academy.seasonYouthWins,
          breaches: academy.seasonBreaches,
        },
        coach,
        availableCoaches: await this.availableCoaches(team.id),
        observationPoints: this.observationPoints(academy),
        slots: academy.slotPlayerIds ?? [],
        foundedWeek: academy.foundedWeek,
      },
      season,
      week,
      counts: {
        total: players.length,
        ready,
        caution,
        blocked: players.length - ready - caution,
        trainedThisWeek: logs.filter((row) => row.tpGranted > 0).length,
      },
      thisWeek: {
        played,
        request: request ? this.requestDto(request) : null,
        incoming: await Promise.all(incoming.map((row) => this.requestDto(row))),
      },
    };
  }

  async roster(userId: Uuid): Promise<AcademyPlayerDto[]> {
    const team = await this.ownedTeam(userId);
    const academy = await this.requireAcademy(team);
    const players = await this.youthRepo.find({
      where: { academyId: academy.id },
      order: { id: 'ASC' },
    });
    const { season, week } = this.seasonWeek();
    const logs = players.length
      ? await this.logRepo.find({
          where: { season, week, playerId: In(players.map((p) => p.id)) },
        })
      : [];
    const logByPlayer = new Map(logs.map((row) => [row.playerId, row]));
    const slots = academy.slotPlayerIds ?? [];
    const bench = await this.seniorMedians(team.id);
    return players.map((player) =>
      this.playerDto(player, slots.indexOf(player.id), logByPlayer.get(player.id), bench),
    );
  }

  async playerDetail(userId: Uuid, playerId: number) {
    const team = await this.ownedTeam(userId);
    const academy = await this.requireAcademy(team);
    const player = await this.requireYouth(team, playerId);
    const { season, week } = this.seasonWeek();
    const history = await this.logRepo.find({
      where: { playerId: player.id },
      order: { season: 'DESC', week: 'DESC' },
      take: 8,
    });
    const slots = academy.slotPlayerIds ?? [];
    const bench = await this.seniorMedians(team.id);
    return {
      ...this.playerDto(player, slots.indexOf(player.id), history[0], bench),
      season,
      week,
      history: history.map((row) => ({
        season: row.season,
        week: row.week,
        skillKey: row.skillKey,
        tp: row.tpGranted,
        exposureMinutes: row.exposureMinutes,
        breakdown: row.breakdown,
      })),
    };
  }

  async setSlots(userId: Uuid, playerIds: number[]) {
    const team = await this.ownedTeam(userId);
    const academy = await this.requireAcademy(team);
    const unique = [...new Set(playerIds)];
    if (unique.length > YOUTH_SLOT_COUNT) {
      throw new BadRequestException(
        'At most ' + YOUTH_SLOT_COUNT + ' players can hold a training slot',
      );
    }
    if (unique.length > 0) {
      const owned = await this.youthRepo.count({
        where: { id: In(unique), academyId: academy.id },
      });
      if (owned !== unique.length) {
        throw new BadRequestException('A slot player must be a youth player of your club');
      }
    }
    academy.slotPlayerIds = unique;
    await this.academyRepo.save(academy);
    return { slots: unique };
  }

  async fixtures(userId: Uuid) {
    const team = await this.ownedTeam(userId);
    await this.requireAcademy(team);
    const { season, week } = this.seasonWeek();
    const request = await this.requestRepo.findOneBy({
      season,
      week,
      fromTeamId: team.id,
    });
    const recent = await this.matchRepo.find({
      where: { isYouth: true, homeTeamId: team.id },
      order: { scheduledAt: 'DESC' },
      take: 5,
    });
    const opponents = await this.teamSummaries(
      recent.map((match) => match.awayTeamId),
    );
    return {
      season,
      week,
      request: request ? this.requestDto(request) : null,
      incoming: await Promise.all(
        (
          await this.requestRepo.find({
            where: { season, week, toTeamId: team.id, status: 'open' },
          })
        ).map((row) => this.requestDto(row)),
      ),
      recent: recent.map((match) => ({
        id: match.id,
        season: match.season,
        week: match.week,
        kind: match.youthKind,
        opponent: opponents.get(match.awayTeamId) ?? null,
        homeScore: match.homeScore,
        awayScore: match.awayScore,
      })),
    };
  }

  async createRequest(
    userId: Uuid,
    kind: 'pool' | 'invite',
    toTeamId?: string,
  ) {
    const team = await this.ownedTeam(userId);
    await this.requireAcademy(team);
    const { season, week } = this.seasonWeek();
    const played = await this.matchRepo.exists({
      where: { season, week, isYouth: true, homeTeamId: team.id },
    });
    if (played) throw new BadRequestException('Your academy already played this week');
    if (kind === 'invite') {
      if (!toTeamId) throw new BadRequestException('An invite needs a target team');
      if (toTeamId === team.id) throw new BadRequestException('You cannot invite yourself');
      // `team.id` is a branded Uuid; the body arrives as a plain string.
      const targetId = toTeamId as Uuid;
      const target = await this.teamRepo.findOneBy({ id: targetId });
      if (!target) throw new NotFoundException('Team not found');
      const targetAcademy = await this.academyRepo.findOneBy({ teamId: targetId });
      if (!targetAcademy) {
        throw new BadRequestException('That club has no academy');
      }
    }
    const existing = await this.requestRepo.findOneBy({ season, week, fromTeamId: team.id });
    if (existing) throw new BadRequestException('You already have a request this week');
    const created = this.requestRepo.create({
      season,
      week,
      fromTeamId: team.id,
      toTeamId: kind === 'invite' ? (toTeamId as Uuid) : null,
      kind,
      status: kind === 'invite' ? 'open' : 'open',
    });
    const saved = await this.requestRepo.save(created);
    return this.requestDto(saved);
  }

  async acceptRequest(userId: Uuid, id: string) {
    const team = await this.ownedTeam(userId);
    const request = await this.requestRepo.findOneBy({ id });
    if (!request) throw new NotFoundException('Request not found');
    if (request.toTeamId !== team.id) throw new ForbiddenException('Not your invite');
    if (request.status !== 'open') throw new BadRequestException('Request already resolved');
    const { season, week } = this.seasonWeek();
    if (request.season !== season || request.week !== week) {
      throw new BadRequestException('That invite has expired');
    }
    const mine = await this.requestRepo.findOneBy({ season, week, fromTeamId: team.id });
    if (mine) throw new BadRequestException('You already have a request this week');
    request.status = 'accepted';
    await this.requestRepo.save(request);
    return this.requestDto(request);
  }

  async declineRequest(userId: Uuid, id: string) {
    const team = await this.ownedTeam(userId);
    const request = await this.requestRepo.findOneBy({ id });
    if (!request) throw new NotFoundException('Request not found');
    if (request.toTeamId !== team.id) throw new ForbiddenException('Not your invite');
    request.status = 'declined';
    await this.requestRepo.save(request);
    return { success: true };
  }

  async cancelRequest(userId: Uuid, id: string) {
    const team = await this.ownedTeam(userId);
    const request = await this.requestRepo.findOneBy({ id });
    if (!request) throw new NotFoundException('Request not found');
    if (request.fromTeamId !== team.id) throw new ForbiddenException('Not your request');
    if (request.status !== 'open') throw new BadRequestException('Request already resolved');
    await this.requestRepo.remove(request);
    return { success: true };
  }

  /**
   * D7: no reveal gate, no fee. The only requirement is that the
   * player is a youth of this club; the manager may promote him at any
   * point, even on zero training.
   */
  async promote(userId: Uuid, playerId: number) {
    const team = await this.ownedTeam(userId);
    const academy = await this.requireAcademy(team);
    const youth = await this.requireYouth(team, playerId);
    const { season, week } = this.seasonWeek();
    // The youth row becomes a senior row: same id, new table, senior shape.
    const senior = this.playerRepo.create({
      teamId: team.id,
      name: youth.name,
      nationality: youth.nationality ?? team.nationality ?? null,
      createdDay: youth.createdDay,
      isYouth: false,
      isGoalkeeper: youth.isGoalkeeper,
      position: youth.position ?? null,
      currentSkills: youth.currentSkills,
      potentialSkills: youth.potentialSkills,
      potentialAbility: youth.potentialAbility,
      coreSpecialty: youth.coreSpecialty ?? null,
      coreSpecialtyTier: (youth.coreSpecialtyTier ?? null) as PlayerEntity['coreSpecialtyTier'],
      currentWage: YOUTH_PROMOTION_DEFAULT_WAGE,
      revealLevel: 0,
      revealedSkills: [],
      potentialRevealed: true,
      youthFog: {},
      academyProduct: true,
    });
    // M3 sell-on: the academy keeps a slice of his next fee for three seasons.
    senior.sellOnTeamId = team.id;
    senior.sellOnPct = YOUTH_SELL_ON_PCT;
    senior.sellOnExpiresSeason = sellOnExpirySeason(season);
    await this.playerRepo.save(senior);
    await this.resolvePromotionPromise(team, youth, season, week);
    await this.recordHallOfFame(team, senior, season);
    await this.youthRepo.delete({ id: youth.id });
    await this.dropFromSlots(team.id, [youth.id]);
    academy.seasonPromotions += 1;
    await this.academyRepo.save(academy);
    return { id: senior.id, isYouth: false };
  }

  /** Induct a graduate into the club's hall of fame (idempotent). */
  private async recordHallOfFame(
    team: TeamEntity,
    player: PlayerEntity,
    season: number,
  ) {
    const existing = await this.hallRepo.findOneBy({
      teamId: team.id,
      playerId: player.id,
    });
    if (existing) return;
    await this.hallRepo.save(
      this.hallRepo.create({
        teamId: team.id,
        playerId: player.id,
        playerName: player.name,
        position: player.position ?? null,
        promotedSeason: season,
        debutDay: player.academyDebutDay ?? null,
        appearances: player.careerStats?.club?.matches ?? 0,
        goals: player.careerStats?.club?.goals ?? 0,
      }),
    );
  }

  /** Fulfil an open promotion promise, if the club made one. */
  private async resolvePromotionPromise(
    team: TeamEntity,
    player: YouthPlayerEntity,
    season: number,
    week: number,
  ) {
    const promise = await this.promiseRepo.findOneBy({
      teamId: team.id,
      playerId: player.id,
      status: YouthPromiseStatus.OPEN,
      type: YouthPromiseType.PROMOTION,
    });
    if (!promise) return;
    promise.status = YouthPromiseStatus.FULFILLED;
    promise.progress = 1;
    promise.resolvedWeek = week;
    promise.season = season;
    await this.promiseRepo.save(promise);
  }

  /** Promises made to academy players, newest first. */
  async promises(userId: Uuid) {
    const team = await this.ownedTeam(userId);
    const rows = await this.promiseRepo.find({
      where: { teamId: team.id },
      order: { createdAt: 'DESC' },
      take: 60,
    });
    const players = rows.length
      ? await this.youthRepo.find({
          where: { id: In([...new Set(rows.map((r) => r.playerId))]) },
        })
      : [];
    const byId = new Map(players.map((player) => [player.id, player]));
    return rows.map((row) => this.promiseDto(row, byId.get(row.playerId)));
  }

  /**
   * Make one promise to one youth. Only one may be open at a time, which
   * is enforced by a partial unique index as well as this check.
   */
  async createPromise(
    userId: Uuid,
    playerId: number,
    type: string,
    target?: number,
  ) {
    const team = await this.ownedTeam(userId);
    await this.requireAcademy(team);
    const player = await this.requireYouth(team, playerId);
    if (type !== YouthPromiseType.APPEARANCES && type !== YouthPromiseType.PROMOTION) {
      throw new BadRequestException("type must be 'appearances' or 'promotion'");
    }
    const open = await this.promiseRepo.findOneBy({
      playerId: player.id,
      status: YouthPromiseStatus.OPEN,
    });
    if (open) throw new BadRequestException('A promise is already open for this player');
    const { season, week } = this.seasonWeek();
    const requested =
      type === YouthPromiseType.PROMOTION
        ? 1
        : Math.round(Number(target ?? PROMISE_DEFAULT_APPS));
    const resolvedTarget = Math.max(
      type === YouthPromiseType.PROMOTION ? 1 : PROMISE_MIN_APPS,
      Math.min(40, Number.isFinite(requested) ? requested : PROMISE_DEFAULT_APPS),
    );
    const saved = await this.promiseRepo.save(
      this.promiseRepo.create({
        teamId: team.id,
        playerId: player.id,
        season,
        type: type as YouthPromiseType,
        target: resolvedTarget,
        progress: 0,
        status: YouthPromiseStatus.OPEN,
        madeWeek: week,
        playerName: player.name,
      }),
    );
    return this.promiseDto(saved, player);
  }

  /** Withdraw an open promise. No rating penalty — nothing was broken yet. */
  async cancelPromise(userId: Uuid, id: string) {
    const team = await this.ownedTeam(userId);
    const promise = await this.promiseRepo.findOneBy({ id, teamId: team.id });
    if (!promise) throw new NotFoundException('Promise not found');
    if (promise.status !== YouthPromiseStatus.OPEN) {
      throw new BadRequestException('Promise is already resolved');
    }
    const { week } = this.seasonWeek();
    promise.status = YouthPromiseStatus.CANCELLED;
    promise.resolvedWeek = week;
    await this.promiseRepo.save(promise);
    return { id: promise.id, status: promise.status };
  }

  /** Graduates inducted by this club, newest crop first. */
  async hallOfFame(userId: Uuid) {
    const team = await this.ownedTeam(userId);
    const rows = await this.hallRepo.find({
      where: { teamId: team.id },
      order: { promotedSeason: 'DESC', createdAt: 'DESC' },
      take: 50,
    });
    return rows.map((row) => ({
      id: row.id,
      playerId: row.playerId,
      name: row.playerName,
      position: row.position,
      promotedSeason: row.promotedSeason,
      debutDay: row.debutDay,
      appearances: row.appearances,
      goals: row.goals,
    }));
  }

  private promiseDto(row: YouthPromiseEntity, player?: YouthPlayerEntity | null) {
    const view = {
      type: row.type === YouthPromiseType.PROMOTION ? ('promotion' as const) : ('appearances' as const),
      target: row.target,
      progress: row.progress,
      status: row.status as 'open' | 'fulfilled' | 'broken' | 'cancelled',
    };
    return {
      id: row.id,
      playerId: row.playerId,
      playerName: player?.name ?? row.playerName,
      playerPosition: player?.position ?? null,
      season: row.season,
      madeWeek: row.madeWeek,
      resolvedWeek: row.resolvedWeek ?? null,
      percent: promisePercent(view),
      ...view,
    };
  }

  /**
   * D12: releasing a youth is free (no fee, no severance). The row lives
   * in its own table, so he simply leaves the academy.
   */
  async release(userId: Uuid, playerId: number) {
    const team = await this.ownedTeam(userId);
    const academy = await this.requireAcademy(team);
    const player = await this.requireYouth(team, playerId);
    await this.youthRepo.delete({ id: player.id });
    await this.dropFromSlots(team.id, [player.id]);
    academy.slotPlayerIds = (academy.slotPlayerIds ?? []).filter(
      (id) => id !== player.id,
    );
    await this.academyRepo.save(academy);
    return { id: player.id, released: true };
  }

  /**
   * Intake + extra draws. Candidates are materialised as `youth_player`
   * rows with `academy_id = null`, so the same fog + reveal rules apply
   * before signing (RFC 0002 §3.3).
   */
  async offers(userId: Uuid) {
    const team = await this.ownedTeam(userId);
    const academy = await this.requireAcademy(team);
    const { season, week } = this.seasonWeek();
    const weekKey = season * 100 + week;
    if (academy.intakeWeek !== weekKey) {
      await this.generateIntake(team, academy, weekKey);
    }
    return this.offerSnapshot(team, academy);
  }

  /** One extra scouting draw, capped at three per week (D13 budget). */
  async drawOffer(userId: Uuid) {
    const team = await this.ownedTeam(userId);
    const academy = await this.requireAcademy(team);
    const { season, week } = this.seasonWeek();
    const weekKey = season * 100 + week;
    if (academy.drawWeek !== weekKey) {
      academy.drawWeek = weekKey;
      academy.drawsThisWeek = 0;
    }
    if (academy.drawsThisWeek >= YOUTH_DRAW_CAP) {
      throw new BadRequestException('Weekly draw cap reached');
    }
    academy.drawsThisWeek += 1;
    await this.academyRepo.save(academy);
    await this.addCandidate(team, this.buildCandidate(team));
    return this.offerSnapshot(team, academy);
  }

  /** Sign a candidate: zero wage, one roster slot, no reveal gate. */
  async signOffer(userId: Uuid, offerId: string) {
    const team = await this.ownedTeam(userId);
    const academy = await this.requireAcademy(team);
    const offer = await this.requireOffer(team, offerId);
    if (offer.expiresAt.getTime() < Date.now()) {
      offer.status = YouthOfferStatus.DECLINED;
      await this.offerRepo.save(offer);
      throw new BadRequestException('Offer expired');
    }
    const roster = await this.youthRepo.count({
      where: { academyId: academy.id },
    });
    if (roster >= academy.capacity) {
      throw new BadRequestException('Academy is full');
    }
    const player = await this.youthRepo.findOneBy({ id: offer.playerId });
    if (!player) throw new NotFoundException('Candidate not found');
    player.academyId = academy.id;
    await this.youthRepo.save(player);
    offer.status = YouthOfferStatus.SIGNED;
    await this.offerRepo.save(offer);
    return this.offerSnapshot(team, academy);
  }

  /** Decline a candidate — the placeholder player row is discarded. */
  async declineOffer(userId: Uuid, offerId: string) {
    const team = await this.ownedTeam(userId);
    const academy = await this.requireAcademy(team);
    const offer = await this.requireOffer(team, offerId);
    offer.status = YouthOfferStatus.DECLINED;
    await this.offerRepo.save(offer);
    await this.youthRepo.delete({ id: offer.playerId });
    return this.offerSnapshot(team, academy);
  }

  private async requireOffer(
    team: TeamEntity,
    offerId: string,
  ): Promise<YouthOfferEntity> {
    const offer = await this.offerRepo.findOneBy({ id: offerId });
    if (!offer || offer.teamId !== team.id) {
      throw new NotFoundException('Offer not found');
    }
    if (offer.status !== YouthOfferStatus.OPEN) {
      throw new BadRequestException('Offer already resolved');
    }
    return offer;
  }

  private async generateIntake(
    team: TeamEntity,
    academy: TeamAcademyEntity,
    weekKey: number,
  ) {
    // Any offer left open from an earlier week is dropped, together with
    // its throwaway candidate row.
    const stale = await this.offerRepo.find({
      where: { teamId: team.id, status: YouthOfferStatus.OPEN },
    });
    for (const offer of stale) {
      offer.status = YouthOfferStatus.DECLINED;
      await this.offerRepo.save(offer);
      await this.youthRepo.delete({ id: offer.playerId });
    }
    const size = Math.min(
      YOUTH_INTAKE_MAX,
      YOUTH_INTAKE_SIZE +
        (academy.rating >= 4 ? 1 : 0) +
        (academy.rating >= 5 ? 1 : 0),
    );
    for (let index = 0; index < size; index += 1) {
      await this.addCandidate(team, this.buildCandidate(team));
    }
    // Bumper year (M3): two or three extra candidates with a real ceiling,
    // so the flag changes what the manager sees rather than just the count.
    if (academy.seasonIntakeBonus > 0) {
      const extra = intakeBoomSize();
      for (let index = 0; index < extra; index += 1) {
        await this.addCandidate(team, this.buildCandidate(team, 75));
      }
    }
    academy.intakeWeek = weekKey;
    academy.drawWeek = weekKey;
    academy.drawsThisWeek = 0;
    await this.academyRepo.save(academy);
  }

  private async addCandidate(team: TeamEntity, candidate: YouthPlayerEntity) {
    await this.youthRepo.save(candidate);
    await this.offerRepo.save(
      this.offerRepo.create({
        teamId: team.id,
        playerId: candidate.id,
        ageWeeks: candidate.age * 11,
        expiresAt: endOfCurrentWeek(),
        status: YouthOfferStatus.OPEN,
      }),
    );
  }

  /**
   * 15-16 year-old candidate, materialised but not yet attached.
   * `minPotential` re-rolls until the ceiling is high enough (bumper years).
   */
  private buildCandidate(team: TeamEntity, minPotential?: number): YouthPlayerEntity {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const candidate = this.buildCandidateOnce(team);
      if (!minPotential || candidate.potentialAbility >= minPotential) return candidate;
    }
    return this.buildCandidateOnce(team);
  }

  /**
   * `position` forces the slot (used by the founding XI); `gaussianMean`
   * lowers the ceiling so the starter squad is not a free golden generation.
   */
  private buildCandidateOnce(
    team: TeamEntity,
    options: { position?: string; gaussianMean?: number; gaussianStdDev?: number } = {},
  ): YouthPlayerEntity {
    const nationality = team.nationality ?? 'CN';
    const forcedPosition = options.position;
    const raw = generateScoutCandidate({
      tierDistribution: DEFAULT_TIER_DISTRIBUTION,
      algorithm: 'gaussian',
      gaussianMean: options.gaussianMean ?? 12,
      gaussianStdDev: options.gaussianStdDev ?? 2.5,
      impactCoefficients: SCOUT_IMPACT_COEFFICIENTS,
      currentRatio: [0.35, 0.65],
      abilityPool: SCOUT_ABILITY_POOL,
      abilityChance: SCOUT_ABILITY_CHANCE,
      revealedSkillCount: 1,
      outfieldPositions: forcedPosition && forcedPosition !== 'GK'
        ? [forcedPosition]
        : (SCOUT_OUTFIELD_POSITIONS as unknown as string[]),
      positionSkillImpact: SCOUT_POSITION_SKILL_IMPACT,
      goalkeeperChance: forcedPosition
        ? (forcedPosition === 'GK' ? 1 : 0)
        : SCOUT_GOALKEEPER_CHANCE,
      ageRange: [15, 16],
      pickRandomNationality: () => nationality,
      getRandomNameByNationality,
    });
    const age = raw.createdDay
      ? Math.max(15, Math.min(16, Math.round((currentGameDay() - raw.createdDay) / GAME_SETTINGS.DAYS_PER_YEAR)))
      : 15 + Math.floor(Math.random() * 2);
    const createdDay = currentGameDay() - Math.round(age * GAME_SETTINGS.DAYS_PER_YEAR);
    const potentialAbility = calculatePotentialAbility(
      raw.potentialSkills as unknown as Parameters<typeof calculatePotentialAbility>[0],
      raw.isGoalkeeper,
    );
    return this.youthRepo.create({
      academyId: null,
      name: raw.name,
      nationality,
      isGoalkeeper: raw.isGoalkeeper,
      currentSkills: raw.currentSkills,
      potentialSkills: raw.potentialSkills,
      position: raw.position ?? null,
      coreSpecialty: raw.coreSpecialty ?? null,
      coreSpecialtyTier: raw.coreSpecialtyTier ?? null,
      potentialAbility,
      createdDay,
      // One skill is already known when the dossier lands; the rest of the
      // fog is narrowed by training and matches.
      youthFog: normalizeYouthFog({}, raw.revealedSkills.slice(0, 1)),
      potentialRevealed: false,
    });
  }

  private async offerSnapshot(
    team: TeamEntity,
    academy: TeamAcademyEntity,
  ) {
    const { season, week } = this.seasonWeek();
    const weekKey = season * 100 + week;
    const rows = await this.offerRepo.find({
      where: { teamId: team.id, status: YouthOfferStatus.OPEN },
      order: { createdAt: 'ASC' },
    });
    const players = rows.length
      ? await this.youthRepo.find({ where: { id: In(rows.map((row) => row.playerId)) } })
      : [];
    const byId = new Map(players.map((player) => [player.id, player]));
    return {
      season,
      week,
      drawsLeft:
        academy.drawWeek === weekKey ? Math.max(0, YOUTH_DRAW_CAP - academy.drawsThisWeek) : YOUTH_DRAW_CAP,
      offers: rows
        .map((row) => {
          const player = byId.get(row.playerId);
          return player ? this.offerDto(row, player) : null;
        })
        .filter((row) => row !== null),
    };
  }

  private offerDto(row: YouthOfferEntity, player: YouthPlayerEntity) {
    const keys = player.isGoalkeeper ? GK_KEYS : OUTFIELD_KEYS;
    const fog = this.fogOf(player);
    return {
      id: row.id,
      playerId: player.id,
      name: player.name,
      age: player.age,
      position: player.position ?? null,
      isGoalkeeper: player.isGoalkeeper,
      potentialTier: !player.potentialRevealed
        ? null
        : derivePotentialTier(player.potentialAbility),
      awareness: fogAwareness(fog, keys),
      skills: keys.map((key) => {
        const known = fogKnown(fog, key);
        const interval = skillInterval(known, getSkillLevel(player.currentSkills, key));
        return {
          key,
          awareness: known,
          min: interval.min,
          max: interval.max,
          value: known >= 3 ? getSkillLevel(player.currentSkills, key) : null,
        };
      }),
      expiresAt: row.expiresAt,
    };
  }

  /**
   * M2 observation channels: a fitness test (1 point, physical skills) or
   * a video review (2 points, unlocks the potential tier). The budget is
   * per academy and refills weekly - spending it is the only way to buy
   * certainty faster than training.
   */
  async observe(userId: Uuid, playerId: number, kind: string) {
    const team = await this.ownedTeam(userId);
    const academy = await this.requireAcademy(team);
    const player = await this.requireYouth(team, playerId);
    const cost = kind === 'physical' ? OBSERVE_COST : kind === 'review' ? REVIEW_COST : 0;
    if (cost === 0) {
      throw new BadRequestException("kind must be 'physical' or 'review'");
    }
    this.refillObservationBudget(academy);
    if (academy.obsPoints < cost) {
      throw new BadRequestException('Not enough observation points');
    }
    const keys = player.isGoalkeeper ? GK_KEYS : OUTFIELD_KEYS;
    if (kind === 'physical') {
      const target =
        pickFogTarget(this.fogOf(player), YOUTH_PHYSICAL_KEYS) ??
        pickFogTarget(this.fogOf(player), keys);
      if (!target) throw new BadRequestException('Every skill is already known');
      const next = revealSkill(this.fogOf(player), target);
      player.youthFog = next.state;
    } else {
      if (player.potentialRevealed) {
        throw new BadRequestException('Potential is already known');
      }
      player.potentialRevealed = true;
    }
    academy.obsPoints -= cost;
    await this.youthRepo.save(player);
    await this.academyRepo.save(academy);
    const detail = await this.playerDetail(userId, playerId);
    return { ...detail, observationPoints: academy.obsPoints };
  }

  /** Attach one youth coach (D13: at most one per club). */
  async assignCoach(userId: Uuid, staffId: string) {
    const team = await this.ownedTeam(userId);
    const academy = await this.requireAcademy(team);
    const staff = await this.staffRepo().findOne({ where: { id: staffId } } as any);
    if (!staff) throw new NotFoundException('Staff not found');
    const row = staff as Record<string, any>;
    if (row.teamId !== team.id) throw new ForbiddenException('Staff belongs to another club');
    if (row.role !== 'youth_coach') {
      throw new BadRequestException('Only a youth coach can run the academy');
    }
    if (row.isActive === false) throw new BadRequestException('Coach is no longer under contract');
    academy.coachStaffId = staffId;
    await this.academyRepo.save(academy);
    return { coach: await this.coachSummary(staffId) };
  }

  async detachCoach(userId: Uuid) {
    const team = await this.ownedTeam(userId);
    const academy = await this.requireAcademy(team);
    academy.coachStaffId = null;
    await this.academyRepo.save(academy);
    return { coach: null };
  }

  private fogOf(player: YouthPlayerEntity) {
    return normalizeYouthFog(player.youthFog);
  }

  private weekKey(): number {
    const { season, week } = this.seasonWeek();
    return season * 100 + week;
  }

  private refillObservationBudget(academy: TeamAcademyEntity) {
    const key = this.weekKey();
    if (academy.obsWeek === key) return;
    academy.obsWeek = key;
    academy.obsPoints = OBSERVATION_POINTS_PER_WEEK;
  }

  private observationPoints(academy: TeamAcademyEntity): number {
    return academy.obsWeek === this.weekKey()
      ? academy.obsPoints
      : OBSERVATION_POINTS_PER_WEEK;
  }

  /** Youth coaches on the payroll that are not yet attached. */
  private async availableCoaches(teamId: string) {
    const rows = (await this.staffRepo().find({
      where: { teamId, role: 'youth_coach', isActive: true },
    } as any)) as Array<Record<string, any>>;
    return rows.map((row) => ({ id: row.id, name: row.name, level: row.level ?? 0 }));
  }

  private staffRepo() {
    return this.teamRepo.manager.getRepository('staff');
  }

  private async dropFromSlots(teamId: string, ids: number[]) {
    const academy = await this.academyRepo.findOneBy({ teamId });
    if (!academy) return;
    const remaining = (academy.slotPlayerIds ?? []).filter((id) => !ids.includes(id));
    if (remaining.length === (academy.slotPlayerIds ?? []).length) return;
    academy.slotPlayerIds = remaining;
    await this.academyRepo.save(academy);
  }

  private async requireYouth(
    team: TeamEntity,
    playerId: number,
  ): Promise<YouthPlayerEntity> {
    const player = await this.youthRepo.findOneBy({ id: playerId });
    if (!player) throw new NotFoundException('Player not found');
    const academy = await this.academyRepo.findOneBy({ teamId: team.id });
    if (!academy || player.academyId !== academy.id) {
      throw new ForbiddenException('Not a youth player of your club');
    }
    return player;
  }

  /** Median PWI of the club's senior players at the same position, so
   * "45% ready" means "45% of the way to the man he would replace",
   * not 45% of an arbitrary constant. Falls back to 55 when the club has
   * nobody at that position. */
  private async seniorMedians(teamId: string): Promise<Map<string, number>> {
    const seniors = await this.playerRepo.find({
      where: { teamId, isYouth: false },
    });
    const byPosition = new Map<string, number[]>();
    for (const senior of seniors) {
      const key = senior.position ?? 'ANY';
      const list = byPosition.get(key) ?? [];
      list.push(this.overallOf(senior));
      byPosition.set(key, list);
    }
    const medians = new Map<string, number>();
    for (const [key, values] of byPosition) {
      values.sort((a, b) => a - b);
      medians.set(key, values[Math.floor(values.length / 2)]);
    }
    return medians;
  }

  private readinessOf(player: YouthPlayerEntity, bench: Map<string, number>) {
    const overall = this.overallOf(player);
    const median =
      bench.get(player.position ?? 'ANY') ?? bench.get('ANY') ?? 55;
    return youthReadiness({
      overall,
      seniorPositionMedian: median,
      age: player.age,
      hasPreContract: false,
    });
  }

  private overallOf(player: YouthPlayerEntity | PlayerEntity): number {
    try {
      // Youth rows carry no form; 3.0 is the neutral value the PWI expects.
      const seniorish =
        'form' in player && typeof player.form === 'number'
          ? (player as PlayerEntity)
          : ({ ...player, form: 3 } as unknown as PlayerEntity);
      return calculatePlayerPWI(seniorish).pwi;
    } catch {
      return 0;
    }
  }

  private playerDto(
    player: YouthPlayerEntity,
    slotIndex: number,
    lastLog: YouthTrainingLogEntity | undefined,
    bench: Map<string, number>,
  ): AcademyPlayerDto {
    const keys = player.isGoalkeeper ? GK_KEYS : OUTFIELD_KEYS;
    const fog = this.fogOf(player);
    const readiness = this.readinessOf(player, bench);
    return {
      id: player.id,
      name: player.name,
      age: player.age,
      position: player.position ?? null,
      isGoalkeeper: player.isGoalkeeper,
      overall: this.overallOf(player),
      potentialTier: !player.potentialRevealed
        ? null
        : derivePotentialTier(player.potentialAbility),
      potentialKnown: player.potentialRevealed,
      readiness: { score: readiness.score, band: readiness.band },
      slotIndex: slotIndex >= 0 ? slotIndex : null,
      awareness: fogAwareness(fog, keys),
      skills: keys.map((key) => {
        const known = fogKnown(fog, key);
        const value = getSkillLevel(player.currentSkills, key);
        const interval = skillInterval(known, value);
        return {
          key,
          awareness: known,
          min: interval.min,
          max: interval.max,
          value: known === 3 ? value : null,
        };
      }),
      lastTraining: lastLog
        ? {
            season: lastLog.season,
            week: lastLog.week,
            skillKey: lastLog.skillKey,
            tp: lastLog.tpGranted,
          }
        : null,
    };
  }

  private requestDto(row: YouthFixtureRequestEntity) {
    return {
      id: row.id,
      season: row.season,
      week: row.week,
      kind: row.kind,
      status: row.status,
      fromTeamId: row.fromTeamId,
      toTeamId: row.toTeamId,
    };
  }

  private async coachSummary(staffId: string) {
    const coach = await this.teamRepo.manager
      .getRepository('staff')
      .findOne({ where: { id: staffId } });
    if (!coach) return null;
    const row = coach as Record<string, any>;
    return { id: row.id, name: row.name, level: row.level ?? 0 };
  }

  private async teamSummaries(ids: string[]) {
    if (ids.length === 0) return new Map<string, { id: string; name: string }>();
    const teams = await this.teamRepo.find({ where: { id: In([...new Set(ids)]) } });
    return new Map(teams.map((team) => [team.id, { id: team.id, name: team.name }]));
  }
}