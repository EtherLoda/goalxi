import { Injectable, BadRequestException, NotFoundException, ForbiddenException, OnModuleInit, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, Repository, Not, IsNull } from 'typeorm';
import {
  DEFAULT_TIER_DISTRIBUTION,
  derivePotentialLevel,
  YOUTH_POTENTIAL_BANDS,
  GAME_SETTINGS,
  MatchEntity,
  MatchStatus,
  MatchType,
  PlayerEntity,
  PlayerEventEntity,
  PlayerEventType,
  YouthMatchKind,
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
  TacticsPresetEntity,
  stripPlayerFromTeamTactics,
  TeamAcademyEntity,
  TeamEntity,
  Uuid,
  YouthFixtureRequestEntity,
  YouthOfferEntity,
  YouthOfferStatus,
  YouthTrainingLogEntity,
  YOUTH_SLOT_COUNT,
  YOUTH_TRAINING_FOCUSES,
  YOUTH_PHYSICAL_KEYS,
  canYouthPlayerTrainFocus,
  isYouthTrainingFocus,
  normalizeYouthTrainingFocus,
  calculatePlayerWageFromSkills,
  ratingProgress,
  applyRatingDelta,
  promotionRatingPoints,
  academyCapacity,
  calculatePlayerPWI,
  currentGameDay,
  currentSeasonWeek,
  endOfCurrentWeek,
  gameDayToDate,
  generateScoutCandidate,
  getSkillLevel,
  resolveGameStart,
  resolveInitDate,
  rollYouthCandidateExperience,
  fogAwareness,
  fogCurrentKnown,
  fogPotentialKnown,
  normalizeYouthFog,
  pickFogTarget,
  revealCurrent,
  revealPotential,
  youthReadiness,
  youthMatchKickoffAt,
  youthPoolCutoffAt,
  youthTacticsDeadlineAt,
  buildDefaultYouthLineup,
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
import {
  NotificationRedisService,
  NotificationType,
} from '../notification/notification-redis.service';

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
/** Independent gaussian baseline for scouted 15-16yo youth current skills:
 *  4-5 is mainstream (~68%), 2-3 (~16%) and 6-7 (~16%) are uncommon.
 *  `7.99` ceiling lets floored tier display reach 7 naturally without overflowing to 8. */
const YOUTH_CANDIDATE_CURRENT_MEAN = 5.0;
const YOUTH_CANDIDATE_CURRENT_STDDEV = 1.0;
const YOUTH_CANDIDATE_CURRENT_MAX = 7.99;
/** Founding XI keeps a modest ratio-based starting ability capped below scout prospects. */
const STARTER_SQUAD_CURRENT_MAX = 7;
const STARTER_SQUAD_CURRENT_STDDEV = 0.8;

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

export interface AcademySkillRevealDto {
  skill: string;
  side: 'current' | 'potential';
}

export interface AcademyPlayerDto {
  id: number;
  name: string;
  latinName: string | null;
  age: number;
  /** Days past the last birthday (0..76), so the roster can show 15y 23d. */
  ageDays: number;
  /** Canonical game-day when the youth joined the academy (preserved on promotion). */
  joinedTeamDay: number;
  /** UTC midnight ISO date corresponding to `joinedTeamDay`. */
  joinedAt: string;
  /** Whole game-days elapsed since `joinedTeamDay`. */
  daysAtClub: number;
  position: string | null;
  isGoalkeeper: boolean;
  /** Innate specialty, or null when he has none. */
  specialty: { code: string; tier: string | null } | null;
  /** Current injury, or null when fit (2026-11-23). */
  injury: { state: 'minor' | 'severe'; type: string; weeks: number } | null;
  /** 0-20 potential level (skill scale); null while still under fog. */
  potentialLevel: number | null;
  potentialKnown: boolean;
  slotIndex: number | null;
  awareness: number;
  skills: AcademySkillDto[];
  /** Skills newly revealed in the academy's latest settled training week. */
  recentReveals: AcademySkillRevealDto[];
  lastTraining: {
    season: number;
    week: number;
    skillKey: string | null;
    tp: number;
  } | null;
}

@Injectable()
export class AcademyService implements OnModuleInit {
  private gameStart: Date;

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
    @InjectRepository(StaffEntity)
    private readonly staffRepo: Repository<StaffEntity>,
    private readonly staffs: StaffsService,
    private readonly notifications: NotificationRedisService,
    @Optional()
    @InjectRepository(TacticsPresetEntity)
    private readonly presetRepo?: Repository<TacticsPresetEntity>,
  ) {
    this.gameStart = resolveGameStart(process.env.GAME_START_DATE);
  }

  /**
   * Same game clock as the global header (`GameStateService`): the
   * `system_config` row first, the env var only as fallback. Reading the env
   * alone put the academy on "S1 · W1" while the header showed the real week.
   */
  async onModuleInit(): Promise<void> {
    this.gameStart = await resolveInitDate(this.academyRepo.manager, process.env.GAME_START_DATE);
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
      const savedPlayers = await this.seedStarterSquad(team, academy);
      await this.seedDefaultYouthPreset(team, savedPlayers);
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
    // 2026-11-23: every academy starts at ★1 / 0 points, regardless of the
    // senior club's strength.
    const rating = 1;
    const capacity = academyCapacity(rating);
    const { season, week } = this.seasonWeek();
    const created = this.academyRepo.create({
      teamId: team.id,
      name: name.slice(0, ACADEMY_NAME_MAX),
      rating,
      ratingPoints: 0,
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
  ): Promise<YouthPlayerEntity[]> {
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
    return this.youthRepo.save(players);
  }

  /**
   * Create an initial default youth preset ("默认阵型", 4-4-2) right when the
   * academy is founded so the manager can load/edit it immediately in tactics
   * and matches have a valid youth default from week 1.
   */
  private async seedDefaultYouthPreset(
    team: TeamEntity,
    savedPlayers: YouthPlayerEntity[],
  ): Promise<void> {
    if (!this.presetRepo) return;
    const existing = await this.presetRepo.findOne({
      where: { teamId: team.id, isYouth: true, isDefault: true },
      select: ['id'],
    });
    if (existing) return;

    const defaultLineup = buildDefaultYouthLineup(savedPlayers, []);
    if (!defaultLineup) return;

    const preset = this.presetRepo.create({
      teamId: team.id,
      isYouth: true,
      isDefault: true,
      name: '默认阵型',
      formation: defaultLineup.formation,
      lineup: {} as Record<string, never>,
      lineupV2: defaultLineup.lineupV2,
      instructions: null,
      substitutions: null,
      pitchWidth: 'balanced',
      defensiveLine: 'mid',
      teamTactic: null,
      freeKickTakerId: null,
      penaltyTakerId: null,
    });
    await this.presetRepo.save(preset);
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
    // "Ready" counts only boys who may actually be promoted (17y 0d+): the
    // overview to-do reads this as "N players can be promoted now".
    const ready = readiness.filter(
      (r, i) => r.band === 'ready' && players[i].age >= YOUTH_PROMOTION_MIN_AGE,
    ).length;
    const caution = readiness.filter((r) => r.band === 'caution').length;
    const request = await this.findActiveRequest(team.id, season, week);
    const incoming = await this.requestRepo.find({
      where: { season, week, toTeamId: team.id, status: 'open' },
    });
    const requestTeams = await this.requestTeamSummaries([request, ...incoming]);
    const played = await this.hasPlayedYouthMatch(team.id, season, week);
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
        // Progress bar: this star's floor and the next star's threshold.
        ratingFloor: ratingProgress(academy.ratingPoints).floor,
        ratingNext: ratingProgress(academy.ratingPoints).next,
        capacity: academy.capacity,
        intakeBoom: false,
        season: {
          promotions: academy.seasonPromotions,
          starterApps: academy.seasonStarterApps,
          wins: academy.seasonYouthWins,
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
        trainingFocus: normalizeYouthTrainingFocus(academy.trainingFocus),
        foundedWeek: academy.foundedWeek,
        foundedAt: academy.createdAt ? academy.createdAt.toISOString() : null,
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
        request: request ? this.requestDto(request, requestTeams) : null,
        incoming: incoming.map((row) => this.requestDto(row, requestTeams)),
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
    const latestLogs = players.length
      ? await this.latestSettledLogs(
          team.id,
          players.map((p) => p.id),
        )
      : new Map<number, YouthTrainingLogEntity>();
    const slots = academy.slotPlayerIds ?? [];
    const bench = await this.seniorMedians(team.id);
    return players.map((player) => {
      const latestLog = latestLogs.get(player.id);
      return this.playerDto(
        player,
        slots.indexOf(player.id),
        latestLog,
        bench,
        this.extractLogReveals(latestLog),
      );
    });
  }

  async playerDetail(userId: Uuid, playerId: number) {
    const team = await this.ownedTeam(userId);
    const academy = await this.requireAcademy(team);
    const player = await this.requireYouth(team, playerId);
    const { season, week } = this.seasonWeek();
    const [history, latestSettled] = await Promise.all([
      this.logRepo.find({
        where: { playerId: player.id },
        order: { season: 'DESC', week: 'DESC' },
        take: 8,
      }),
      typeof this.logRepo.findOne === 'function'
        ? this.logRepo.findOne({
            where: { teamId: team.id },
            order: { season: 'DESC', week: 'DESC' },
            select: ['season', 'week'],
          })
        : Promise.resolve(null),
    ]);
    const latestPlayerLog =
      latestSettled &&
      history[0] &&
      history[0].season === latestSettled.season &&
      history[0].week === latestSettled.week
        ? history[0]
        : undefined;
    const slots = academy.slotPlayerIds ?? [];
    const bench = await this.seniorMedians(team.id);
    return {
      ...this.playerDto(
        player,
        slots.indexOf(player.id),
        history[0],
        bench,
        this.extractLogReveals(latestPlayerLog),
      ),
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
    const latestLog = await this.logRepo.findOne({
      where: { teamId: team.id },
      order: { season: 'DESC', week: 'DESC' },
      select: ['season', 'week'],
    });
    const latestWeekLogs = latestLog
      ? await this.logRepo.find({
          where: { teamId: team.id, season: latestLog.season, week: latestLog.week },
          order: { slotIndex: 'ASC', playerId: 'ASC' },
        })
      : [];
    const noteworthyLatest = latestWeekLogs
      .filter((row) => {
        if (row.slotIndex !== null) return true;
        const b = row.breakdown ?? null;
        return (
          (b?.revealedDetails?.length ?? 0) > 0 ||
          (b?.revealed?.length ?? 0) > 0
        );
      })
      .sort((a, b) => {
        if (a.slotIndex !== null && b.slotIndex !== null) return a.slotIndex - b.slotIndex;
        if (a.slotIndex !== null) return -1;
        if (b.slotIndex !== null) return 1;
        return a.playerId - b.playerId;
      });

    const ids = [
      ...new Set([
        ...logs.map((row) => row.playerId),
        ...noteworthyLatest.map((row) => row.playerId),
      ]),
    ];
    const people = ids.length
      ? await this.youthRepo.find({ where: { id: In(ids) }, withDeleted: true })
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

    const latestUpdate = latestLog && noteworthyLatest.length > 0
      ? {
          season: latestLog.season,
          week: latestLog.week,
          entries: noteworthyLatest.map((row) => {
            const player = byId.get(row.playerId) ?? null;
            const fog = player ? this.fogOf(player) : null;
            const b = row.breakdown ?? null;
            const rawReveals =
              b?.revealedDetails && b.revealedDetails.length > 0
                ? b.revealedDetails
                : (b?.revealed ?? []).map((skill) => ({
                    skill,
                    side: 'current' as const,
                  }));
            const reveals = rawReveals.map((item) => {
              let level: number | null = null;
              if (player && fog) {
                if (item.side === 'current' && fogCurrentKnown(fog, item.skill) >= 1) {
                  level = Math.floor(getSkillLevel(player.currentSkills, item.skill));
                } else if (item.side === 'potential' && fogPotentialKnown(fog, item.skill) >= 1) {
                  level = Math.floor(getSkillLevel(player.potentialSkills, item.skill));
                }
              }
              return { skill: item.skill, side: item.side, level };
            });

            const trainedCurrentKnown = Boolean(
              player && fog && row.skillKey && fogCurrentKnown(fog, row.skillKey) >= 1,
            );
            const trainedPotentialKnown = Boolean(
              player && fog && row.skillKey && fogPotentialKnown(fog, row.skillKey) >= 1,
            );
            const trainedCurrentLevel =
              trainedCurrentKnown && player && row.skillKey
                ? Math.floor(getSkillLevel(player.currentSkills, row.skillKey))
                : null;
            const trainedPotentialLevel =
              trainedPotentialKnown && player && row.skillKey
                ? Math.floor(getSkillLevel(player.potentialSkills, row.skillKey))
                : null;
            const leveledUp =
              typeof b?.skillFrom === 'number' &&
              typeof b?.skillTo === 'number' &&
              Math.floor(b.skillTo) > Math.floor(b.skillFrom);

            return {
              playerId: row.playerId,
              playerName: player?.name ?? null,
              latinName: player?.latinName ?? null,
              position: player?.position ?? null,
              inSlot: row.slotIndex !== null,
              slotIndex: row.slotIndex,
              skillKey: row.skillKey,
              exposureMinutes: row.exposureMinutes,
              leveledUp,
              trainedCurrentLevel,
              trainedPotentialLevel,
              reveals,
            };
          }),
        }
      : null;

    return {
      season,
      week,
      slotCount: YOUTH_SLOT_COUNT,
      slots: academy.slotPlayerIds ?? [],
      trainingFocus: normalizeYouthTrainingFocus(academy.trainingFocus),
      coach: academy.coachStaffId ? await this.staffSummary(academy.coachStaffId) : null,
      latestUpdate,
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
    await this.academyRepo.delete({ id: academy.id });
    return { closed: true };
  }

  /**
   * Public academy card (2026-11-23): what any signed-in manager may see of
   * another club's academy. Identity, rating, season counters, recent
   * scores and the roster's *names* — never skills, ceilings, fog,
   * readiness, slots or staff. A youth's ability is the one thing
   * the fog exists to hide, so it must not leak through a side door.
   */
  async publicView(academyId: number) {
    const academy = await this.academyRepo.findOneBy({ id: academyId });
    if (!academy) throw new NotFoundException('Academy not found');
    return this.publicPayload(academy);
  }

  /** Same card, addressed by the parent club (for the club page link). */
  async publicViewByTeam(teamId: number) {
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
    const { season, week } = this.seasonWeek();
    const [recent, upcoming] = await Promise.all([
      this.recentYouthMatches(academy.teamId),
      this.upcomingYouthMatch(academy.teamId, season, week),
    ]);
    const order = ['GK', 'LB', 'CB', 'RB', 'DM', 'CM', 'AM', 'LW', 'RW', 'ST'];
    const rank = (pos: string | null) => {
      const at = pos ? order.indexOf(pos) : -1;
      return at < 0 ? order.length : at;
    };
    const roster = players
      .map((p) => ({
        id: p.id,
        name: p.name,
        latinName: p.latinName ?? null,
        age: p.age,
        ageDays: p.daysAlive - p.age * GAME_SETTINGS.DAYS_PER_YEAR,
        position: p.position ?? null,
      }))
      .sort((a, b) => rank(a.position) - rank(b.position) || a.name.localeCompare(b.name));
    return {
      academy: {
        id: academy.id,
        name: academy.name ?? (team?.name ?? '') + ' Academy',
        rating: academy.rating,
        capacity: academy.capacity,
        foundedWeek: academy.foundedWeek,
        foundedAt: academy.createdAt ? academy.createdAt.toISOString() : null,
        season: {
          promotions: academy.seasonPromotions,
          wins: academy.seasonYouthWins,
        },
      },
      team: team ? { id: team.id, name: team.name, logoUrl: team.logoUrl ?? null } : null,
      roster,
      upcoming,
      recent,
    };
  }

  async setSlots(userId: Uuid, playerIds: number[], rawFocus?: unknown) {
    const team = await this.ownedTeam(userId);
    const academy = await this.requireAcademy(team);
    let focus = normalizeYouthTrainingFocus(academy.trainingFocus);
    if (rawFocus !== undefined) {
      if (!isYouthTrainingFocus(rawFocus)) {
        throw new BadRequestException(
          'trainingFocus must be one of: ' + YOUTH_TRAINING_FOCUSES.join(', '),
        );
      }
      focus = rawFocus;
    }
    const unique = [...new Set(playerIds)];
    if (unique.length > YOUTH_SLOT_COUNT) {
      throw new BadRequestException(
        'At most ' + YOUTH_SLOT_COUNT + ' players can hold a training slot',
      );
    }
    if (unique.length > 0) {
      const owned = await this.youthRepo.find({
        where: { id: In(unique), academyId: academy.id },
        select: ['id', 'isGoalkeeper'],
      });
      if (owned.length !== unique.length) {
        throw new BadRequestException('A slot player must be a youth player of your club');
      }
      for (const player of owned) {
        if (!canYouthPlayerTrainFocus(focus, player.isGoalkeeper)) {
          if (focus === 'goalkeeper') {
            throw new BadRequestException('Only goalkeepers can join goalkeeper training');
          }
          throw new BadRequestException('Goalkeepers cannot join attacking training');
        }
      }
    }
    academy.trainingFocus = focus;
    academy.slotPlayerIds = unique;
    await this.academyRepo.save(academy);
    return { slots: unique, trainingFocus: focus };
  }

  async setTrainingFocus(userId: Uuid, rawFocus: unknown) {
    if (!isYouthTrainingFocus(rawFocus)) {
      throw new BadRequestException(
        'trainingFocus must be one of: ' + YOUTH_TRAINING_FOCUSES.join(', '),
      );
    }
    const team = await this.ownedTeam(userId);
    const academy = await this.requireAcademy(team);
    const currentSlots = academy.slotPlayerIds ?? [];
    let nextSlots = currentSlots;
    if (currentSlots.length > 0) {
      const slottedPlayers = await this.youthRepo.find({
        where: { id: In(currentSlots), academyId: academy.id },
        select: ['id', 'isGoalkeeper'],
      });
      const allowedIds = new Set(
        slottedPlayers
          .filter((player) => canYouthPlayerTrainFocus(rawFocus, player.isGoalkeeper))
          .map((player) => player.id),
      );
      nextSlots = currentSlots.filter((id) => allowedIds.has(id));
    }
    academy.trainingFocus = rawFocus;
    academy.slotPlayerIds = nextSlots;
    await this.academyRepo.save(academy);
    return { trainingFocus: rawFocus, slots: nextSlots };
  }

  async fixtures(userId: Uuid) {
    const team = await this.ownedTeam(userId);
    await this.requireAcademy(team);
    const { season, week } = this.seasonWeek();
    const request = await this.findActiveRequest(team.id, season, week);
    const incoming = await this.requestRepo.find({
      where: { season, week, toTeamId: team.id, status: 'open' },
    });
    const requestTeams = await this.requestTeamSummaries([request, ...incoming]);
    const [recent, upcoming] = await Promise.all([
      this.recentYouthMatches(team.id),
      this.upcomingYouthMatch(team.id, season, week),
    ]);
    const kickoffAt = youthMatchKickoffAt(season, week, this.gameStart);
    const poolCutoffAt = youthPoolCutoffAt(season, week, this.gameStart);
    return {
      season,
      week,
      nextKickoffAt: kickoffAt.toISOString(),
      poolCutoffAt: poolCutoffAt.toISOString(),
      upcoming,
      request: request ? this.requestDto(request, requestTeams) : null,
      incoming: incoming.map((row) => this.requestDto(row, requestTeams)),
      recent,
    };
  }

  async createRequest(
    userId: Uuid,
    kind: 'pool' | 'invite',
    toTeamId?: number,
  ) {
    const team = await this.ownedTeam(userId);
    const academy = await this.requireAcademy(team);
    const { season, week } = this.seasonWeek();
    const now = new Date();
    const poolCutoff = youthPoolCutoffAt(season, week, this.gameStart);
    const tacticsDeadline = youthTacticsDeadlineAt(season, week, this.gameStart);
    if (kind === 'pool' && now >= poolCutoff) {
      throw new BadRequestException(
        'Pool registration closes 24 hours before kickoff',
      );
    }
    if (kind === 'invite' && now >= tacticsDeadline) {
      throw new BadRequestException(
        'This week’s youth match booking window has closed',
      );
    }
    const booked = await this.hasBookedYouthMatch(team.id, season, week);
    if (booked) throw new BadRequestException('Your academy already has a match this week');
    let target: TeamEntity | null = null;
    if (kind === 'invite') {
      if (!toTeamId) throw new BadRequestException('An invite needs a target team');
      if (toTeamId === team.id) throw new BadRequestException('You cannot invite yourself');
      target = await this.teamRepo.findOneBy({ id: toTeamId });
      if (!target) throw new NotFoundException('Team not found');
      const targetAcademy = await this.academyRepo.findOneBy({ teamId: toTeamId });
      if (!targetAcademy) {
        throw new BadRequestException('That club has no academy');
      }
      const targetBooked = await this.hasBookedYouthMatch(toTeamId, season, week);
      const targetActive = await this.findActiveRequest(toTeamId, season, week);
      if (
        targetBooked ||
        targetActive?.status === 'accepted' ||
        targetActive?.status === 'matched'
      ) {
        throw new BadRequestException('That academy already has a fixture scheduled this week');
      }
    }
    const existing = await this.findActiveRequest(team.id, season, week);
    if (existing) throw new BadRequestException('You already have a request this week');
    const created = this.requestRepo.create({
      season,
      week,
      fromTeamId: team.id,
      toTeamId: kind === 'invite' ? toTeamId : null,
      kind,
      status: 'open',
      matchId: null,
    });
    const saved = await this.requestRepo.save(created);
    if (kind === 'invite' && target?.userId) {
      await this.notifyFixtureInvite(target.userId, team, academy, saved);
    }
    const requestTeams = await this.requestTeamSummaries([saved]);
    return this.requestDto(saved, requestTeams);
  }

  async acceptRequest(userId: Uuid, id: number) {
    const team = await this.ownedTeam(userId);
    const academy = await this.requireAcademy(team);
    const request = await this.requestRepo.findOneBy({ id });
    if (!request) throw new NotFoundException('Request not found');
    if (request.toTeamId !== team.id) throw new ForbiddenException('Not your invite');
    if (request.status !== 'open') throw new BadRequestException('Request already resolved');
    const { season, week } = this.seasonWeek();
    if (request.season !== season || request.week !== week) {
      throw new BadRequestException('That invite has expired');
    }
    const now = new Date();
    const tacticsDeadline = youthTacticsDeadlineAt(season, week, this.gameStart);
    if (now >= tacticsDeadline) {
      throw new BadRequestException(
        'This week’s youth match booking window has closed',
      );
    }
    const [myBooked, senderBooked] = await Promise.all([
      this.hasBookedYouthMatch(team.id, season, week),
      this.hasBookedYouthMatch(request.fromTeamId, season, week),
    ]);
    if (myBooked) throw new BadRequestException('Your academy already has a match this week');
    if (senderBooked) {
      throw new BadRequestException('That academy already has a fixture scheduled this week');
    }
    const existing = await this.findActiveRequest(team.id, season, week);
    if (existing && existing.status !== 'declined') {
      throw new BadRequestException('You already have a request this week');
    }

    const scheduledAt = youthMatchKickoffAt(season, week, this.gameStart);
    const createdMatch = this.matchRepo.create({
      leagueId: null,
      season,
      week,
      homeTeamId: request.fromTeamId,
      awayTeamId: team.id,
      scheduledAt,
      status: MatchStatus.SCHEDULED,
      type: MatchType.FRIENDLY,
      isYouth: true,
      youthKind: YouthMatchKind.ACADEMY,
    });
    const savedMatch = await this.matchRepo.save(createdMatch);

    request.status = 'accepted';
    request.matchId = savedMatch.id;
    await this.requestRepo.save(request);

    const fromTeam = await this.teamRepo.findOneBy({ id: request.fromTeamId });
    if (fromTeam?.userId) {
      await this.notifyFixtureAccepted(fromTeam.userId, team, academy, request);
    }
    const requestTeams = await this.requestTeamSummaries([request]);
    return this.requestDto(request, requestTeams);
  }

  async declineRequest(userId: Uuid, id: number) {
    const team = await this.ownedTeam(userId);
    const request = await this.requestRepo.findOneBy({ id });
    if (!request) throw new NotFoundException('Request not found');
    if (request.toTeamId !== team.id) throw new ForbiddenException('Not your invite');
    request.status = 'declined';
    await this.requestRepo.save(request);
    return { success: true };
  }

  async cancelRequest(userId: Uuid, id: number) {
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
    const { season, week } = this.seasonWeek();

    const runPromotion = async (repos: {
      academyRepo: Repository<TeamAcademyEntity>;
      youthRepo: Repository<YouthPlayerEntity>;
      playerRepo: Repository<PlayerEntity>;
      playerEventRepo: Repository<PlayerEventEntity> | null;
      manager: EntityManager | null;
      useLock: boolean;
    }) => {
      const academy = repos.useLock
        ? await repos.academyRepo.findOne({
            where: { teamId: team.id },
            lock: { mode: 'pessimistic_write' },
          })
        : await repos.academyRepo.findOneBy({ teamId: team.id });
      if (!academy) {
        throw new BadRequestException('Academy has not been founded yet');
      }

      const youth = repos.useLock
        ? await repos.youthRepo.findOne({
            where: { id: playerId },
            lock: { mode: 'pessimistic_write' },
          })
        : await repos.youthRepo.findOneBy({ id: playerId });
      if (!youth) throw new NotFoundException('Player not found');
      if (youth.academyId !== academy.id) {
        throw new ForbiddenException('Not your youth player');
      }

      // 2026-11-23: promotion opens on the 17th birthday (17y 0d), not before.
      if (youth.age < YOUTH_PROMOTION_MIN_AGE) {
        throw new BadRequestException(
          'A youth can only be promoted from age ' + YOUTH_PROMOTION_MIN_AGE + ' (17y 0d)',
        );
      }

      // Preserve academy tenure so homegrown players don't suffer day-0 flipping
      // tax if promoted and sold after training in the academy.
      const joinedTeamDay = youth.createdAt
        ? currentGameDay(youth.createdAt)
        : currentGameDay();
      const senior = repos.playerRepo.create({
        teamId: team.id,
        motherClubId: team.id,
        name: youth.name,
        latinName: youth.latinName ?? null,
        nationality: youth.nationality ?? team.nationality ?? 'CN',
        country: youth.country || team.country || 'CN',
        createdDay: youth.createdDay,
        joinedTeamDay,
        isYouth: false,
        isGoalkeeper: youth.isGoalkeeper,
        position: youth.position ?? null,
        currentSkills: youth.currentSkills,
        potentialSkills: youth.potentialSkills,
        potentialAbility: youth.potentialAbility,
        coreSpecialty: youth.coreSpecialty ?? null,
        coreSpecialtyTier: (youth.coreSpecialtyTier ?? null) as PlayerEntity['coreSpecialtyTier'],
        currentWage: calculatePlayerWageFromSkills(
          youth.currentSkills,
          youth.isGoalkeeper,
          { isMotherClub: true },
        ),
        experience: youth.experience ?? 0,
        revealLevel: 0,
        revealedSkills: [],
        potentialRevealed: true,
        youthFog: {},
        academyProduct: true,
      });
      const savedSenior = await repos.playerRepo.save(senior);

      if (repos.playerEventRepo && savedSenior.id != null) {
        await repos.playerEventRepo.save(
          repos.playerEventRepo.create({
            playerId: savedSenior.id,
            season,
            date: new Date(),
            eventType: PlayerEventType.YOUTH_PROMOTION,
          }),
        );
      }

      await repos.youthRepo.softDelete({ id: youth.id });
      if (repos.manager) {
        await stripPlayerFromTeamTactics(repos.manager, team.id, youth.id, true);
      } else {
        await this.stripPlayerFromYouthPresets(team.id, youth.id);
      }

      // Remove the promoted youth from training slots on the SAME academy entity
      // before saving so we never overwrite the slot removal with a stale copy.
      academy.slotPlayerIds = (academy.slotPlayerIds ?? []).filter(
        (id) => id !== youth.id,
      );
      academy.seasonPromotions += 1;
      // Rating: paid once, at promotion — potential band + current ability.
      const bonus = promotionRatingPoints(
        derivePotentialLevel(
          youth.potentialSkills as unknown as Parameters<typeof derivePotentialLevel>[0],
        ),
        calculatePotentialAbility(
          youth.currentSkills as unknown as Parameters<typeof calculatePotentialAbility>[0],
          youth.isGoalkeeper,
        ),
      );
      const previousRating = academy.rating;
      const next = applyRatingDelta(academy.ratingPoints, bonus);
      academy.ratingPoints = next.ratingPoints;
      academy.rating = next.rating;
      academy.capacity = academyCapacity(next.rating);
      await repos.academyRepo.save(academy);

      return {
        academy,
        senior: savedSenior,
        bonus,
        deltaPoints: next.deltaPoints,
        previousRating,
        rating: next.rating,
        ratingPoints: next.ratingPoints,
      };
    };

    const txManager = this.academyRepo?.manager;
    const outcome =
      txManager && typeof txManager.transaction === 'function'
        ? await txManager.transaction((manager) =>
            runPromotion({
              academyRepo: manager.getRepository(TeamAcademyEntity),
              youthRepo: manager.getRepository(YouthPlayerEntity),
              playerRepo: manager.getRepository(PlayerEntity),
              playerEventRepo: manager.getRepository(PlayerEventEntity),
              manager,
              useLock: true,
            }),
          )
        : await runPromotion({
            academyRepo: this.academyRepo,
            youthRepo: this.youthRepo,
            playerRepo: this.playerRepo,
            playerEventRepo: null,
            manager: null,
            useLock: false,
          });

    // Notify only after the DB transaction has committed so a rolled-back
    // promotion never leaks into the inbox, and include the exact points gained.
    await this.announcePromotion(team, outcome.academy, outcome.senior, season, week, {
      bonus: outcome.bonus,
      deltaPoints: outcome.deltaPoints,
      previousRating: outcome.previousRating,
      rating: outcome.rating,
      ratingPoints: outcome.ratingPoints,
    });

    return {
      id: outcome.senior.id,
      isYouth: false,
      ratingPointsGained: outcome.deltaPoints,
      ratingPoints: outcome.ratingPoints,
      rating: outcome.rating,
    };
  }

  /**
   * The only trace a promotion leaves now (2026-11-23; hall of fame, debut
   * day and promises were removed): one inbox notice to the manager. Sent
   * after the rows are written; a failed send is logged, never rethrown.
   */
  private async announcePromotion(
    team: TeamEntity,
    academy: TeamAcademyEntity,
    player: PlayerEntity,
    season: number,
    week: number,
    ratingInfo: {
      bonus: number;
      deltaPoints: number;
      previousRating: number;
      rating: number;
      ratingPoints: number;
    },
  ) {
    if (!team.userId) return;
    const upgraded = ratingInfo.rating > ratingInfo.previousRating;
    const messageKey = upgraded
      ? 'notification.youthPromotedLevelUp'
      : ratingInfo.deltaPoints > 0
        ? 'notification.youthPromotedWithPoints'
        : 'notification.youthPromotedNoPoints';
    try {
      await this.notifications.create({
        userId: team.userId,
        type: NotificationType.YOUTH_PROMOTED,
        messageKey,
        data: {
          teamId: team.id,
          academyName: academy.name ?? team.name + ' Academy',
          playerId: player.id,
          playerName: player.name,
          season,
          week,
          points: ratingInfo.deltaPoints,
          bonus: ratingInfo.bonus,
          ratingPoints: ratingInfo.ratingPoints,
          previousRating: ratingInfo.previousRating,
          rating: ratingInfo.rating,
        },
      });
    } catch {
      // Inbox is decoration; the promotion itself already succeeded.
    }
  }

  /**
   * D12: releasing a youth is free (no fee, no severance). The row lives
   * in its own table, so he simply leaves the academy.
   */
  async release(userId: Uuid, playerId: number) {
    const team = await this.ownedTeam(userId);
    const academy = await this.requireAcademy(team);
    const player = await this.requireYouth(team, playerId);
    await this.youthRepo.softDelete({ id: player.id });
    await this.dropFromSlots(team.id, [player.id]);
    academy.slotPlayerIds = (academy.slotPlayerIds ?? []).filter(
      (id) => id !== player.id,
    );
    await this.academyRepo.save(academy);
    await this.stripPlayerFromYouthPresets(team.id, player.id);
    return { id: player.id, released: true };
  }

  private async stripPlayerFromYouthPresets(
    teamId: number,
    playerId: number,
  ): Promise<void> {
    const manager = this.presetRepo?.manager ?? this.academyRepo?.manager;
    if (!manager) return;
    await stripPlayerFromTeamTactics(manager, teamId, playerId, true);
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
    const takenNames = await this.academyNames(team, academy);
    await this.addCandidate(team, this.buildCandidateOnce(team, { takenNames }));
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
  async signCandidate(userId: Uuid, offerId: number) {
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
  async discardCandidate(userId: Uuid, offerId: number) {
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
    offerId: number,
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
    const isScoutCandidate = options.gaussianMean === undefined;
    const raw = generateScoutCandidate({
      tierDistribution: DEFAULT_TIER_DISTRIBUTION,
      algorithm: 'gaussian',
      // Scout intake uses `YOUTH_POTENTIAL_BANDS` (bulk centered around 11-13
      // skill potential) and an independent gaussian current-skill baseline
      // (4-5 mainstream, 2-3 and 6-7 uncommon) to keep fog-of-war suspense.
      // Founding XI passes its own `gaussianMean` and stays deliberately weaker.
      potentialBands: isScoutCandidate ? YOUTH_POTENTIAL_BANDS : undefined,
      gaussianMean: options.gaussianMean ?? 12,
      gaussianStdDev: options.gaussianStdDev ?? 2.5,
      impactCoefficients: SCOUT_IMPACT_COEFFICIENTS,
      currentRatio: [0.25, 0.45],
      currentMean: isScoutCandidate ? YOUTH_CANDIDATE_CURRENT_MEAN : undefined,
      currentStdDev: isScoutCandidate
        ? YOUTH_CANDIDATE_CURRENT_STDDEV
        : STARTER_SQUAD_CURRENT_STDDEV,
      currentMax: isScoutCandidate
        ? YOUTH_CANDIDATE_CURRENT_MAX
        : STARTER_SQUAD_CURRENT_MAX,
      excludeSetPiecesFromReveal: true,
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
    let latinName: string | null = raw.latinName ?? null;
    const taken = options.takenNames;
    for (let attempt = 0; taken?.has(name) && attempt < 12; attempt += 1) {
      const next = getRandomNameByNationality(nationality);
      name = next.fullName;
      latinName = next.latinName;
    }
    taken?.add(name);
    const potentialAbility = calculatePotentialAbility(
      raw.potentialSkills as unknown as Parameters<typeof calculatePotentialAbility>[0],
      raw.isGoalkeeper,
    );
    return this.youthRepo.create({
      academyId: null,
      name,
      latinName,
      nationality,
      country: nationality || 'CN',
      isGoalkeeper: raw.isGoalkeeper,
      currentSkills: raw.currentSkills,
      potentialSkills: raw.potentialSkills,
      // 2026-11-24: youth carry no position label. The generator's slot only
      // shapes the skill spread; first-team managers label seniors themselves.
      position: null,
      coreSpecialty: raw.coreSpecialty ?? null,
      coreSpecialtyTier: raw.coreSpecialtyTier ?? null,
      potentialAbility,
      createdDay,
      experience: rollYouthCandidateExperience(),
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
      boom: false,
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
      latinName: player.latinName ?? null,
      age: player.age,
      ageDays: player.daysAlive - player.age * GAME_SETTINGS.DAYS_PER_YEAR,
      position: player.position ?? null,
      isGoalkeeper: player.isGoalkeeper,
      specialty:
        player.specialtyRevealed && player.coreSpecialty
          ? { code: player.coreSpecialty, tier: player.coreSpecialtyTier ?? null }
          : null,
      potentialLevel: !player.potentialRevealed
        ? null
        : derivePotentialLevel(player.potentialSkills as never),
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
    let revealedSkill: {
      key: string;
      side: 'current' | 'potential';
      value: number;
    } | null = null;
    let revealedPotentialLevel: number | null = null;

    if (kind === 'physical') {
      // A fitness test reads what he can do today, never his ceiling.
      const fog = this.fogOf(player);
      const target =
        pickFogTarget(fog, YOUTH_PHYSICAL_KEYS) ??
        pickFogTarget(fog, keys);
      if (!target) throw new BadRequestException('Every skill is already known');
      player.youthFog = revealCurrent(fog, target).state;
      revealedSkill = {
        key: target,
        side: 'current',
        value: Math.floor(getSkillLevel(player.currentSkills, target)),
      };
    } else {
      if (player.potentialRevealed) {
        throw new BadRequestException('Potential is already known');
      }
      // A video review reads one ceiling (within this player's position skill pool)
      // and unlocks the overall potential level badge.
      const fog = this.fogOf(player);
      const target = pickFogTarget(fog, keys, Math.random, 'potential');
      if (target) {
        player.youthFog = revealPotential(fog, target).state;
        revealedSkill = {
          key: target,
          side: 'potential',
          value: Math.floor(getSkillLevel(player.potentialSkills, target)),
        };
      }
      player.potentialRevealed = true;
      revealedPotentialLevel = derivePotentialLevel(
        player.potentialSkills as unknown as Parameters<typeof derivePotentialLevel>[0],
      );
    }
    academy.obsPoints -= cost;
    await this.youthRepo.save(player);
    await this.academyRepo.save(academy);
    const detail = await this.playerDetail(userId, playerId);
    return {
      ...detail,
      observationPoints: academy.obsPoints,
      observationMax: academy.obsMax,
      revealed: {
        skill: revealedSkill,
        potentialLevel: revealedPotentialLevel,
      },
    };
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
      where: { id: academy.analystStaffId },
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
  private async staffSummary(staffId: number) {
    const staff = await this.staffRepo.findOne({ where: { id: staffId } });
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

  private async dropFromSlots(teamId: number, ids: number[]) {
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
  private async seniorMedians(teamId: number): Promise<Map<string, number>> {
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
      // Youth rows carry no form; 4.5 is the neutral value on the native 1-8.99 scale.
      const seniorish =
        'form' in player && typeof player.form === 'number'
          ? (player as PlayerEntity)
          : ({ ...player, form: 4.5 } as unknown as PlayerEntity);
      return calculatePlayerPWI(seniorish).pwi;
    } catch {
      return 0;
    }
  }

  /**
   * Load the latest settled training week's log rows for this academy,
   * keyed by playerId. Used so weekly training NEW badges persist from
   * Friday settlement all the way until the next training settlement.
   */
  private async latestSettledLogs(
    teamId: number,
    playerIds: number[],
  ): Promise<Map<number, YouthTrainingLogEntity>> {
    if (playerIds.length === 0 || typeof this.logRepo.findOne !== 'function') {
      return new Map();
    }
    const latest = await this.logRepo.findOne({
      where: { teamId },
      order: { season: 'DESC', week: 'DESC' },
      select: ['season', 'week'],
    });
    if (!latest) return new Map();
    const logs = await this.logRepo.find({
      where: {
        teamId,
        season: latest.season,
        week: latest.week,
        playerId: In(playerIds),
      },
    });
    return new Map(logs.map((row) => [row.playerId, row]));
  }

  private extractLogReveals(
    log: YouthTrainingLogEntity | undefined,
  ): AcademySkillRevealDto[] {
    const b = log?.breakdown ?? null;
    if (!b) return [];
    const raw: AcademySkillRevealDto[] =
      b.revealedDetails && b.revealedDetails.length > 0
        ? b.revealedDetails
        : (b.revealed ?? []).map((skill) => ({
            skill,
            side: 'current' as const,
          }));
    const seen = new Set<string>();
    const out: AcademySkillRevealDto[] = [];
    for (const item of raw) {
      if (!item?.skill) continue;
      const side: 'current' | 'potential' =
        item.side === 'potential' ? 'potential' : 'current';
      const dedupeKey = `${item.skill}:${side}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      out.push({ skill: item.skill, side });
    }
    return out;
  }

  private playerDto(
    player: YouthPlayerEntity,
    slotIndex: number,
    lastLog: YouthTrainingLogEntity | undefined,
    bench: Map<string, number>,
    recentReveals: AcademySkillRevealDto[] = [],
  ): AcademyPlayerDto {
    const keys = player.isGoalkeeper ? GK_KEYS : OUTFIELD_KEYS;
    const fog = this.fogOf(player);
    const joinedTeamDay = player.createdAt
      ? currentGameDay(player.createdAt)
      : currentGameDay();
    const joinedAt = gameDayToDate(joinedTeamDay).toISOString();
    const daysAtClub = Math.max(0, currentGameDay() - joinedTeamDay);
    return {
      id: player.id,
      name: player.name,
      latinName: player.latinName ?? null,
      age: player.age,
      ageDays: player.daysAlive - player.age * GAME_SETTINGS.DAYS_PER_YEAR,
      joinedTeamDay,
      joinedAt,
      daysAtClub,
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
      potentialLevel: !player.potentialRevealed
        ? null
        : derivePotentialLevel(player.potentialSkills as never),
      potentialKnown: player.potentialRevealed,
      slotIndex: slotIndex >= 0 ? slotIndex : null,
      awareness: fogAwareness(fog, keys),
      skills: keys.map((key) => this.skillDto(player, fog, key)),
      recentReveals: recentReveals.filter((item) => keys.includes(item.skill)),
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

  private hasPlayedYouthMatch(
    teamId: number,
    season: number,
    week: number,
  ): Promise<boolean> {
    return this.matchRepo.exists({
      where: [
        { season, week, isYouth: true, status: MatchStatus.COMPLETED, homeTeamId: teamId },
        { season, week, isYouth: true, status: MatchStatus.COMPLETED, awayTeamId: teamId },
      ],
    });
  }

  private hasBookedYouthMatch(
    teamId: number,
    season: number,
    week: number,
  ): Promise<boolean> {
    return this.matchRepo.exists({
      where: [
        { season, week, isYouth: true, status: Not(MatchStatus.CANCELLED), homeTeamId: teamId },
        { season, week, isYouth: true, status: Not(MatchStatus.CANCELLED), awayTeamId: teamId },
      ],
    });
  }

  private async upcomingYouthMatch(
    teamId: number,
    season: number,
    week: number,
  ) {
    const matches = await this.matchRepo.find({
      where: [
        {
          season,
          week,
          isYouth: true,
          status: In([MatchStatus.SCHEDULED, MatchStatus.TACTICS_LOCKED, MatchStatus.IN_PROGRESS]),
          homeTeamId: teamId,
        },
        {
          season,
          week,
          isYouth: true,
          status: In([MatchStatus.SCHEDULED, MatchStatus.TACTICS_LOCKED, MatchStatus.IN_PROGRESS]),
          awayTeamId: teamId,
        },
      ],
      order: { scheduledAt: 'ASC' },
      take: 1,
    });
    const match = matches[0];
    if (!match) return null;
    const isHome = match.homeTeamId === teamId;
    const opponentId = isHome ? match.awayTeamId : match.homeTeamId;
    const teams = await this.teamSummaries([match.homeTeamId, match.awayTeamId]);
    return {
      id: match.id,
      season: match.season,
      week: match.week,
      type: match.type,
      isYouth: true,
      kind: match.youthKind,
      status: match.status,
      scheduledAt: match.scheduledAt ? match.scheduledAt.toISOString() : null,
      tacticsLocked: Boolean(match.tacticsLocked),
      isHome,
      homeTeamId: match.homeTeamId,
      awayTeamId: match.awayTeamId,
      homeTeam: teams.get(match.homeTeamId) ?? null,
      awayTeam: teams.get(match.awayTeamId) ?? null,
      opponent: teams.get(opponentId) ?? null,
      homeScore: isHome ? (match.homeScore ?? null) : (match.awayScore ?? null),
      awayScore: isHome ? (match.awayScore ?? null) : (match.homeScore ?? null),
    };
  }

  private async findActiveRequest(
    teamId: number,
    season: number,
    week: number,
  ): Promise<YouthFixtureRequestEntity | null> {
    const rows = await this.requestRepo.find({
      where: [
        { season, week, fromTeamId: teamId },
        { season, week, toTeamId: teamId, status: In(['accepted', 'matched']) },
      ],
    });
    if (rows.length === 0) return null;
    return (
      rows.find((row) => row.status === 'accepted' || row.status === 'matched') ??
      rows.find((row) => row.status === 'open') ??
      rows[0]
    );
  }

  private async recentYouthMatches(teamId: number, take = 5) {
    const recent = await this.matchRepo.find({
      where: [
        { isYouth: true, status: MatchStatus.COMPLETED, homeTeamId: teamId },
        { isYouth: true, status: MatchStatus.COMPLETED, awayTeamId: teamId },
      ],
      order: { scheduledAt: 'DESC' },
      take,
    });
    const teamIds: number[] = [];
    for (const match of recent) {
      teamIds.push(match.homeTeamId, match.awayTeamId);
    }
    const teams = await this.teamSummaries(teamIds);
    return recent.map((match) => {
      const isHome = match.homeTeamId === teamId;
      const opponentId = isHome ? match.awayTeamId : match.homeTeamId;
      return {
        id: match.id,
        season: match.season,
        week: match.week,
        kind: match.youthKind,
        scheduledAt: match.scheduledAt ? match.scheduledAt.toISOString() : null,
        isHome,
        homeTeamId: match.homeTeamId,
        awayTeamId: match.awayTeamId,
        homeTeam: teams.get(match.homeTeamId) ?? null,
        awayTeam: teams.get(match.awayTeamId) ?? null,
        rawHomeScore: match.homeScore,
        rawAwayScore: match.awayScore,
        opponent: teams.get(opponentId) ?? null,
        homeScore: isHome ? match.homeScore : match.awayScore,
        awayScore: isHome ? match.awayScore : match.homeScore,
      };
    });
  }

  private async notifyFixtureInvite(
    targetUserId: string,
    fromTeam: TeamEntity,
    fromAcademy: TeamAcademyEntity,
    request: YouthFixtureRequestEntity,
  ) {
    try {
      await this.notifications.create({
        userId: targetUserId,
        type: NotificationType.YOUTH_FIXTURE_INVITE,
        messageKey: 'notification.youthFixtureInvite',
        data: {
          requestId: request.id,
          fromTeamId: fromTeam.id,
          teamName: fromTeam.name,
          academyName: fromAcademy.name ?? fromTeam.name + ' Academy',
          season: request.season,
          week: request.week,
        },
      });
    } catch {
      // Inbox is best-effort; the invite itself already succeeded.
    }
  }

  private async notifyFixtureAccepted(
    targetUserId: string,
    accepterTeam: TeamEntity,
    accepterAcademy: TeamAcademyEntity,
    request: YouthFixtureRequestEntity,
  ) {
    try {
      await this.notifications.create({
        userId: targetUserId,
        type: NotificationType.YOUTH_FIXTURE_ACCEPTED,
        messageKey: 'notification.youthFixtureAccepted',
        data: {
          requestId: request.id,
          matchId: request.matchId ?? null,
          fromTeamId: accepterTeam.id,
          teamName: accepterTeam.name,
          academyName: accepterAcademy.name ?? accepterTeam.name + ' Academy',
          season: request.season,
          week: request.week,
        },
      });
    } catch {
      // Inbox is best-effort; acceptance already succeeded.
    }
  }

  private async requestTeamSummaries(
    rows: Array<YouthFixtureRequestEntity | null | undefined>,
  ) {
    const ids: number[] = [];
    for (const row of rows) {
      if (!row) continue;
      ids.push(row.fromTeamId);
      if (row.toTeamId) ids.push(row.toTeamId);
    }
    return this.teamSummaries(ids);
  }

  private requestDto(
    row: YouthFixtureRequestEntity,
    teams?: Map<number, { id: number; name: string }>,
  ) {
    return {
      id: row.id,
      season: row.season,
      week: row.week,
      kind: row.kind,
      status: row.status,
      fromTeamId: row.fromTeamId,
      toTeamId: row.toTeamId,
      matchId: row.matchId ?? null,
      fromTeam: teams?.get(row.fromTeamId) ?? null,
      toTeam: row.toTeamId ? (teams?.get(row.toTeamId) ?? null) : null,
    };
  }


  private async teamSummaries(ids: number[]) {
    if (ids.length === 0) return new Map<number, { id: number; name: string }>();
    const teams = await this.teamRepo.find({ where: { id: In([...new Set(ids)]) } });
    return new Map(teams.map((team) => [team.id, { id: team.id, name: team.name }]));
  }
}