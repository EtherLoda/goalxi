import { Injectable, BadRequestException, NotFoundException, ForbiddenException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository, Not, IsNull } from 'typeorm';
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
  StaffEntity,
  StaffLevel,
  StaffRole,
  TeamAcademyEntity,
  TeamEntity,
  Uuid,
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
  fogCurrentKnown,
  fogPotentialKnown,
  normalizeYouthFog,
  pickFogTarget,
  revealCurrent,
  revealPotential,
  youthReadiness,
} from '@goalxi/database';
import type { PlayerSkills } from '@goalxi/database';
import { getRandomNameByNationality } from '../../constants/name-database';
import {
  ACADEMY_STAFF_MAX_LEVEL,
  ACADEMY_STAFF_ROLES,
  MAX_STAFF_PER_TEAM,
  StaffsService,
} from '../staffs/staffs.service';
import { calculatePotentialAbility } from '../../utils/player-generator';

/**
 * Weekly attention budget (blueprint 6.1 / D23): 1 point base, +1 per
 * analyst level (Lv1-3 → 2/3/4). The budget is fixed at the first read of
 * the week; hiring or firing mid-week changes next week's budget.
 */
const OBSERVATION_BASE_PER_WEEK = 1;
const OBSERVE_COST = 1;
const REVIEW_COST = 2;

/**
 * Founding XI (2026-11-17): one keeper, ten outfield, spread over the
 * pitch so the first training week has a sensible lineup.
 */
/** Youngest age (whole years) a youth may be promoted at: 17y 0d. */
const YOUTH_PROMOTION_MIN_AGE = 17;

/** Academy name length cap, shared by founding and renaming. */
const ACADEMY_NAME_MAX = 32;

const STARTER_SQUAD_LAYOUT = [
  'GK', 'CB', 'CB', 'LB', 'RB', 'DM', 'CM', 'CM', 'AM', 'ST', 'ST',
];
/** Ordinary quality: the scouts find mean-12 ceilings, the founding eleven get 8. */
const STARTER_SQUAD_GAUSSIAN_MEAN = 8;
const STARTER_SQUAD_GAUSSIAN_STDDEV = 1.8;
/** A bumper year guarantees at least this ceiling on every call. */
const INTAKE_BOOM_MIN_POTENTIAL = 75;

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
  /** Current skill level; null while this number is still fogged. */
  current: number | null;
  /** Potential skill level; null while this number is still fogged. */
  potential: number | null;
}

