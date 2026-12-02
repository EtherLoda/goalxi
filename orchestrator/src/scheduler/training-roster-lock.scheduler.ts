import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, In } from 'typeorm';
import { LOGGER_SERVICE, PinoLoggerService } from '@goalxi/logger';
import {
  CoachPlayerAssignmentEntity,
  GAME_SETTINGS,
  PlayerEntity,
  StaffEntity,
  TeamEntity,
  TrainingRosterLockEntity,
  TrainingRosterLockEntry,
  calculateFitnessCoachBonus,
  currentSeasonWeek,
  resolveGameStart,
  resolveInitDate,
  isBeforeGameStart,
} from '@goalxi/database';
import { CronLocked } from '../common/cron-lock/cron-lock.decorator';
import { CronLockService } from '../common/cron-lock/cron-lock.service';

/**
 * Freezes each non-bot team's skill-training roster two hours before
 * the Friday 12:00 UTC training tick.
 *
 * After this runs, assignment edits, coach firings and stamina-slider
 * changes no longer affect the current week. Training reads only the
 * snapshot; a missing snapshot means "no skill training this week".
 */
@Injectable()
export class TrainingRosterLockSchedulerService implements OnModuleInit {
  private gameStart: Date;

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

  async onModuleInit(): Promise<void> {
    if (this.dataSource?.manager) {
      this.gameStart = await resolveInitDate(
        this.dataSource.manager,
        process.env.GAME_START_DATE,
      );
    }
  }

  // Friday 10:00 UTC — scheduled via BullMQ ('training.roster-lock'),
  // two hours before the Friday 12:00 UTC training tick. `currentSeasonWeek`
  // labels weeks from Monday, so Friday 10:00 and Friday 12:00 resolve to
  // the same week key.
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
      const playerRepo = manager.getRepository(PlayerEntity);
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

        // Defensive ownership check: exclude any stale assignment whose
        // player no longer belongs to this team (e.g. transferred out).
        let ownedPlayerIds: Set<number> | null = null;
        if (assignments.length > 0 && typeof playerRepo?.find === 'function') {
          const assignedIds = assignments.map((a) => a.playerId);
          const ownedPlayers = await playerRepo.find({
            where: { id: In(assignedIds), teamId: team.id },
            select: ['id'],
          });
          ownedPlayerIds = new Set(ownedPlayers.map((p) => p.id));
        }

        const entries: TrainingRosterLockEntry[] = [];
        for (const assignment of assignments) {
          const coach = staffById.get(assignment.coachId);
          if (!coach) continue;
          if (ownedPlayerIds && !ownedPlayerIds.has(assignment.playerId)) {
            continue;
          }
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
