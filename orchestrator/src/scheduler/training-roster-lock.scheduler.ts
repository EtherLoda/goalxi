import { Inject, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { Cron } from '@nestjs/schedule';
import { DataSource, In } from 'typeorm';
import { LOGGER_SERVICE, PinoLoggerService } from '@goalxi/logger';
import {
  CoachPlayerAssignmentEntity,
  GAME_SETTINGS,
  StaffEntity,
  TeamEntity,
  TrainingRosterLockEntity,
  TrainingRosterLockEntry,
  calculateFitnessCoachBonus,
  currentSeasonWeek,
  resolveGameStart,
  isBeforeGameStart,
} from '@goalxi/database';
import { CronLocked } from '../common/cron-lock/cron-lock.decorator';
import { CronLockService } from '../common/cron-lock/cron-lock.service';

/**
 * Freezes each non-bot team's skill-training roster two hours before
 * the Thursday 00:00 UTC training tick.
 *
 * After this runs, assignment edits, coach firings and stamina-slider
 * changes no longer affect the current week. Training reads only the
 * snapshot; a missing snapshot means "no skill training this week".
 */
@Injectable()
export class TrainingRosterLockSchedulerService {
  private readonly gameStart: Date;

  @Inject(CronLockService)
  private readonly cronLock!: CronLockService;

  constructor(
    @Inject(LOGGER_SERVICE)
    private readonly logger: PinoLoggerService,
    @InjectDataSource()
    private readonly dataSource: DataSource,
  ) {
    this.gameStart = resolveGameStart(process.env.GAME_START_DATE);
  }

  // Wednesday 22:00 UTC — exactly two hours before the Thursday
  // training tick. `currentSeasonWeek` labels weeks from Monday, so
  // Wednesday 22:00 and Thursday 00:00 resolve to the same week key.
  @Cron('0 0 22 * * 3', { timeZone: GAME_SETTINGS.CRON_TIME_ZONE })
  @CronLocked('settlement.training.roster-lock', { ttlMs: 10 * 60_000 })
  async lockRosters(): Promise<void> {
    // Pre-open (2026-11-23): no weekly settlement before the opening Monday.
    if (isBeforeGameStart(new Date(), this.gameStart)) return;

    const { season, week } = currentSeasonWeek(new Date(), this.gameStart);
    const lockedAt = new Date();

    this.logger.info(
      `[TrainingRosterLock] Locking rosters for Season ${season}, Week ${week}`,
    );

    const result = await this.dataSource.transaction(async (manager) => {
      const teamRepo = manager.getRepository(TeamEntity);
      const staffRepo = manager.getRepository(StaffEntity);
      const assignmentRepo = manager.getRepository(CoachPlayerAssignmentEntity);
      const lockRepo = manager.getRepository(TrainingRosterLockEntity);

      const teams = await teamRepo.find({ where: { isBot: false } });
      let created = 0;
      let skipped = 0;

      for (const team of teams) {
        const staffList = await staffRepo.find({
          where: { teamId: team.id, isActive: true },
        });
        const staffById = new Map(staffList.map((staff) => [staff.id, staff]));

        const assignments =
          staffList.length > 0
            ? await assignmentRepo.find({
                where: { coachId: In(staffList.map((staff) => staff.id)) },
              })
            : [];

        const entries: TrainingRosterLockEntry[] = [];
        for (const assignment of assignments) {
          const coach = staffById.get(assignment.coachId);
          if (!coach) continue;
          entries.push({
            playerId: assignment.playerId,
            coachId: coach.id,
            coachName: coach.name,
            coachLevel: coach.level,
            trainingCategory: assignment.trainingCategory,
            trainedSkill: coach.trainedSkill ?? null,
          });
        }

        const insertResult = await lockRepo
          .createQueryBuilder()
          .insert()
          .into(TrainingRosterLockEntity)
          .values({
            teamId: team.id,
            season,
            week,
            lockedAt,
            staminaIntensity: team.staminaTrainingIntensity ?? 0.1,
            fitnessCoachBonus: calculateFitnessCoachBonus(staffList),
            entries,
          })
          .orIgnore()
          .execute();

        if (insertResult.identifiers.length > 0) {
          created++;
        } else {
          // A retry (or a second replica) already wrote this week's
          // lock; keep the first snapshot.
          skipped++;
        }
      }

      return { teams: teams.length, created, skipped };
    });

    this.logger.info(
      `[TrainingRosterLock] Locked ${result.created} teams, ` +
        `${result.skipped} already locked (${result.teams} non-bot teams)`,
    );
  }
}
