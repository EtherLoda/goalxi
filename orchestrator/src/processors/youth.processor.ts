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
  MatchStatus,
  MatchType,
  TeamAcademyEntity,
  TeamEntity,
  YouthFixtureRequestEntity,
  YouthMatchKind,
  YouthPlayerEntity,
  YouthTrainingLogEntity,
  calculatePlayerPWI,
  calculateYouthMatchExperience,
  computeYouthQuality,
  computeYouthTp,
  currentSeasonWeek,
  resolveGameStart,
  resolveInitDate,
  rollFocusTrainingSkill,
  normalizeYouthTrainingFocus,
  applyYouthTp,
  shouldPurgeYouth,
  pairPoolTeams,
  simulateYouthMatch,
  YouthPersonality,
  OUTFIELD_KEYS,
  GK_KEYS,
  applyTrainingFog,
  normalizeYouthFog,
  revealRandomFogTarget,
  unrevealedFogTargets,
  rollYouthInjury,
  weeklyRatingDelta,
  applyRatingDelta,
  academyCapacity,
} from '@goalxi/database';

/** A synthetic academy for BOT clubs, who never train youth (D2). */
const BOT_ACADEMY_STRENGTH = 45;
const LINEUP_SIZE = 11;
const FULL_MATCH_MINUTES = 90;

interface Side {
  teamId: number;
  starters: number[];
  squad: YouthPlayerEntity[];
  strength: number;
}

/** A youth who aged out this tick; carried out of the transaction for the inbox. */
interface Retiree {
  teamId: number;
  userId: string | null;
  academyName: string;
  playerName: string;
}

interface PlannedFixture {
  home: Side;
  away: Side;
  kind: YouthMatchKind;
  requestIds: number[];
}

function skillStrength(player: YouthPlayerEntity): number {
  try {
    // Youth rows have no form column; 4.5 is the neutral PWI input on the native 1-8.99 scale.
    return calculatePlayerPWI({ ...player, form: 4.5 } as any).weightedSum;
  } catch {
    return 30;
  }
}

/**
 * Pick the XI: the three training-slot players are forced in (otherwise
 * their week is silently wasted), the rest are the best available by
 * position-weighted skill sum. Deterministic for a given squad, so a
 * retried tick produces the same lineup.
 */
function pickLineup(squad: YouthPlayerEntity[], slotIds: number[]): number[] {
  // Injured boys sit out (2026-11-23): a slot holder who is injured plays 0
  // minutes and therefore earns 0 TP this week, exactly like an empty slot.
  const fit = squad.filter((player) => (player.injuryWeeks ?? 0) <= 0);
  const byId = new Map(fit.map((player) => [player.id, player]));
  const starters: number[] = [];
  for (const id of slotIds) {
    if (byId.has(id) && !starters.includes(id)) starters.push(id);
  }
  const rest = fit
    .filter((player) => !starters.includes(player.id))
    .sort((a, b) => skillStrength(b) - skillStrength(a) || a.id - b.id);
  for (const player of rest) {
    if (starters.length >= LINEUP_SIZE) break;
    starters.push(player.id);
  }
  return starters;
}

