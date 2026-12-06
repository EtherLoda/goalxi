import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Injectable, Logger, Inject } from '@nestjs/common';
import { LOGGER_SERVICE, PinoLoggerService } from '@goalxi/logger';
import { Job } from 'bullmq';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, FindOptionsWhere } from 'typeorm';
import {
  PlayerEntity,
  TeamEntity,
  calculatePlayerWageFromSkills,
} from '@goalxi/database';

interface BirthdayWageJobData {
  playerId: number;
}

@Injectable()
@Processor('player-wage')
export class PlayerWageProcessor extends WorkerHost {
  constructor(
    @Inject(LOGGER_SERVICE)
    private readonly logger: PinoLoggerService,
    @InjectRepository(PlayerEntity)
    private readonly playerRepo: Repository<PlayerEntity>,
    @InjectRepository(TeamEntity)
    private readonly teamRepo: Repository<TeamEntity>,
  ) {
    super();
  }

  async process(job: Job<BirthdayWageJobData>): Promise<void> {
    if (job.name === 'birthday-wage-update') {
      await this.processBirthdayWageUpdate(job.data.playerId);
    }
  }

  private async processBirthdayWageUpdate(playerId: number): Promise<void> {
    const player = await this.playerRepo.findOne({
      where: { id: playerId },
      relations: ['team'],
    });
    if (!player) {
      this.logger.warn(`[PlayerWageProcessor] Player not found: ${playerId}`);
      return;
    }

    // Skip bot teams - their players don't get wage updates
    if ((player.team as any)?.isBot) {
      this.logger.debug(
        `[PlayerWageProcessor] Skipping bot player: ${player.name}`,
      );
      return;
    }

    const oldWage = player.currentWage;
    const isMotherClub = Boolean(
      player.motherClubId &&
        player.teamId &&
        player.motherClubId === player.teamId,
    );
    const newWage = calculatePlayerWageFromSkills(
      player.currentSkills,
      player.isGoalkeeper,
      { isMotherClub },
    );

    if (oldWage !== newWage) {
      player.currentWage = newWage;
      await this.playerRepo.save(player);
      this.logger.info(
        `[PlayerWageProcessor] Player ${player.name} birthday wage update: ${oldWage} -> ${newWage}`,
      );
    }
  }
}
