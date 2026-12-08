import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Injectable, Inject, OnModuleInit } from '@nestjs/common';
import { LOGGER_SERVICE, PinoLoggerService } from '@goalxi/logger';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, IsNull } from 'typeorm';
import { Job } from 'bullmq';
import { NotificationService, NotificationType } from '../notification/notification.service';
import {
  GAME_SETTINGS,
  MatchEntity,
  MatchEventEntity,
  MatchStatus,
  MatchTacticsEntity,
  TeamAcademyEntity,
  TeamEntity,
  YouthPlayerEntity,
  YouthTrainingLogEntity,
  computeYouthQuality,
  computeYouthTp,
  currentSeasonWeek,
  resolveGameStart,
  resolveInitDate,
  rollFocusTrainingSkill,
  normalizeYouthTrainingFocus,
  applyYouthTp,
  shouldPurgeYouth,
  YouthPersonality,
  OUTFIELD_KEYS,
  GK_KEYS,
  applyTrainingFog,
  normalizeYouthFog,
  revealRandomFogTarget,
  unrevealedFogTargets,
  weeklyRatingDelta,
  applyRatingDelta,
  academyCapacity,
} from '@goalxi/database';

const FULL_MATCH_MINUTES = 90;

/** A youth who aged out this tick; carried out of the transaction for the inbox. */
interface Retiree {
  teamId: number;
  userId: string | null;
  academyName: string;
  playerName: string;
}

/** Weekly academy rating settlement outcome; notified only after transaction commit. */
interface RatingNotice {
  teamId: number;
  userId: string | null;
  academyName: string;
  deltaPoints: number;
  ratingPoints: number;
  previousRating: number;
  rating: number;
}

/**
 * Compute real minutes played per youth player across a completed youth match,
 * plus the set of players who suffered an injury during the match.
 */
function computeYouthMatchMinutes(
  match: MatchEntity,
  tactics: MatchTacticsEntity[],
  events: MatchEventEntity[],
): { minutesByPlayer: Map<number, number>; injuredInMatch: Set<number> } {
  const finalMinute = match.hasExtraTime
    ? 120 + (match.extraTimeSecondHalfInjury ?? 0)
    : 90 + (match.secondHalfInjuryTime ?? 0);

  const substitutedOut = new Map<number, number>();
  const substitutedIn = new Map<number, number>();
  const sentOff = new Map<number, number>();
  const injuredInMatch = new Set<number>();

  for (const event of events) {
    const type = (event.typeName || '').toLowerCase();
    const data = (event.data ?? {}) as Record<string, any>;
    if (type === 'substitution') {
      const outId = Number(data.playerId ?? event.playerId);
      const inId = Number(data.substitutedPlayerId ?? event.relatedPlayerId);
      if (Number.isInteger(outId) && outId > 0) {
        substitutedOut.set(outId, event.minute);
      }
      if (Number.isInteger(inId) && inId > 0) {
        substitutedIn.set(inId, event.minute);
      }
    } else if (type === 'red_card') {
      const pid = Number(event.playerId);
      if (Number.isInteger(pid) && pid > 0) {
        sentOff.set(pid, event.minute);
      }
    } else if (type === 'injury') {
      const pid = Number(data.injuryData?.playerId ?? event.playerId);
      if (Number.isInteger(pid) && pid > 0) {
        injuredInMatch.add(pid);
      }
    }
  }

  const minutesByPlayer = new Map<number, number>();
  const addMinutes = (pid: number, mins: number) => {
    if (pid <= 0 || mins <= 0) return;
    const clamped = Math.min(FULL_MATCH_MINUTES, mins);
    minutesByPlayer.set(
      pid,
      Math.min(FULL_MATCH_MINUTES, (minutesByPlayer.get(pid) ?? 0) + clamped),
    );
  };

  for (const row of tactics) {
    if (row.teamId === match.homeTeamId && match.homeForfeit) continue;
    if (row.teamId === match.awayTeamId && match.awayForfeit) continue;
    const lineup = row.lineupV2 ?? {};
    for (const [slot, pid] of Object.entries(lineup)) {
      if (slot.startsWith('BENCH_')) continue;
      if (typeof pid !== 'number' || pid <= 0) continue;
      const exitMin = substitutedOut.get(pid) ?? sentOff.get(pid) ?? finalMinute;
      addMinutes(pid, Math.max(0, exitMin));
    }
  }

  for (const [pid, inMinute] of substitutedIn.entries()) {
    const exitMin = substitutedOut.get(pid) ?? sentOff.get(pid) ?? finalMinute;
    addMinutes(pid, Math.max(0, exitMin - inMinute));
  }

  return { minutesByPlayer, injuredInMatch };
}

