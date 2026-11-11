import { Processor, WorkerHost, OnWorkerEvent } from '@nestjs/bullmq';
import { Injectable, Inject } from '@nestjs/common';
import { LOGGER_SERVICE, PinoLoggerService } from '@goalxi/logger';
import { InjectRepository } from '@nestjs/typeorm';
import { Not, Repository } from 'typeorm';
import { Job } from 'bullmq';
import { PlayerEntity, TeamEntity } from '@goalxi/database';

/**
 * Weekly post-match bookkeeping for the `matchMinutes` accumulator.
 *
 * Form no longer lives here. It is recalculated inside the training
 * settlement, in the same transaction as stamina and specialised
 * training, because it now depends on the post-stamina value, the
 * training result and `recentMatchMinutes`. Keeping a second form
 * update here would race the training worker and let the two disagree.
 *
 * This processor only closes the `matchMinutes` window. It runs for
 * every team including BOTs; BOT form/stamina stay frozen because no
 * other column is touched. Youth rows are included because they also
 * accumulate `matchMinutes`.
 */
@Injectable()
@Processor('condition-settlement')
export class ConditionProcessor extends WorkerHost {
  constructor(
    @Inject(LOGGER_SERVICE)
    private readonly logger: PinoLoggerService,
    @InjectRepository(PlayerEntity)
    private playerRepo: Repository<PlayerEntity>,
    @InjectRepository(TeamEntity)
    private teamRepo: Repository<TeamEntity>,
  ) {
    super();
  }

  async process(job: Job<any, any, string>): Promise<any> {
    this.logger.info(
      '[ConditionProcessor] Starting condition settlement processing...',
    );

    const startTime = Date.now();
    let totalPlayersProcessed = 0;

    try {
      const teams = await this.teamRepo.find();
      this.logger.info(`[ConditionProcessor] Processing ${teams.length} teams`);

      for (const team of teams) {
        totalPlayersProcessed += await this.resetMatchMinutes(team.id);
      }

      const duration = Date.now() - startTime;
      this.logger.info(
        `[ConditionProcessor] Condition settlement completed! ` +
          `${totalPlayersProcessed} players reset ` +
          `in ${duration}ms`,
      );

      return {
        teamsProcessed: teams.length,
        playersProcessed: totalPlayersProcessed,
        durationMs: duration,
      };
    } catch (error) {
      this.logger.error(
        `[ConditionProcessor] Condition settlement failed: ${error.message}`,
        error.stack,
      );
      throw error;
    }
  }

  /**
   * `matchMinutes` is only an accumulator for the condition/form window.
   * Reset it for every player on the team (senior, youth, BOT) with one
   * UPDATE instead of loading and saving every row.
   */
  private async resetMatchMinutes(teamId: string): Promise<number> {
    const result = await this.playerRepo.update(
      { teamId, matchMinutes: Not(0) },
      { matchMinutes: 0 },
    );
    return result.affected ?? 0;
  }

  @OnWorkerEvent('completed')
  onCompleted(job: Job) {
    this.logger.debug(`Condition settlement job ${job.id} completed`);
  }

  @OnWorkerEvent('failed')
  onFailed(job: Job, err: Error) {
    this.logger.error(
      `Condition settlement job ${job.id} failed: ${err.message}`,
    );
  }
}