function sideStrength(squad: YouthPlayerEntity[], starters: number[]): number {
  const picked = squad.filter((player) => starters.includes(player.id));
  if (picked.length === 0) return 0;
  const total = picked.reduce((sum, player) => sum + skillStrength(player), 0);
  return Math.min(100, (total / picked.length) * 3);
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

    this.logger.info('[YouthSettlement] ' + JSON.stringify(result));
    return result;
  }

  private async settleWeek(
    manager: EntityManager,
    season: number,
    week: number,
  ): Promise<{ [key: string]: number | Retiree[] | undefined; retirees?: Retiree[] }> {
    const academyRepo = manager.getRepository(TeamAcademyEntity);
    const academies = await academyRepo.find();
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

    const botTeams = await manager.getRepository(TeamEntity).find({
      where: { isBot: true },
      order: { id: 'ASC' },
      take: 30,
    });

    // Injuries heal first: a boy with 1 week left was out *last* week and is
    // available again for this week's match.
    const healing = players.filter((player) => (player.injuryWeeks ?? 0) > 0);
    for (const player of healing) {
      player.injuryWeeks -= 1;
      if (player.injuryWeeks <= 0) {
        player.injuryWeeks = 0;
        player.injuryState = null;
        player.injuryType = null;
      }
    }
    if (healing.length > 0) await manager.getRepository(YouthPlayerEntity).save(healing);

    const sides = new Map<number, Side>();
    for (const academy of academies) {
      const squad = squadByTeam.get(academy.teamId) ?? [];
      const slotIds = academy.slotPlayerIds ?? [];
      const starters = pickLineup(squad, slotIds);
      sides.set(academy.teamId, {
        teamId: academy.teamId,
        starters,
        squad,
        strength: sideStrength(squad, starters),
      });
    }

    const fixtures = await this.planFixtures(
      manager,
      academies,
      academyByTeam,
      sides,
      botTeams,
      season,
      week,
    );

    let trained = 0;
    const winners = new Set<TeamAcademyEntity>();
    const wonThisWeek = new Set<number>();
    for (const fixture of fixtures) {
      const simulated = simulateYouthMatch({
        homeStrength: fixture.home.strength,
        awayStrength: fixture.away.strength,
      });

      const match = manager.getRepository(MatchEntity).create({
        leagueId: null,
        season,
        week,
        homeTeamId: fixture.home.teamId,
        awayTeamId: fixture.away.teamId,
        scheduledAt: new Date(),
        status: MatchStatus.COMPLETED,
        type: MatchType.FRIENDLY,
        isYouth: true,
        youthKind: fixture.kind,
        homeScore: simulated.homeGoals,
        awayScore: simulated.awayGoals,
        simulationCompletedAt: new Date(),
      });
      await manager.getRepository(MatchEntity).save(match);

      // M3 rating input: a youth win counts for the academy that won it.
      const winningTeamId =
        simulated.homeGoals > simulated.awayGoals
          ? fixture.home.teamId
          : simulated.awayGoals > simulated.homeGoals
            ? fixture.away.teamId
            : null;
      if (winningTeamId) {
        const winningAcademy = academyByTeam.get(winningTeamId);
        if (winningAcademy) {
          winningAcademy.seasonYouthWins += 1;
          winners.add(winningAcademy);
          wonThisWeek.add(winningAcademy.id);
        }
      }

      for (const side of [fixture.home, fixture.away]) {
        const academy = academyByTeam.get(side.teamId);
        if (!academy) continue;
        trained += await this.settleTeam(
          manager,
          academy,
          side,
          season,
          week,
        );
      }
    }

    // Weekly rating (2026-11-23): every academy, whether or not it played.
    // -3 decay, +5 per youth win (losses cost nothing),
    // +1 per graduate senior appearance since the last tick, at most 5.
    for (const academy of academies) {
      const delta = weeklyRatingDelta({
        wins: wonThisWeek.has(academy.id) ? 1 : 0,
        seniorApps: academy.weekSeniorApps ?? 0,
      });
      const next = applyRatingDelta(academy.ratingPoints, delta);
      academy.ratingPoints = next.ratingPoints;
      academy.rating = next.rating;
      academy.capacity = academyCapacity(next.rating);
      academy.weekSeniorApps = 0;
    }
    await academyRepo.save(academies);

    const retirees = await this.purgeGraduates(manager, academies);
    const purged = retirees.length;
    await this.purgeCandidates(manager);


    return {
      academies: academies.length,
      fixtures: fixtures.length,
      trained,
      purged,
      retirees,
    };
  }

  private async planFixtures(
    manager: EntityManager,
    academies: TeamAcademyEntity[],
    academyByTeam: Map<number, TeamAcademyEntity>,
    sides: Map<number, Side>,
    botTeams: TeamEntity[],
    season: number,
    week: number,
  ): Promise<PlannedFixture[]> {
    const fixtures: PlannedFixture[] = [];
    const booked = new Set<number>();
    const requestRepo = manager.getRepository(YouthFixtureRequestEntity);
    const requests = await requestRepo.find({ where: { season, week } });

    const acceptedInvites = requests
      .filter(
        (row) =>
          row.kind === 'invite' &&
          row.status === 'accepted' &&
          !!row.toTeamId &&
          academyByTeam.has(row.fromTeamId) &&
          academyByTeam.has(row.toTeamId),
      )
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());

    for (const invite of acceptedInvites) {
      const homeId = invite.fromTeamId;
      const awayId = invite.toTeamId!;
      if (booked.has(homeId) || booked.has(awayId)) continue;
      const home = sides.get(homeId);
      const away = sides.get(awayId);
      if (!home || !away) continue;
      booked.add(homeId);
      booked.add(awayId);
      fixtures.push({ home, away, kind: YouthMatchKind.ACADEMY, requestIds: [invite.id] });
    }

    const poolRows = requests.filter(
      (row) =>
        row.kind === 'pool' &&
        row.status === 'open' &&
        academyByTeam.has(row.fromTeamId) &&
        !booked.has(row.fromTeamId),
    );

    const { pairs } = pairPoolTeams(
      poolRows.map((row) => ({
        teamId: row.fromTeamId,
        rating: academyByTeam.get(row.fromTeamId)?.rating ?? 1,
        joinedAt: row.createdAt.getTime(),
      })),
    );

    const poolByTeam = new Map(poolRows.map((row) => [row.fromTeamId, row]));
    for (const [left, right] of pairs) {
      const rowA = poolByTeam.get(left.teamId);
      const rowB = poolByTeam.get(right.teamId);
      if (!rowA || !rowB) continue;
      if (booked.has(left.teamId) || booked.has(right.teamId)) continue;
      const home = sides.get(left.teamId);
      const away = sides.get(right.teamId);
      if (!home || !away) continue;
      booked.add(left.teamId);
      booked.add(right.teamId);
      fixtures.push({
        home,
        away,
        kind: YouthMatchKind.ACADEMY,
        requestIds: [rowA.id, rowB.id],
      });
    }

    const sparringIds = new Set<number>();
    for (const academy of academies) {
      if (booked.has(academy.teamId)) continue;
      const home = sides.get(academy.teamId);
      if (!home) continue;
      const opponent =
        botTeams.find((team) => team.id !== academy.teamId) ?? botTeams[0];
      if (!opponent) {
        this.logger.warn('[YouthSettlement] no BOT sparring partner available');
        continue;
      }
      const sparring: Side = {
        teamId: opponent.id,
        starters: [],
        squad: [],
        strength: BOT_ACADEMY_STRENGTH,
      };
      const requestId = poolByTeam.get(academy.teamId)?.id;
      sparringIds.add(academy.teamId);
      fixtures.push({
        home,
        away: sparring,
        kind: YouthMatchKind.SPARRING,
        requestIds: requestId ? [requestId] : [],
      });
    }

    const touchedIds = new Set(fixtures.flatMap((fixture) => fixture.requestIds));
    for (const row of requests) {
      if (!touchedIds.has(row.id)) continue;
      row.status = 'matched';
    }
    if (touchedIds.size > 0) {
      await requestRepo.save(requests.filter((row) => touchedIds.has(row.id)));
    }

    return fixtures;
  }

  private async settleTeam(
    manager: EntityManager,
    academy: TeamAcademyEntity,
    side: Side,
    season: number,
    week: number,
  ): Promise<number> {
    if (side.squad.length === 0) return 0;

    const coach = academy.coachStaffId
      ? await manager.getRepository('staff').findOne({
          where: { id: academy.coachStaffId },
        } as any)
      : null;
    const coachLevel = Number((coach as any)?.level ?? 0);

    const slotIds = (academy.slotPlayerIds ?? []).slice(0, 3);
    const trainingFocus = normalizeYouthTrainingFocus(academy.trainingFocus);
    const squadById = new Map(side.squad.map((player) => [player.id, player]));
    const logRepo = manager.getRepository(YouthTrainingLogEntity);
    const rows: YouthTrainingLogEntity[] = [];
    let trained = 0;

    // Pick one random non-slotted healthy player who still has at least one
    // hidden (skill, current|potential) entry to receive a bonus reveal.
    const nonSlottedCandidates = side.squad.filter((player) => {
      if (slotIds.includes(player.id)) return false;
      if ((player.injuryWeeks ?? 0) > 0) return false;
      const keys = player.isGoalkeeper ? GK_KEYS : OUTFIELD_KEYS;
      return unrevealedFogTargets(normalizeYouthFog(player.youthFog), keys).length > 0;
    });
    const bonusRevealPlayerId =
      nonSlottedCandidates.length > 0
        ? nonSlottedCandidates[Math.floor(Math.random() * nonSlottedCandidates.length)].id
        : null;

    for (const player of side.squad) {
      const slotIndex = slotIds.indexOf(player.id);
      const exposureMinutes = side.starters.includes(player.id)
        ? FULL_MATCH_MINUTES
        : 0;
      const skillKeys = player.isGoalkeeper ? GK_KEYS : OUTFIELD_KEYS;
      const fog = normalizeYouthFog(player.youthFog);

      // Youth match experience: 0.1 XP per full 90-minute match, granted to
      // every starter regardless of training-slot assignment.
      if (exposureMinutes > 0) {
        const youthXp = calculateYouthMatchExperience(exposureMinutes);
        player.experience =
          Math.round(((player.experience ?? 0) + youthXp) * 1000) / 1000;
      }

      if (slotIndex < 0) {
        const bonusReveal =
          player.id === bonusRevealPlayerId
            ? revealRandomFogTarget(fog, skillKeys)
            : null;
        if (bonusReveal?.revealed) {
          player.youthFog = bonusReveal.state;
        }
        if (exposureMinutes > 0 || bonusReveal?.revealed) {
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

      // Roll one skill from the academy's chosen weekly training focus category.
      const skillKey = rollFocusTrainingSkill(trainingFocus, player.isGoalkeeper);
      const gain = applyYouthTp(player.currentSkills, player.potentialSkills, skillKey, tp.tp);

      const trainingFog = applyTrainingFog(fog, skillKey, skillKeys);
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

    // Match injuries (blueprint 4.6): each starter rolls once. Rolled after
    // training so this week's TP is unaffected; the boy misses the coming
    // week(s) instead.
    const injured: YouthPlayerEntity[] = [];
    for (const id of side.starters) {
      const player = squadById.get(id);
      if (!player) continue;
      const roll = rollYouthInjury();
      if (!roll) continue;
      player.injuryWeeks = roll.weeks;
      player.injuryState = roll.state;
      player.injuryType = roll.type;
      injured.push(player);
    }
    if (injured.length > 0) await manager.getRepository(YouthPlayerEntity).save(injured);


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
