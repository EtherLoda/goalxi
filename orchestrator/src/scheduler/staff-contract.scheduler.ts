import { Inject, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { Cron } from '@nestjs/schedule';
import { DataSource, In, LessThanOrEqual } from 'typeorm';
import { LOGGER_SERVICE, PinoLoggerService } from '@goalxi/logger';
import {
  CoachPlayerAssignmentEntity,
  GAME_SETTINGS,
  StaffEntity,
  StaffRole,
  TeamEntity,
} from '@goalxi/database';
import { CronLocked } from '../common/cron-lock/cron-lock.decorator';
import { CronLockService } from '../common/cron-lock/cron-lock.service';
import {
  NotificationService,
  NotificationType,
} from '../notification/notification.service';

const ACADEMY_STAFF_ROLES = new Set<StaffRole>([
  StaffRole.YOUTH_COACH,
  StaffRole.YOUTH_SCOUT,
  StaffRole.YOUTH_ANALYST,
]);

/**
 * Closes staff contracts every day at 00:05 UTC.
 *
 * Contracts are one season long (77 real days) from the hire date, so
 * they do not align with the season boundary. Checking daily is the
 * only way to honour the exact expiry date; renewing only at season
 * start would leave staff hired mid-season either over- or
 * under-contracted.
 *
 * - autoRenew: extend by one more season from now.
 * - no autoRenew: deactivate and drop coach assignments so the
 *   training roster cannot keep using an expired coach.
 */
@Injectable()
export class StaffContractSchedulerService {
  @Inject(CronLockService)
  private readonly cronLock!: CronLockService;

  constructor(
    @Inject(LOGGER_SERVICE)
    private readonly logger: PinoLoggerService,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly notificationService: NotificationService,
  ) {}

  @Cron('0 5 0 * * *', { timeZone: GAME_SETTINGS.CRON_TIME_ZONE })
  @CronLocked('settlement.staff.contracts', { ttlMs: 10 * 60_000 })
  async processExpiredContracts(): Promise<{
    renewed: number;
    deactivated: number;
  }> {
    const now = new Date();

    const txResult = await this.dataSource.transaction(async (manager) => {
      const staffRepo = manager.getRepository(StaffEntity);
      const assignmentRepo = manager.getRepository(
        CoachPlayerAssignmentEntity,
      );

      const expired = await staffRepo.find({
        where: {
          contractExpiry: LessThanOrEqual(now),
          isActive: true,
        },
        lock: { mode: 'pessimistic_write' },
      });

      let renewed = 0;
      let deactivated = 0;
      const events: Array<{ kind: 'renewed' | 'expired'; staff: StaffEntity }> =
        [];

      for (const staff of expired) {
        if (staff.autoRenew) {
          staff.contractExpiry = new Date(
            now.getTime() + GAME_SETTINGS.SEASON_LENGTH_DAYS * 86_400_000,
          );
          await staffRepo.save(staff);
          renewed++;
          events.push({ kind: 'renewed', staff });
        } else {
          await assignmentRepo.delete({ coachId: staff.id });
          staff.isActive = false;
          await staffRepo.save(staff);
          deactivated++;
          events.push({ kind: 'expired', staff });
        }
      }

      return { renewed, deactivated, events };
    });

    const result = {
      renewed: txResult.renewed,
      deactivated: txResult.deactivated,
    };

    if (txResult.events.length > 0) {
      const teamIds = [
        ...new Set(txResult.events.map((e) => e.staff.teamId)),
      ];
      const teams = await this.dataSource.getRepository(TeamEntity).find({
        where: { id: In(teamIds as never[]) },
        select: ['id', 'userId'],
      });
      const userIdByTeamId = new Map<string, string | null>(
        teams.map((t) => [t.id, t.userId]),
      );

      for (const { kind, staff } of txResult.events) {
        const userId = userIdByTeamId.get(staff.teamId);
        if (!userId) continue;

        const isAcademy = ACADEMY_STAFF_ROLES.has(staff.role);
        try {
          if (kind === 'renewed') {
            await this.notificationService.create(
              userId,
              NotificationType.STAFF_RENEWED,
              'notification.staffRenewed',
              {
                staffId: staff.id,
                staffName: staff.name,
                staffRole: staff.role,
                level: staff.level,
                salary: staff.salary,
                isAcademy,
              },
            );
          } else {
            await this.notificationService.create(
              userId,
              NotificationType.STAFF_CONTRACT_EXPIRED,
              'notification.staffContractExpired',
              {
                staffId: staff.id,
                staffName: staff.name,
                staffRole: staff.role,
                level: staff.level,
                isAcademy,
              },
            );
          }
        } catch (error) {
          this.logger.error(
            `[StaffContract] Failed to notify ${userId} for staff ${staff.id}: ${(error as Error).message}`,
            (error as Error).stack,
          );
        }
      }
    }

    if (result.renewed > 0 || result.deactivated > 0) {
      this.logger.info(
        `[StaffContract] expired=${result.renewed + result.deactivated} renewed=${result.renewed} deactivated=${result.deactivated}`,
      );
    }

    return result;
  }
}