@Injectable()
@Processor('youth-settlement')
export class YouthSettlementProcessor extends WorkerHost implements OnModuleInit {
  private gameStart: Date;

  constructor(
    @Inject(LOGGER_SERVICE)
    private readonly logger: PinoLoggerService,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly notifications: NotificationService,
  ) {
    super();
    this.gameStart = resolveGameStart(process.env.GAME_START_DATE);
  }

  /**
   * Same game clock as the global header (`GameStateService`): the
   * `system_config` row first, the env var only as fallback. Reading the env
   * alone put the academy on "S1 · W1" while the header showed the real week.
   */
  async onModuleInit(): Promise<void> {
    this.gameStart = await resolveInitDate(this.dataSource.manager, process.env.GAME_START_DATE);
  }

  async process(job: Job<{ season?: number; week?: number }>): Promise<any> {
    const { season, week } =
      job.data?.season && job.data?.week
        ? { season: job.data.season, week: job.data.week }
        : currentSeasonWeek(new Date(), this.gameStart);

    this.logger.info(
      '[YouthSettlement] Tick for season ' + season + ', week ' + week,
    );

    const result = await this.dataSource.transaction(async (manager) =>
      this.settleWeek(manager, season, week),
    );

    // Inbox writes go to Redis, so they run only after the transaction has
    // committed: a rolled-back tick must not announce a retirement that
    // never happened. A failed send is logged, never rethrown.
    for (const retiree of result.retirees ?? []) {
      if (!retiree.userId) continue;
      try {
        await this.notifications.create(
          retiree.userId,
          NotificationType.YOUTH_RETIRED,
          'notification.youthRetired',
          {
            teamId: retiree.teamId,
            academyName: retiree.academyName,
            playerName: retiree.playerName,
            season,
            week,
          },
        );
      } catch (err) {
        this.logger.error('[YouthSettlement] retirement notice failed: ' + String(err));
      }
    }

    for (const notice of result.ratingNotices ?? []) {
      if (!notice.userId || notice.deltaPoints === 0) continue;
      const upgraded = notice.rating > notice.previousRating;
      const downgraded = notice.rating < notice.previousRating;
      const messageKey = upgraded
        ? 'notification.academyRatingUpgraded'
        : downgraded
          ? 'notification.academyRatingDowngraded'
          : notice.deltaPoints > 0
            ? 'notification.academyRatingIncreased'
            : 'notification.academyRatingDecreased';
      try {
        await this.notifications.create(
          notice.userId,
          NotificationType.ACADEMY_RATING_CHANGED,
          messageKey,
          {
            teamId: notice.teamId,
            academyName: notice.academyName,
            delta: Math.abs(notice.deltaPoints),
            signedDelta: notice.deltaPoints,
            ratingPoints: notice.ratingPoints,
            previousRating: notice.previousRating,
            rating: notice.rating,
            season,
            week,
          },
        );
      } catch (err) {
        this.logger.error('[YouthSettlement] rating notice failed: ' + String(err));
      }
    }

    this.logger.info('[YouthSettlement] ' + JSON.stringify(result));
    return result;
  }

