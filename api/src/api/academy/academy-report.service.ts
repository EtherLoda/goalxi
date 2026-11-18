import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Not, Repository } from 'typeorm';
import {
  AcademyHallOfFameEntity,
  GAME_SETTINGS,
  MatchEntity,
  TeamAcademyEntity,
  TeamEntity,
  UserEntity,
  YouthPlayerEntity,
  YouthPromiseEntity,
  YouthPromiseStatus,
  YouthTrainingLogEntity,
  buildAcademyWeeklyReport,
  currentSeasonWeek,
  promisePercent,
  resolveGameStart,
  type PromiseView,
  type Uuid,
} from '@goalxi/database';
import { MailSystemService } from '../mail/mail-system.service';

/**
 * RFC 0002 M3 - weekly academy report.
 *
 * A manager who never opens /academy should still learn that a candidate
 * signed, a promise broke, or the rating moved. The report is delivered as
 * an in-game mail (kind SYSTEM) every Saturday, after the Thursday youth
 * tick has written the week's training log rows.
 *
 * Dedupe key includes the team: `sendAutomated` does not append the user id
 * when a key is supplied, so a re-run within the same week would otherwise
 * create one thread for the whole world.
 */
@Injectable()
export class AcademyReportService {
  private readonly logger = new Logger(AcademyReportService.name);
  private readonly gameStart: Date;

  constructor(
    @InjectRepository(TeamAcademyEntity)
    private readonly academyRepo: Repository<TeamAcademyEntity>,
    @InjectRepository(TeamEntity)
    private readonly teamRepo: Repository<TeamEntity>,
    @InjectRepository(YouthPlayerEntity)
    private readonly youthRepo: Repository<YouthPlayerEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
    @InjectRepository(YouthTrainingLogEntity)
    private readonly logRepo: Repository<YouthTrainingLogEntity>,
    @InjectRepository(MatchEntity)
    private readonly matchRepo: Repository<MatchEntity>,
    @InjectRepository(YouthPromiseEntity)
    private readonly promiseRepo: Repository<YouthPromiseEntity>,
    @InjectRepository(AcademyHallOfFameEntity)
    private readonly hallRepo: Repository<AcademyHallOfFameEntity>,
    private readonly mail: MailSystemService,
  ) {
    this.gameStart = resolveGameStart(process.env.GAME_START_DATE);
  }

  @Cron('0 9 * * 6', { timeZone: GAME_SETTINGS.CRON_TIME_ZONE })
  async sendWeeklyReports(): Promise<number> {
    const { season, week } = currentSeasonWeek(new Date(), this.gameStart);
    const academies = await this.academyRepo.find();
    if (academies.length === 0) return 0;

    const teams = await this.teamRepo.find({
      where: { id: In(academies.map((a) => a.teamId)), userId: Not(IsNull()) },
    });
    const users = await this.userRepo.find({
      where: { id: In(teams.map((t) => t.userId as Uuid)) },
    });
    const userById = new Map(users.map((u) => [u.id, u]));
    const academyByTeam = new Map(academies.map((a) => [a.teamId, a]));

    let sent = 0;
    for (const team of teams) {
      const academy = academyByTeam.get(team.id);
      const userId = team.userId as Uuid | null;
      if (!academy || !userId || !userById.has(userId)) continue;

      const [logs, matches, promises, promotions] = await Promise.all([
        this.logRepo.find({ where: { teamId: team.id, season, week } }),
        this.matchRepo.find({
          where: [
            { homeTeamId: team.id, isYouth: true, season, week },
            { awayTeamId: team.id, isYouth: true, season, week },
          ],
        }),
        this.promiseRepo.find({
          where: { teamId: team.id, status: YouthPromiseStatus.OPEN },
        }),
        this.hallRepo.count({ where: { teamId: team.id, promotedSeason: season } }),
      ]);

      const training = await this.trainingRows(logs);
      const reveals = logs.reduce(
        (sum, row) => sum + (row.breakdown?.revealed?.length ?? 0),
        0,
      );
      const match = await this.matchRow(matches[0], team.id);

      if (training.length === 0 && !match && promises.length === 0) continue;

      const report = buildAcademyWeeklyReport({
        teamName: team.name,
        season,
        week,
        language: userById.get(userId)?.preferredLanguage ?? 'en',
        match,
        training,
        reveals,
        promotions,
        promises: promises.map<PromiseView>((p) => ({
          type: p.type,
          target: p.target,
          progress: p.progress,
          status: p.status,
        })),
        intakeBoom: academy.seasonIntakeBonus > 0,
        rating: academy.rating,
      });

      try {
        await this.mail.sendAutomated({
          userIds: [userId],
          subject: report.subject,
          body: report.body,
          dedupeKey: 'academy-report:' + team.id + ':' + season + '-' + week,
          severity: 'info',
        });
        sent += 1;
      } catch (error) {
        this.logger.warn(
          'Academy report failed for team ' + team.id + ': ' + (error as Error).message,
        );
      }
    }

    if (sent > 0) this.logger.log('Sent ' + sent + ' academy weekly reports');
    return sent;
  }

  private async trainingRows(
    logs: YouthTrainingLogEntity[],
  ): Promise<{ name: string; skill: string; tp: number }[]> {
    const slotted = logs.filter((row) => row.skillKey !== null && row.tpGranted > 0);
    if (slotted.length === 0) return [];
    const players = await this.youthRepo.find({
      where: { id: In(slotted.map((row) => row.playerId)) },
    });
    const nameById = new Map(players.map((p) => [p.id, p.name]));
    return slotted.map((row) => ({
      name: nameById.get(row.playerId) ?? '#' + row.playerId,
      skill: row.skillKey as string,
      tp: row.tpGranted,
    }));
  }

  private async matchRow(
    match: MatchEntity | undefined,
    teamId: string,
  ): Promise<{ opponent: string; homeGoals: number; awayGoals: number } | null> {
    if (!match) return null;
    const opponentId = (match.homeTeamId as Uuid) === (teamId as Uuid)
      ? match.awayTeamId
      : match.homeTeamId;
    const opponent = await this.teamRepo.findOne({
      where: { id: opponentId as Uuid },
    });
    return {
      opponent: opponent?.name ?? 'Opponent',
      homeGoals: match.homeScore ?? 0,
      awayGoals: match.awayScore ?? 0,
    };
  }
}