export interface AcademyPlayerDto {
  id: number;
  name: string;
  age: number;
  /** Days past the last birthday (0..76), so the roster can show 15y 23d. */
  ageDays: number;
  position: string | null;
  isGoalkeeper: boolean;
  /** Innate specialty, or null when he has none. */
  specialty: { code: string; tier: string | null } | null;
  /** Current injury, or null when fit (2026-11-23). */
  injury: { state: 'minor' | 'severe'; type: string; weeks: number } | null;
  /** null while the potential tier is still under fog. */
  potentialTier: string | null;
  potentialKnown: boolean;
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
    @InjectRepository(StaffEntity)
    private readonly staffRepo: Repository<StaffEntity>,
    private readonly staffs: StaffsService,
  ) {
    this.gameStart = resolveGameStart(process.env.GAME_START_DATE);
  }

  /**
   * Renaming and closing the academy are end-of-season decisions
   * (2026-11-23): only allowed in the season's last week, so a manager
   * cannot dodge a broken promise or a bad rating mid-season.
   */
  private isLastWeek(): boolean {
    return this.seasonWeek().week >= GAME_SETTINGS.SEASON_LENGTH_WEEKS;
  }

  private requireLastWeek(action: string) {
    if (!this.isLastWeek()) {
      throw new BadRequestException(
        'The academy can only be ' + action + ' in the last week of the season',
      );
    }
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
  async found(userId: Uuid, name?: string) {
    const team = await this.ownedTeam(userId);
    const trimmed = (name ?? '').trim();
    if (!trimmed) throw new BadRequestException('Academy name is required');
    if (trimmed.length > ACADEMY_NAME_MAX) {
      throw new BadRequestException('Academy name is at most ' + ACADEMY_NAME_MAX + ' characters');
    }
    const existing = await this.findAcademy(team);
    if (!existing) {
      const academy = await this.createAcademy(team, trimmed);
      await this.seedStarterSquad(team, academy);
    }
    return this.overview(userId);
  }

  private findAcademy(team: TeamEntity): Promise<TeamAcademyEntity | null> {
    return this.academyRepo.findOneBy({ teamId: team.id });
  }

  /** Rename the academy. A blank name falls back to the club name. */
  async rename(userId: Uuid, name: string) {
    this.requireLastWeek('renamed');
    const team = await this.ownedTeam(userId);
    const academy = await this.requireAcademy(team);
    const trimmed = (name ?? '').trim().slice(0, ACADEMY_NAME_MAX);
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

  private async createAcademy(team: TeamEntity, name: string): Promise<TeamAcademyEntity> {
    const rating =
      team.eloRating >= 1600 ? 4 : team.eloRating >= 1450 ? 3 : team.eloRating >= 1300 ? 2 : 1;
    const capacity = rating >= 5 ? 20 : rating >= 4 ? 18 : 16;
    const { season, week } = this.seasonWeek();
    const created = this.academyRepo.create({
      teamId: team.id,
      name: name.slice(0, ACADEMY_NAME_MAX),
      rating,
      ratingPoints: rating * 100,
      capacity,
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
    // One shared set so the founding eleven never repeats a name.
    const takenNames = new Set<string>();
    const players = STARTER_SQUAD_LAYOUT.map((position) => {
      const player = this.buildCandidateOnce(team, {
        position,
        gaussianMean: STARTER_SQUAD_GAUSSIAN_MEAN,
        gaussianStdDev: STARTER_SQUAD_GAUSSIAN_STDDEV,
        takenNames,
      });
      player.academyId = academy.id;
      // The founding squad is roster, not a candidate: the club already knows
      // the men it signed.
      player.specialtyRevealed = true;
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
        lastWeek: this.isLastWeek(),
      };
    }
    const players = await this.youthRepo.find({
      where: { academyId: academy.id },
    });
    const logs = await this.logRepo.find({
      where: { season, week, teamId: team.id },
    });
    const bench = await this.seniorMedians(team.id);
    const readiness = players.map((p) =>
      this.readinessOf(p, bench, this.overallOf(p)),
    );
    const ready = readiness.filter((r) => r.band === 'ready').length;
    const caution = readiness.filter((r) => r.band === 'caution').length;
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
      ? await this.staffSummary(academy.coachStaffId)
      : null;

    return {
      lastWeek: this.isLastWeek(),
      academy: {
        id: academy.id,
        name: academy.name ?? team.name + ' Academy',
        rating: academy.rating,
        ratingPoints: academy.ratingPoints,
        capacity: academy.capacity,
        intakeBoom: academy.seasonIntakeBonus > 0,
        season: {
          promotions: academy.seasonPromotions,
          starterApps: academy.seasonStarterApps,
          wins: academy.seasonYouthWins,
          breaches: academy.seasonBreaches,
        },
        coach,
        scout: academy.scoutStaffId
          ? await this.staffSummary(academy.scoutStaffId)
          : null,
        analyst: academy.analystStaffId
          ? await this.staffSummary(academy.analystStaffId)
          : null,
        ...(await this.observationState(academy).then((obs) => ({
          observationPoints: obs.points,
          observationMax: obs.max,
        }))),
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

  /**
   * Training board (2026-11-23): the three slots as they stand now plus the
   * slotted rows of the last `weeks` settled weeks, newest first. Only slot
   * rows are returned — a non-slot row is always 0 TP and would bury the
   * three that matter. Names come from the live roster; a promoted or
   * released player keeps his row but loses the name lookup, so the row
   * falls back to `null` and the UI prints a dash.
   */
  async training(userId: Uuid, weeks = 8) {
    const team = await this.ownedTeam(userId);
    const academy = await this.requireAcademy(team);
    const { season, week } = this.seasonWeek();
    const span = Math.max(1, Math.min(weeks, 33));
    const logs = await this.logRepo.find({
      where: { teamId: team.id, slotIndex: Not(IsNull()) },
      order: { season: 'DESC', week: 'DESC', slotIndex: 'ASC' },
      take: span * YOUTH_SLOT_COUNT,
    });
    const ids = [...new Set(logs.map((row) => row.playerId))];
    const people = ids.length
      ? await this.youthRepo.find({ where: { id: In(ids) }, select: ['id', 'name', 'position'] })
      : [];
    const byId = new Map(people.map((p) => [p.id, p]));
    const groups = new Map<string, { season: number; week: number; rows: unknown[] }>();
    for (const row of logs) {
      const key = row.season + ':' + row.week;
      if (!groups.has(key)) groups.set(key, { season: row.season, week: row.week, rows: [] });
      const b = row.breakdown ?? null;
      groups.get(key)!.rows.push({
        playerId: row.playerId,
        playerName: byId.get(row.playerId)?.name ?? null,
        position: byId.get(row.playerId)?.position ?? null,
        slotIndex: row.slotIndex,
        skillKey: row.skillKey,
        exposureMinutes: row.exposureMinutes,
        tp: row.tpGranted,
        capped: Boolean(b?.capped),
        skillFrom: typeof b?.skillFrom === 'number' ? b.skillFrom : null,
        skillTo: typeof b?.skillTo === 'number' ? b.skillTo : null,
        reason: b?.reason ?? null,
      });
    }
    return {
      season,
      week,
      slotCount: YOUTH_SLOT_COUNT,
      slots: academy.slotPlayerIds ?? [],
      coach: academy.coachStaffId ? await this.staffSummary(academy.coachStaffId) : null,
      history: [...groups.values()],
    };
  }

  /**
   * Close the academy (2026-11-23). Irreversible from the manager's side:
   * the youth coach and scout are let go, this week's candidates are
   * dropped, open fixture requests (sent and received) are withdrawn, open
   * promises are cancelled, and the `team_academy` row is deleted — the
   * `youth_player` FK cascades, so the whole roster leaves with it. The
   * hall of fame and training logs are keyed by team and survive, so a club
   * that re-founds later keeps its history. Re-founding goes through
   * `found()` and seeds a fresh ordinary eleven.
   */
  async close(userId: Uuid) {
    this.requireLastWeek('closed');
    const team = await this.ownedTeam(userId);
    const academy = await this.requireAcademy(team);
    for (const field of ['coachStaffId', 'scoutStaffId', 'analystStaffId'] as const) {
      const staffId = academy[field];
      if (!staffId) continue;
      const staff = await this.staffSummary(staffId);
      if (staff?.isActive) await this.staffs.fire(staffId, userId);
    }
    await this.dropCandidates(team);
    const requests = await this.requestRepo.find({
      where: [
        { fromTeamId: team.id, status: 'open' },
        { toTeamId: team.id, status: 'open' },
      ],
    });
    if (requests.length) await this.requestRepo.remove(requests);
    const { week } = this.seasonWeek();
    const promises = await this.promiseRepo.find({
      where: { teamId: team.id, status: YouthPromiseStatus.OPEN },
    });
    for (const promise of promises) {
      promise.status = YouthPromiseStatus.CANCELLED;
      promise.resolvedWeek = week;
    }
    if (promises.length) await this.promiseRepo.save(promises);
    await this.academyRepo.delete({ id: academy.id });
    return { closed: true };
  }

  /**
   * Public academy card (2026-11-23): what any signed-in manager may see of
   * another club's academy. Identity, rating, season counters, recent
   * scores and the roster's *names* — never skills, ceilings, fog,
   * readiness, slots, promises or staff. A youth's ability is the one thing
   * the fog exists to hide, so it must not leak through a side door.
   */
  async publicView(academyId: string) {
    const academy = await this.academyRepo.findOneBy({ id: academyId });
    if (!academy) throw new NotFoundException('Academy not found');
    return this.publicPayload(academy);
  }

  /** Same card, addressed by the parent club (for the club page link). */
  async publicViewByTeam(teamId: string) {
    const academy = await this.academyRepo.findOneBy({ teamId });
    if (!academy) return { academy: null };
    return this.publicPayload(academy);
  }

  private async publicPayload(academy: TeamAcademyEntity) {
    const team = await this.teamRepo.findOneBy({ id: academy.teamId });
    const players = await this.youthRepo.find({
      where: { academyId: academy.id },
      select: ['id', 'name', 'position', 'isGoalkeeper', 'createdDay'],
    });
    const recent = await this.matchRepo.find({
      where: { isYouth: true, homeTeamId: academy.teamId },
      order: { scheduledAt: 'DESC' },
      take: 5,
    });
    const opponents = await this.teamSummaries(recent.map((m) => m.awayTeamId));
    const order = ['GK', 'LB', 'CB', 'RB', 'DM', 'CM', 'AM', 'LW', 'RW', 'ST'];
    const rank = (pos: string | null) => {
      const at = pos ? order.indexOf(pos) : -1;
      return at < 0 ? order.length : at;
    };
    const roster = players
      .map((p) => ({
        id: p.id,
        name: p.name,
        age: p.age,
        ageDays: p.daysAlive - p.age * GAME_SETTINGS.DAYS_PER_YEAR,
        position: p.position ?? (p.isGoalkeeper ? 'GK' : null),
      }))
      .sort((a, b) => rank(a.position) - rank(b.position) || a.name.localeCompare(b.name));
    return {
      academy: {
        id: academy.id,
        name: academy.name ?? (team?.name ?? '') + ' Academy',
        rating: academy.rating,
        capacity: academy.capacity,
        foundedWeek: academy.foundedWeek,
        season: {
          promotions: academy.seasonPromotions,
          wins: academy.seasonYouthWins,
        },
      },
      team: team ? { id: team.id, name: team.name, logoUrl: team.logoUrl ?? null } : null,
      roster,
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
    // 2026-11-23: promotion opens on the 17th birthday (17y 0d), not before.
    if (youth.age < YOUTH_PROMOTION_MIN_AGE) {
      throw new BadRequestException(
        'A youth can only be promoted from age ' + YOUTH_PROMOTION_MIN_AGE + ' (17y 0d)',
      );
    }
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
   * Scouting (2026-11-18). The weekly intake is no longer automatic: the
   * academy hires a scout (Lv1-3) and spends one call per candidate.
   * Candidates are `youth_player` rows with `academy_id = null`, so the
   * same fog + reveal rules apply before signing (RFC 0002 §3.3).
   */
  async scouting(userId: Uuid) {
    const team = await this.ownedTeam(userId);
    const academy = await this.requireAcademy(team);
    await this.refreshScoutWeek(academy);
    return this.scoutingSnapshot(team, academy);
  }

  /** One call: a Lv1/2/3 scout finds 1/2/3 candidates per week. */
  async callScout(userId: Uuid) {
    const team = await this.ownedTeam(userId);
    const academy = await this.requireAcademy(team);
    const scout = await this.requireScout(academy);
    await this.refreshScoutWeek(academy);
    if (academy.recruitWeek === this.weekKey()) {
      throw new BadRequestException('You already signed a youth player this week');
    }
    if (academy.scoutCallsUsed >= scout.level) {
      throw new BadRequestException('No scouting calls left this week');
    }
    academy.scoutCallsUsed += 1;
    await this.academyRepo.save(academy);
    // A bumper year is a guarantee on every call, not extra bodies: the
    // flag says "this crop has a real ceiling", which is what the manager sees.
    const floor = academy.seasonIntakeBonus > 0 ? INTAKE_BOOM_MIN_POTENTIAL : undefined;
    const takenNames = await this.academyNames(team, academy);
    await this.addCandidate(team, this.buildCandidate(team, floor, takenNames));
    return this.scoutingSnapshot(team, academy);
  }

  private async requireScout(academy: TeamAcademyEntity) {
    const scout = academy.scoutStaffId
      ? await this.staffSummary(academy.scoutStaffId)
      : null;
    if (!scout || !scout.isActive || scout.role !== StaffRole.YOUTH_SCOUT) {
      throw new BadRequestException('Hire an active scout before calling');
    }
    return scout;
  }

  /** Calls reset on the first read of a new week (same pattern as obs_week). */
  private async refreshScoutWeek(academy: TeamAcademyEntity) {
    const key = this.weekKey();
    if (academy.scoutCallWeek === key) return;
    academy.scoutCallWeek = key;
    academy.scoutCallsUsed = 0;
    await this.academyRepo.save(academy);
  }

  /** Sign a candidate: zero wage, one roster slot, no reveal gate.
   * Signing closes scouting for the rest of the week.
   */
  async signCandidate(userId: Uuid, offerId: string) {
    const team = await this.ownedTeam(userId);
    const academy = await this.requireAcademy(team);
    const offer = await this.requireOffer(team, offerId);
    const roster = await this.youthRepo.count({
      where: { academyId: academy.id },
    });
    if (roster >= academy.capacity) {
      throw new BadRequestException('Academy is full');
    }
    const player = await this.youthRepo.findOneBy({ id: offer.playerId });
    if (!player) throw new NotFoundException('Candidate not found');
    player.academyId = academy.id;
    player.specialtyRevealed = true;
    await this.youthRepo.save(player);
    offer.status = YouthOfferStatus.SIGNED;
    await this.offerRepo.save(offer);
    academy.recruitWeek = this.weekKey();
    await this.academyRepo.save(academy);
    return this.scoutingSnapshot(team, academy);
  }

  /** Discard a candidate — the throwaway row goes, the spent call does not return. */
  async discardCandidate(userId: Uuid, offerId: string) {
    const team = await this.ownedTeam(userId);
    const academy = await this.requireAcademy(team);
    const offer = await this.requireOffer(team, offerId);
    offer.status = YouthOfferStatus.DECLINED;
    await this.offerRepo.save(offer);
    await this.youthRepo.delete({ id: offer.playerId });
    return this.scoutingSnapshot(team, academy);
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
    if (offer.expiresAt.getTime() < Date.now()) {
      offer.status = YouthOfferStatus.DECLINED;
      await this.offerRepo.save(offer);
      throw new BadRequestException('That candidate has already moved on');
    }
    return offer;
  }

  /** Close every open candidate and delete its throwaway row. */
  private async dropCandidates(team: TeamEntity) {
    const open = await this.offerRepo.find({
      where: { teamId: team.id, status: YouthOfferStatus.OPEN },
    });
    for (const offer of open) {
      offer.status = YouthOfferStatus.DECLINED;
      await this.offerRepo.save(offer);
      await this.youthRepo.delete({ id: offer.playerId });
    }
  }

  private async addCandidate(team: TeamEntity, candidate: YouthPlayerEntity) {
    await this.youthRepo.save(candidate);
    await this.offerRepo.save(
      this.offerRepo.create({
        teamId: team.id,
        playerId: candidate.id,
        // Whole game-weeks alive, from the real birth day rather than the
        // floored age (which dropped up to 76 days).
        ageWeeks: Math.floor(candidate.daysAlive / 7),
        expiresAt: endOfCurrentWeek(),
        status: YouthOfferStatus.OPEN,
      }),
    );
  }

  /**
   * 15-16 year-old candidate, materialised but not yet attached.
   * `minPotential` re-rolls until the ceiling is high enough (bumper years).
   */
  private buildCandidate(
    team: TeamEntity,
    minPotential?: number,
    takenNames?: Set<string>,
  ): YouthPlayerEntity {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      // Roll against a copy: a rejected candidate must not reserve its name.
      const scratch = takenNames ? new Set(takenNames) : undefined;
      const candidate = this.buildCandidateOnce(team, { takenNames: scratch });
      if (!minPotential || candidate.potentialAbility >= minPotential) {
        takenNames?.add(candidate.name);
        return candidate;
      }
    }
    return this.buildCandidateOnce(team, { takenNames });
  }

  /**
   * Names already in use by this club's youth: the roster plus any
   * candidate the scout is still holding. Used to keep a fresh candidate
   * from sharing a name with a boy already in the building.
   */
  private async academyNames(
    team: TeamEntity,
    academy: TeamAcademyEntity,
  ): Promise<Set<string>> {
    const roster = await this.youthRepo.find({
      where: { academyId: academy.id },
      select: ['id', 'name'],
    });
    const offers = await this.offerRepo.find({
      where: { teamId: team.id, status: YouthOfferStatus.OPEN },
      select: ['id', 'playerId'],
    });
    const candidates = offers.length
      ? await this.youthRepo.find({
          where: { id: In(offers.map((offer) => offer.playerId)) },
          select: ['id', 'name'],
        })
      : [];
    return new Set([...roster, ...candidates].map((row) => row.name));
  }

  /**
   * `position` forces the slot (used by the founding XI); `gaussianMean`
   * lowers the ceiling so the starter squad is not a free golden generation.
   */
  private buildCandidateOnce(
    team: TeamEntity,
    options: {
      position?: string;
      gaussianMean?: number;
      gaussianStdDev?: number;
      /** Names to avoid; the chosen name is added to the set. */
      takenNames?: Set<string>;
    } = {},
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
      revealedSkillCount: 4,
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
    // The generator already places `createdDay` at 15y/16y plus a random
    // 0..DAYS_PER_YEAR-1 day offset. This used to be re-derived from a
    // *rounded* age (`createdDay = now - age * DAYS_PER_YEAR`), which threw
    // the offset away — every youth showed "15y 0d" / "16y 0d" — and the
    // rounding pushed anyone past mid-year up to 16, so most of a fresh
    // squad came out 16. Keep the generator's day; only fall back when it
    // is missing or outside the academy's 15-16 window.
    const today = currentGameDay();
    const generatedAge = raw.createdDay
      ? Math.floor((today - raw.createdDay) / GAME_SETTINGS.DAYS_PER_YEAR)
      : NaN;
    const createdDay =
      generatedAge >= 15 && generatedAge <= 16
        ? raw.createdDay
        : today -
          ((15 + Math.floor(Math.random() * 2)) * GAME_SETTINGS.DAYS_PER_YEAR +
            Math.floor(Math.random() * GAME_SETTINGS.DAYS_PER_YEAR));
    // Re-roll the name (not the player) on a clash. A small name pool can
    // run dry, so after a few tries accept the duplicate rather than loop.
    let name = raw.name;
    const taken = options.takenNames;
    for (let attempt = 0; taken?.has(name) && attempt < 12; attempt += 1) {
      const next = getRandomNameByNationality(nationality);
      name = next.firstName + ' ' + next.lastName;
    }
    taken?.add(name);
    const potentialAbility = calculatePotentialAbility(
      raw.potentialSkills as unknown as Parameters<typeof calculatePotentialAbility>[0],
      raw.isGoalkeeper,
    );
    return this.youthRepo.create({
      academyId: null,
      name,
      nationality,
      isGoalkeeper: raw.isGoalkeeper,
      currentSkills: raw.currentSkills,
      potentialSkills: raw.potentialSkills,
      position: raw.position ?? null,
      coreSpecialty: raw.coreSpecialty ?? null,
      coreSpecialtyTier: raw.coreSpecialtyTier ?? null,
      potentialAbility,
      createdDay,
      // A scout call hands over four numbers: the current level of two skills
      // and the ceiling of two others, so the pitch always has something to say
      // about right now and something to say about the future. Everything else
      // is revealed by training, full matches and observation points.
      youthFog: this.candidateFog(raw.revealedSkills),
      potentialRevealed: false,
      // Half the scouts miss the specialty; signing always surfaces it.
      specialtyRevealed: Math.random() < 0.5,
    });
  }

  /** First two scout targets are pinned now, the next two are pinned as ceilings. */
  private candidateFog(revealed: readonly string[]): ReturnType<typeof normalizeYouthFog> {
    let fog = normalizeYouthFog({});
    for (const key of revealed.slice(0, 2)) fog = revealCurrent(fog, key).state;
    for (const key of revealed.slice(2, 4)) fog = revealPotential(fog, key).state;
    return fog;
  }

  private async scoutingSnapshot(team: TeamEntity, academy: TeamAcademyEntity) {
    const { season, week } = this.seasonWeek();
    const key = season * 100 + week;
    const scout = academy.scoutStaffId
      ? await this.staffSummary(academy.scoutStaffId)
      : null;
    const coach = academy.coachStaffId
      ? await this.staffSummary(academy.coachStaffId)
      : null;
    const active = scout && scout.isActive ? scout : null;
    const callsTotal = active?.level ?? 0;
    const recruited = academy.recruitWeek === key;
    const used = academy.scoutCallWeek === key ? academy.scoutCallsUsed : 0;
    const rows = await this.offerRepo.find({
      where: { teamId: team.id, status: YouthOfferStatus.OPEN },
      order: { createdAt: 'ASC' },
    });
    const live = rows.filter((row) => row.expiresAt.getTime() >= Date.now());
    const players = live.length
      ? await this.youthRepo.find({ where: { id: In(live.map((row) => row.playerId)) } })
      : [];
    const byId = new Map(players.map((player) => [player.id, player]));
    return {
      season,
      week,
      scout: active,
      coach,
      callsTotal,
      callsUsed: recruited ? callsTotal : Math.min(used, callsTotal),
      callsLeft: recruited ? 0 : Math.max(0, callsTotal - used),
      recruitedThisWeek: recruited,
      boom: academy.seasonIntakeBonus > 0,
      candidates: live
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
      ageDays: player.daysAlive - player.age * GAME_SETTINGS.DAYS_PER_YEAR,
      position: player.position ?? null,
      isGoalkeeper: player.isGoalkeeper,
      specialty:
        player.specialtyRevealed && player.coreSpecialty
          ? { code: player.coreSpecialty, tier: player.coreSpecialtyTier ?? null }
          : null,
      potentialTier: !player.potentialRevealed
        ? null
        : derivePotentialTier(player.potentialAbility),
      awareness: fogAwareness(fog, keys),
      skills: keys.map((key) => this.skillDto(player, fog, key)),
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
    await this.refillObservationBudget(academy);
    if (academy.obsPoints < cost) {
      throw new BadRequestException('Not enough observation points');
    }
    const keys = player.isGoalkeeper ? GK_KEYS : OUTFIELD_KEYS;
    if (kind === 'physical') {
      // A fitness test reads what he can do today, never his ceiling.
      const target =
        pickFogTarget(this.fogOf(player), YOUTH_PHYSICAL_KEYS) ??
        pickFogTarget(this.fogOf(player), keys);
      if (!target) throw new BadRequestException('Every skill is already known');
      player.youthFog = revealCurrent(this.fogOf(player), target).state;
    } else {
      if (player.potentialRevealed) {
        throw new BadRequestException('Potential is already known');
      }
      // A video review reads one ceiling and the tier badge with it.
      const fog = this.fogOf(player);
      const target =
        pickFogTarget(fog, keys, Math.random, 'potential') ??
        pickFogTarget(fog, [...OUTFIELD_KEYS, ...GK_KEYS], Math.random, 'potential');
      if (target) player.youthFog = revealPotential(fog, target).state;
      player.potentialRevealed = true;
    }
    academy.obsPoints -= cost;
    await this.youthRepo.save(player);
    await this.academyRepo.save(academy);
    const detail = await this.playerDetail(userId, playerId);
    return { ...detail, observationPoints: academy.obsPoints, observationMax: academy.obsMax };
  }

  // --- Academy staff: one youth coach + one scout + one analyst (D13/D21/D23) ---

  /** GET /academy/staff — who is on the academy payroll and what he costs. */
  async academyStaff(userId: Uuid) {
    const team = await this.ownedTeam(userId);
    const academy = await this.requireAcademy(team);
    return this.staffPayload(academy);
  }

  /** Hire the youth coach, or upgrade the incumbent (full new fee). */
  async hireCoach(userId: Uuid, level: number) {
    return this.hireAcademyStaff(
      userId,
      'coachStaffId',
      StaffRole.YOUTH_COACH,
      level,
    );
  }

  /** Hire the scout; his level is his weekly call budget (Lv1/2/3). */
  async hireScout(userId: Uuid, level: number) {
    return this.hireAcademyStaff(
      userId,
      'scoutStaffId',
      StaffRole.YOUTH_SCOUT,
      level,
    );
  }

  /** Hire the analyst; each level adds one weekly observation point. */
  async hireAnalyst(userId: Uuid, level: number) {
    return this.hireAcademyStaff(
      userId,
      'analystStaffId',
      StaffRole.YOUTH_ANALYST,
      level,
    );
  }

  async fireAnalyst(userId: Uuid) {
    return this.fireAcademyStaff(userId, 'analystStaffId');
  }

  async fireCoach(userId: Uuid) {
    return this.fireAcademyStaff(userId, 'coachStaffId');
  }

  /** Firing the scout also drops the candidates he had found this week. */
  async fireScout(userId: Uuid) {
    return this.fireAcademyStaff(userId, 'scoutStaffId');
  }

  private async hireAcademyStaff(
    userId: Uuid,
    field: 'coachStaffId' | 'scoutStaffId' | 'analystStaffId',
    role: StaffRole,
    level: number,
  ) {
    const team = await this.ownedTeam(userId);
    const academy = await this.requireAcademy(team);
    if (!Number.isInteger(level) || level < 1 || level > ACADEMY_STAFF_MAX_LEVEL) {
      throw new BadRequestException(
        'Academy staff levels run from 1 to ' + ACADEMY_STAFF_MAX_LEVEL,
      );
    }
    // `replaceRole` retires the incumbent after the funding check, so a
    // rejected upgrade never leaves the academy without a coach/scout.
    const staff = await this.staffs.hire(
      team.id,
      role,
      level as StaffLevel,
      userId,
      undefined,
      { replaceRole: true },
    );
    academy[field] = staff.id;
    await this.academyRepo.save(academy);
    return this.staffPayload(academy);
  }

  private async fireAcademyStaff(
    userId: Uuid,
    field: 'coachStaffId' | 'scoutStaffId' | 'analystStaffId',
  ) {
    const team = await this.ownedTeam(userId);
    const academy = await this.requireAcademy(team);
    const staffId = academy[field];
    if (staffId) {
      const staff = await this.staffSummary(staffId);
      // `fire` refuses an already inactive row, so only call it for a live one.
      if (staff?.isActive) await this.staffs.fire(staffId, userId);
      academy[field] = null;
      await this.academyRepo.save(academy);
    }
    if (field === 'scoutStaffId') await this.dropCandidates(team);
    return this.staffPayload(academy);
  }

  private async staffPayload(academy: TeamAcademyEntity) {
    const coach = academy.coachStaffId
      ? await this.staffSummary(academy.coachStaffId)
      : null;
    const scout = academy.scoutStaffId
      ? await this.staffSummary(academy.scoutStaffId)
      : null;
    const analyst = academy.analystStaffId
      ? await this.staffSummary(academy.analystStaffId)
      : null;
    // Academy staff sit outside the senior cap; the UI shows both counts.
    const staff = await this.staffRepo.find({
      where: { teamId: academy.teamId, isActive: true },
    });
    const seniorStaffCount = staff.filter(
      (row) => !ACADEMY_STAFF_ROLES.includes(row.role),
    ).length;
    return {
      coach,
      scout,
      analyst,
      payroll: (coach?.salary ?? 0) + (scout?.salary ?? 0) + (analyst?.salary ?? 0),
      /** Next week's observation budget with the current analyst. */
      observationNextWeek: OBSERVATION_BASE_PER_WEEK + (analyst?.isActive ? analyst.level : 0),
      callsTotal: scout?.isActive ? scout.level : 0,
      coachMaxLevel: ACADEMY_STAFF_MAX_LEVEL,
      scoutMaxLevel: ACADEMY_STAFF_MAX_LEVEL,
      analystMaxLevel: ACADEMY_STAFF_MAX_LEVEL,
      seniorStaffCount,
      maxSeniorStaff: MAX_STAFF_PER_TEAM,
    };
  }

  private fogOf(player: YouthPlayerEntity) {
    return normalizeYouthFog(player.youthFog);
  }

  private weekKey(): number {
    const { season, week } = this.seasonWeek();
    return season * 100 + week;
  }

  /** This week's cap: base 1 + the active analyst's level. */
  private async observationMax(academy: TeamAcademyEntity): Promise<number> {
    if (!academy.analystStaffId) return OBSERVATION_BASE_PER_WEEK;
    const analyst = await this.staffRepo.findOne({
      where: { id: academy.analystStaffId as Uuid },
    });
    const level =
      analyst && analyst.isActive && analyst.role === StaffRole.YOUTH_ANALYST
        ? analyst.level
        : 0;
    return OBSERVATION_BASE_PER_WEEK + level;
  }

  /**
   * Lazy weekly refill. The cap is stored with the week (`obs_max`), so a
   * mid-week hire/fire cannot top up or claw back this week's points.
   */
  private async refillObservationBudget(academy: TeamAcademyEntity) {
    const key = this.weekKey();
    if (academy.obsWeek === key) return;
    academy.obsWeek = key;
    academy.obsMax = await this.observationMax(academy);
    academy.obsPoints = academy.obsMax;
  }

  /** Points left this week and this week's cap, without writing. */
  private async observationState(
    academy: TeamAcademyEntity,
  ): Promise<{ points: number; max: number }> {
    if (academy.obsWeek === this.weekKey()) {
      return { points: academy.obsPoints, max: academy.obsMax || academy.obsPoints };
    }
    const max = await this.observationMax(academy);
    return { points: max, max };
  }

  /** One academy staffer, shaped for the UI (coach card, staff page). */
  private async staffSummary(staffId: string) {
    const staff = await this.staffRepo.findOne({ where: { id: staffId as Uuid } });
    if (!staff) return null;
    const appearance = (staff.appearance ?? {}) as Record<string, unknown>;
    return {
      id: staff.id,
      role: staff.role,
      name: staff.name,
      level: staff.level,
      salary: staff.salary,
      isActive: staff.isActive,
      contractExpiry: staff.contractExpiry,
      portraitKey: (appearance.portraitKey as string | undefined) ?? null,
    };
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

  private readinessOf(
    player: YouthPlayerEntity,
    bench: Map<string, number>,
    overall: number,
  ) {
    const median =
      bench.get(player.position ?? 'ANY') ?? bench.get('ANY') ?? 55;
    return youthReadiness({
      overall,
      seniorPositionMedian: median,
      age: player.age,
      hasPreContract: false,
    });
  }

  /**
   * One skill as the manager sees it. Current and potential are revealed
   * separately (2026-11-18): training shows the current level, a video review
   * shows the ceiling, and a number that is still fogged is null - the UI then
   * drops the row when both are null and draws a hollow bar when only the
   * ceiling is known.
   */
  private skillDto(
    player: YouthPlayerEntity,
    fog: ReturnType<typeof normalizeYouthFog>,
    key: string,
  ): AcademySkillDto {
    // Skills are stored with fractional precision but the manager reads whole
    // levels, so both numbers are floored here (6.54 shows as 6).
    return {
      key,
      current: fogCurrentKnown(fog, key)
        ? Math.floor(getSkillLevel(player.currentSkills, key))
        : null,
      potential: fogPotentialKnown(fog, key)
        ? Math.floor(getSkillLevel(player.potentialSkills, key))
        : null,
    };
  }

  private overallOf(
    player:
      | YouthPlayerEntity
      | PlayerEntity
      | { currentSkills: PlayerSkills; isGoalkeeper: boolean },
  ): number {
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
    return {
      id: player.id,
      name: player.name,
      age: player.age,
      ageDays: player.daysAlive - player.age * GAME_SETTINGS.DAYS_PER_YEAR,
      position: player.position ?? null,
      isGoalkeeper: player.isGoalkeeper,
      // Fogged like everything else: a specialty the scouts missed stays
      // hidden until it is revealed (signing / founding reveal it).
      specialty:
        player.specialtyRevealed && player.coreSpecialty
          ? { code: player.coreSpecialty, tier: player.coreSpecialtyTier ?? null }
          : null,
      injury:
        (player.injuryWeeks ?? 0) > 0
          ? {
              state: player.injuryState ?? 'minor',
              type: player.injuryType ?? 'other',
              weeks: player.injuryWeeks,
            }
          : null,
      potentialTier: !player.potentialRevealed
        ? null
        : derivePotentialTier(player.potentialAbility),
      potentialKnown: player.potentialRevealed,
      slotIndex: slotIndex >= 0 ? slotIndex : null,
      awareness: fogAwareness(fog, keys),
      skills: keys.map((key) => this.skillDto(player, fog, key)),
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


  private async teamSummaries(ids: string[]) {
    if (ids.length === 0) return new Map<string, { id: string; name: string }>();
    const teams = await this.teamRepo.find({ where: { id: In([...new Set(ids)]) } });
    return new Map(teams.map((team) => [team.id, { id: team.id, name: team.name }]));
  }
}