  private async settleWeek(
    manager: EntityManager,
    season: number,
    week: number,
  ): Promise<{
    [key: string]: number | Retiree[] | RatingNotice[] | undefined;
    retirees?: Retiree[];
    ratingNotices?: RatingNotice[];
  }> {
    const academyRepo = manager.getRepository(TeamAcademyEntity);
    // Lock academy rows in deterministic id order so concurrent promotions or
    // senior-match appearance updates cannot be clobbered by our end-of-tick save.
    const academies = await academyRepo.find({
      order: { id: 'ASC' },
      lock: { mode: 'pessimistic_write' },
    });
    if (academies.length === 0) {
      return { academies: 0, fixtures: 0, trained: 0, purged: 0 };
    }

    const academyByTeam = new Map(academies.map((academy) => [academy.teamId, academy]));
    const teamIds = academies.map((academy) => academy.teamId);

    const logRepo = manager.getRepository(YouthTrainingLogEntity);
    const alreadySettled = await logRepo.count({
      where: { season, week, teamId: In(teamIds) },
    });
    if (alreadySettled > 0) {
      this.logger.warn(
        '[YouthSettlement] week already settled, skipping (' + alreadySettled + ' log rows)',
      );
      return { academies: academies.length, fixtures: 0, trained: 0, purged: 0 };
    }

    const academyIds = academies.map((academy) => academy.id);
    const players = await manager.getRepository(YouthPlayerEntity).find({
      where: { academyId: In(academyIds) },
    });
    const squadByTeam = new Map<number, YouthPlayerEntity[]>();
    for (const player of players) {
      if (!player.academyId) continue;
      const owner = academies.find((row) => row.id === player.academyId);
      if (!owner) continue;
      const squad = squadByTeam.get(owner.teamId) ?? [];
      squad.push(player);
      squadByTeam.set(owner.teamId, squad);
    }

    // Load real completed youth matches played this week (scheduled on Wednesday
    // via direct invites or hourly pool matchmaking; academies that did not book
    // a match receive 0 exposure minutes this week).
    const completedMatches = await manager.getRepository(MatchEntity).find({
      where: { season, week, isYouth: true, status: MatchStatus.COMPLETED },
    });

    const matchIds = completedMatches.map((m) => m.id);
    const [allTactics, allEvents] = matchIds.length
      ? await Promise.all([
          manager.getRepository(MatchTacticsEntity).find({
            where: { matchId: In(matchIds) },
          }),
          manager.getRepository(MatchEventEntity).find({
            where: { matchId: In(matchIds) },
          }),
        ])
      : [[], []];

    const tacticsByMatch = new Map<number, MatchTacticsEntity[]>();
    for (const t of allTactics) {
      const list = tacticsByMatch.get(t.matchId) ?? [];
      list.push(t);
      tacticsByMatch.set(t.matchId, list);
    }
    const eventsByMatch = new Map<number, MatchEventEntity[]>();
    for (const e of allEvents) {
      const list = eventsByMatch.get(e.matchId) ?? [];
      list.push(e);
      eventsByMatch.set(e.matchId, list);
    }

    const minutesByPlayer = new Map<number, number>();
    const injuredThisWeek = new Set<number>();
    const wonThisWeek = new Set<number>();

    for (const match of completedMatches) {
      const { minutesByPlayer: matchMins, injuredInMatch } =
        computeYouthMatchMinutes(
          match,
          tacticsByMatch.get(match.id) ?? [],
          eventsByMatch.get(match.id) ?? [],
        );
      for (const [pid, mins] of matchMins.entries()) {
        minutesByPlayer.set(
          pid,
          Math.min(FULL_MATCH_MINUTES, (minutesByPlayer.get(pid) ?? 0) + mins),
        );
      }
      for (const pid of injuredInMatch) {
        injuredThisWeek.add(pid);
      }

      const homeScore = match.homeScore ?? 0;
      const awayScore = match.awayScore ?? 0;
      const winningTeamId =
        homeScore > awayScore
          ? match.homeTeamId
          : awayScore > homeScore
            ? match.awayTeamId
            : null;
      if (winningTeamId) {
        const winningAcademy = academyByTeam.get(winningTeamId);
        if (winningAcademy) {
          winningAcademy.seasonYouthWins += 1;
          wonThisWeek.add(winningAcademy.id);
        }
      }
    }

    // Heal prior-week injuries: skip players who just picked up an injury in
    // this week's Wednesday match so a 1-week injury sits out next week.
    const healing = players.filter(
      (player) => (player.injuryWeeks ?? 0) > 0 && !injuredThisWeek.has(player.id),
    );
    for (const player of healing) {
      player.injuryWeeks -= 1;
      if (player.injuryWeeks <= 0) {
        player.injuryWeeks = 0;
        player.injuryState = null;
        player.injuryType = null;
      }
    }
    if (healing.length > 0) {
      await manager.getRepository(YouthPlayerEntity).save(healing);
    }

    let trained = 0;
    for (const academy of academies) {
      const squad = squadByTeam.get(academy.teamId) ?? [];
      trained += await this.settleTeam(
        manager,
        academy,
        squad,
        minutesByPlayer,
        season,
        week,
      );
    }

    // Weekly rating (2026-11-23): every academy, whether or not it played.
    // -3 decay, +5 per youth win (losses cost nothing),
    // +1 per graduate senior appearance since the last tick, at most 5.
    const ownerTeams = await manager.getRepository(TeamEntity).find({
      where: { id: In(teamIds) },
      select: ['id', 'name', 'userId', 'isBot'],
    });
    const ownerTeamById = new Map<number, TeamEntity>(
      ownerTeams.map((team) => [team.id, team]),
    );
    const ratingNotices: RatingNotice[] = [];
    for (const academy of academies) {
      const previousRating = academy.rating;
      const delta = weeklyRatingDelta({
        wins: wonThisWeek.has(academy.id) ? 1 : 0,
        seniorApps: academy.weekSeniorApps ?? 0,
      });
      const next = applyRatingDelta(academy.ratingPoints, delta);
      academy.ratingPoints = next.ratingPoints;
      academy.rating = next.rating;
      academy.capacity = academyCapacity(next.rating);
      academy.weekSeniorApps = 0;

      const ownerTeam = ownerTeamById.get(academy.teamId);
      if (
        ownerTeam &&
        !ownerTeam.isBot &&
        ownerTeam.userId &&
        next.deltaPoints !== 0
      ) {
        ratingNotices.push({
          teamId: academy.teamId,
          userId: ownerTeam.userId,
          academyName: academy.name || (ownerTeam.name ?? '') + ' Academy',
          deltaPoints: next.deltaPoints,
          ratingPoints: next.ratingPoints,
          previousRating,
          rating: next.rating,
        });
      }
    }
    await academyRepo.save(academies);

    const retirees = await this.purgeGraduates(manager, academies);
    const purged = retirees.length;
    await this.purgeCandidates(manager);

    return {
      academies: academies.length,
      fixtures: completedMatches.length,
      trained,
      purged,
      retirees,
      ratingNotices,
    };
  }

