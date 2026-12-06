import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, In, IsNull, Not } from 'typeorm';
import { LOGGER_SERVICE, PinoLoggerService } from '@goalxi/logger';
import {
  GAME_SETTINGS,
  MatchEntity,
  MatchStatus,
  MatchType,
  TeamAcademyEntity,
  TeamEntity,
  YouthFixtureRequestEntity,
  YouthMatchKind,
  currentSeasonWeek,
  pairPoolTeams,
  resolveGameStart,
  resolveInitDate,
  youthMatchKickoffAt,
  youthPoolCutoffAt,
} from '@goalxi/database';
import { CronLocked } from '../common/cron-lock/cron-lock.decorator';
import { CronLockService } from '../common/cron-lock/cron-lock.service';

/**
 * Hourly youth matchmaking pool scheduler.
 *
 * - Runs every hour (`0 0 * * * *` UTC).
 * - Pairs open `kind = 'pool'` requests for the current `(season, week)` by
 *   closest academy rating and immediately creates `MatchEntity(status=SCHEDULED)`
 *   rows scheduled for Wednesday 06:00 UTC (14:00 Beijing) so both academies can
 *   set tactics and watch the match live.
 * - Final run at/after kickoff − 24h (Tuesday 06:00 UTC): pairs any remaining
 *   even pool requests and assigns the odd leftover (if any) a BOT sparring
 *   opponent (`youthKind = 'sparring'`).
 * - Academies that neither accepted an invite nor entered the pool are left
 *   alone (treated as skipping this week's youth match).
 */
@Injectable()
export class YouthPoolSchedulerService implements OnModuleInit {
  @Inject(CronLockService)
  private readonly cronLock!: CronLockService;

  private gameStart: Date;

  constructor(
    @Inject(LOGGER_SERVICE)
    private readonly logger: PinoLoggerService,
    @InjectDataSource()
    private readonly dataSource: DataSource,
  ) {
    this.gameStart = resolveGameStart(process.env.GAME_START_DATE);
  }

  async onModuleInit(): Promise<void> {
    this.gameStart = await resolveInitDate(
      this.dataSource.manager,
      process.env.GAME_START_DATE,
    );
  }

  @Cron('0 0 * * * *', { timeZone: GAME_SETTINGS.CRON_TIME_ZONE })
  @CronLocked('youth.pool.matchmaking', { ttlMs: 5 * 60_000 })
  async matchPool(now: Date = new Date()): Promise<{
    paired: number;
    sparring: number;
  }> {
    const { season, week } = currentSeasonWeek(now, this.gameStart);
    const kickoff = youthMatchKickoffAt(season, week, this.gameStart);
    const cutoff = youthPoolCutoffAt(season, week, this.gameStart);

    // Past this week's kickoff — nothing left to pair until next week.
    if (now >= kickoff) {
      return { paired: 0, sparring: 0 };
    }

    const isFinalRun = now >= cutoff;

    return this.dataSource.transaction(async (manager) => {
      const requestRepo = manager.getRepository(YouthFixtureRequestEntity);
      const matchRepo = manager.getRepository(MatchEntity);
      const academyRepo = manager.getRepository(TeamAcademyEntity);
      const teamRepo = manager.getRepository(TeamEntity);

      const openPool = await requestRepo.find({
        where: {
          season,
          week,
          kind: 'pool',
          status: 'open',
          matchId: IsNull(),
        },
        order: { createdAt: 'ASC' },
      });

      if (openPool.length === 0) {
        return { paired: 0, sparring: 0 };
      }

      const teamIds = openPool.map((r) => r.fromTeamId);
      const [academies, existingMatches] = await Promise.all([
        academyRepo.find({ where: { teamId: In(teamIds) } }),
        matchRepo.find({
          where: [
            {
              season,
              week,
              isYouth: true,
              status: Not(MatchStatus.CANCELLED),
              homeTeamId: In(teamIds),
            },
            {
              season,
              week,
              isYouth: true,
              status: Not(MatchStatus.CANCELLED),
              awayTeamId: In(teamIds),
            },
          ],
          select: ['id', 'homeTeamId', 'awayTeamId'],
        }),
      ]);

      const academyByTeam = new Map(academies.map((a) => [a.teamId, a]));
      const alreadyBooked = new Set<number>();
      for (const m of existingMatches) {
        alreadyBooked.add(m.homeTeamId);
        alreadyBooked.add(m.awayTeamId);
      }

      const eligible = openPool.filter(
        (r) => academyByTeam.has(r.fromTeamId) && !alreadyBooked.has(r.fromTeamId),
      );
      if (eligible.length === 0) {
        return { paired: 0, sparring: 0 };
      }

      const byTeam = new Map(eligible.map((r) => [r.fromTeamId, r]));
      const { pairs, leftovers } = pairPoolTeams(
        eligible.map((r) => ({
          teamId: r.fromTeamId,
          rating: academyByTeam.get(r.fromTeamId)?.rating ?? 1,
          joinedAt: r.createdAt.getTime(),
        })),
      );

      let paired = 0;
      for (const [left, right] of pairs) {
        const reqA = byTeam.get(left.teamId);
        const reqB = byTeam.get(right.teamId);
        if (!reqA || !reqB) continue;

        const savedMatch = await matchRepo.save(
          matchRepo.create({
            leagueId: null,
            season,
            week,
            homeTeamId: left.teamId,
            awayTeamId: right.teamId,
            scheduledAt: kickoff,
            status: MatchStatus.SCHEDULED,
            type: MatchType.FRIENDLY,
            isYouth: true,
            youthKind: YouthMatchKind.ACADEMY,
          }),
        );

        reqA.status = 'matched';
        reqA.matchId = savedMatch.id;
        reqB.status = 'matched';
        reqB.matchId = savedMatch.id;
        await requestRepo.save([reqA, reqB]);
        paired += 1;
      }

      let sparring = 0;
      if (isFinalRun && leftovers.length > 0) {
        const botTeams = await teamRepo.find({
          where: { isBot: true },
          order: { id: 'ASC' },
          take: 10,
        });
        for (const lone of leftovers) {
          const req = byTeam.get(lone.teamId);
          if (!req) continue;
          const bot =
            botTeams.find((t) => t.id !== lone.teamId) ?? botTeams[0];
          if (!bot) {
            this.logger.warn(
              `[YouthPool] No BOT team available for sparring leftover team ${lone.teamId}`,
            );
            continue;
          }
          const savedMatch = await matchRepo.save(
            matchRepo.create({
              leagueId: null,
              season,
              week,
              homeTeamId: lone.teamId,
              awayTeamId: bot.id,
              scheduledAt: kickoff,
              status: MatchStatus.SCHEDULED,
              type: MatchType.FRIENDLY,
              isYouth: true,
              youthKind: YouthMatchKind.SPARRING,
            }),
          );
          req.status = 'matched';
          req.matchId = savedMatch.id;
          await requestRepo.save(req);
          sparring += 1;
        }
      }

      if (paired > 0 || sparring > 0) {
        this.logger.info(
          `[YouthPool] S${season} W${week} matchmaking: paired=${paired}, sparring=${sparring} (finalRun=${isFinalRun})`,
        );
      }
      return { paired, sparring };
    });
  }
}