  private async settleTeam(
    manager: EntityManager,
    academy: TeamAcademyEntity,
    squad: YouthPlayerEntity[],
    minutesByPlayer: Map<number, number>,
    season: number,
    week: number,
  ): Promise<number> {
    if (squad.length === 0) return 0;

    const coach = academy.coachStaffId
      ? await manager.getRepository('staff').findOne({
          where: { id: academy.coachStaffId },
        } as any)
      : null;
    const coachLevel = Number((coach as any)?.level ?? 0);

    const slotIds = (academy.slotPlayerIds ?? []).slice(0, 3);
    const trainingFocus = normalizeYouthTrainingFocus(academy.trainingFocus);
    const logRepo = manager.getRepository(YouthTrainingLogEntity);
    const rows: YouthTrainingLogEntity[] = [];
    let trained = 0;

    // Pick one random non-slotted player who played in this week's match and
    // still has at least one hidden (skill, current|potential) entry.
    const nonSlottedCandidates = squad.filter((player) => {
      if (slotIds.includes(player.id)) return false;
      if ((minutesByPlayer.get(player.id) ?? 0) <= 0) return false;
      const keys = player.isGoalkeeper ? GK_KEYS : OUTFIELD_KEYS;
      return unrevealedFogTargets(normalizeYouthFog(player.youthFog), keys).length > 0;
    });
    const bonusRevealPlayerId =
      nonSlottedCandidates.length > 0
        ? nonSlottedCandidates[Math.floor(Math.random() * nonSlottedCandidates.length)].id
        : null;

    for (const player of squad) {
      const slotIndex = slotIds.indexOf(player.id);
      const exposureMinutes = Math.min(
        FULL_MATCH_MINUTES,
        minutesByPlayer.get(player.id) ?? 0,
      );
      const skillKeys = player.isGoalkeeper ? GK_KEYS : OUTFIELD_KEYS;
      const fog = normalizeYouthFog(player.youthFog);

      if (slotIndex < 0) {
        const bonusReveal =
          player.id === bonusRevealPlayerId
            ? revealRandomFogTarget(fog, skillKeys)
            : null;
        if (bonusReveal?.revealed) {
          player.youthFog = bonusReveal.state;
          await manager.getRepository(YouthPlayerEntity).save(player);
        }
        rows.push(
          logRepo.create({
            playerId: player.id,
            teamId: academy.teamId,
            season,
            week,
            slotIndex: null,
            skillKey: null,
            exposureMinutes,
            tpGranted: 0,
            breakdown: {
              reason: 'not-in-slot',
              ...(bonusReveal?.revealed
                ? {
                    revealed: [bonusReveal.revealed.skill],
                    revealedDetails: [bonusReveal.revealed],
                  }
                : {}),
            },
          }),
        );
        continue;
      }

      const { quality, academy: academyMultiplier, personality, coach: coachMultiplier } =
        computeYouthQuality({
          academyRating: academy.rating,
          personality: 'balanced' as YouthPersonality,
          coachLevel,
        });

      const exactAge =
        typeof player.daysAlive === 'number' && Number.isFinite(player.daysAlive)
          ? player.daysAlive / GAME_SETTINGS.DAYS_PER_YEAR
          : player.age;
      const tp = computeYouthTp({
        age: exactAge,
        quality,
        exposure: exposureMinutes / FULL_MATCH_MINUTES,
      });

      // Roll one skill from the academy's chosen weekly training focus category,
      // weighted by the player's position group.
      const skillKey = rollFocusTrainingSkill(
        trainingFocus,
        player.isGoalkeeper,
        player.position,
      );
      const gain = applyYouthTp(player.currentSkills, player.potentialSkills, skillKey, tp.tp);

      const trainingFog =
        exposureMinutes > 0
          ? applyTrainingFog(fog, skillKey, skillKeys)
          : { state: fog, revealed: null };
      player.youthFog = trainingFog.state;

      if (tp.tp > 0) trained += 1;

      rows.push(
        logRepo.create({
          playerId: player.id,
          teamId: academy.teamId,
          season,
          week,
          slotIndex,
          skillKey,
          exposureMinutes,
          tpGranted: tp.tp,
          breakdown: {
            base: tp.base,
            ageFactor: tp.ageFactor,
            quality,
            exposure: tp.exposure,
            cap: tp.cap,
            cappedBy: Math.max(0, Math.round((tp.raw - tp.tp) * 100) / 100),
            capped: tp.capped,
            academy: academyMultiplier,
            personality,
            coach: coachMultiplier,
            skillFrom: gain.from,
            skillTo: gain.to,
            spent: gain.spent,
            revealed: trainingFog.revealed ? [trainingFog.revealed.skill] : [],
            revealedDetails: trainingFog.revealed ? [trainingFog.revealed] : [],
          },
        }),
      );

      await manager.getRepository(YouthPlayerEntity).save(player);
    }

    if (rows.length > 0) await logRepo.save(rows);

    return trained;
  }

  /**
   * D19: a youth who has turned 17 leaves the academy the same week. Rows
   * live in `youth_player` now, so ageing out deletes the row instead of
   * detaching a senior row.
   */
  /**
   * D19 (revised 2026-11-23): a youth still in the academy on his 19th
   * birthday has not been offered a first-team contract and gives up the
   * game. His row is deleted, he leaves the training slots, and the club is
   * told through its inbox (sent by `process` after the commit). The
   * retirement copy names the academy and the boy, so both are captured
   * here while the rows still exist.
   */
  private async purgeGraduates(
    manager: EntityManager,
    academies: TeamAcademyEntity[],
  ): Promise<Retiree[]> {
    const academyIds = academies.map((academy) => academy.id);
    if (academyIds.length === 0) return [];
    const players = await manager.getRepository(YouthPlayerEntity).find({
      where: { academyId: In(academyIds) },
    });
    const leaving = players.filter((player) => shouldPurgeYouth(player.age));
    if (leaving.length === 0) return [];

    const purgedIds = leaving.map((player) => player.id);
    await manager.getRepository(YouthPlayerEntity).delete({ id: In(purgedIds) });

    const teams = await manager.getRepository(TeamEntity).find({
      where: { id: In([...new Set(academies.map((academy) => academy.teamId))]) },
      select: ['id', 'name', 'userId'],
    });
    const teamById = new Map<number, TeamEntity>(teams.map((team) => [team.id, team]));
    const academyById = new Map(academies.map((academy) => [academy.id, academy]));

    for (const academy of academies) {
      const ids = academy.slotPlayerIds ?? [];
      const remaining = ids.filter((id) => !purgedIds.includes(id));
      if (remaining.length !== ids.length) {
        academy.slotPlayerIds = remaining;
        await manager.getRepository(TeamAcademyEntity).save(academy);
      }
    }

    return leaving.map((player) => {
      const academy = player.academyId ? academyById.get(player.academyId) : undefined;
      const team = academy ? teamById.get(academy.teamId) : undefined;
      return {
        teamId: academy?.teamId ?? 0,
        userId: team?.userId ?? null,
        academyName: academy?.name || (team?.name ?? '') + ' Academy',
        playerName: player.name,
      };
    });
  }

  /**
   * Scouting candidates live outside any academy (`academy_id IS NULL`) and
   * are only good for the week they were called in, so the weekly tick clears
   * whatever the manager never signed.
   */
  private async purgeCandidates(manager: EntityManager) {
    await manager
      .getRepository(YouthPlayerEntity)
      .delete({ academyId: IsNull() });
  }
}
