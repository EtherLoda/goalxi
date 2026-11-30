import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Injectable, Logger, Inject } from '@nestjs/common';
import { LOGGER_SERVICE, PinoLoggerService } from '@goalxi/logger';
import { Job } from 'bullmq';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, FindOptionsWhere } from 'typeorm';
import {
  PlayerEntity,
  PlayerSkills,
  TeamEntity,
  calculatePlayerWage,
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

    // Extract skills with keys for weighted calculation
    const { values, keys } = this.extractSkillsWithKeys(player.currentSkills);
    const oldWage = player.currentWage;
    const newWage = calculatePlayerWage(values, keys);

    if (oldWage !== newWage) {
      player.currentWage = newWage;
      await this.playerRepo.save(player);
      this.logger.info(
        `[PlayerWageProcessor] Player ${player.name} birthday wage update: ${oldWage} -> ${newWage}`,
      );
    }
  }

  /**
   * Extract skills with keys from PlayerSkills object for weighted wage calculation
   */
  private extractSkillsWithKeys(currentSkills: PlayerSkills): {
    values: number[];
    keys: string[];
  } {
    const values: number[] = [];
    const keys: string[] = [];

    // Physical skills (same for all outfield players)
    values.push(currentSkills.physical.pace, currentSkills.physical.strength);
    keys.push('pace', 'strength');

    // Technical skills: GK has different structure than outfield
    const technical = currentSkills.technical;
    const isGoalkeeper = 'reflexes' in technical;
    if ('reflexes' in technical) {
      values.push(technical.reflexes, technical.handling, technical.aerial);
      keys.push('gk_reflexes', 'gk_handling', 'gk_aerial');
    } else {
      values.push(
        technical.finishing,
        technical.passing,
        technical.dribbling,
        technical.defending,
      );
      keys.push('finishing', 'passing', 'dribbling', 'defending');
    }

    // Mental skills: map GK positioning to `gk_positioning` so
    // `GK_SKILL_WAGE_WEIGHT.gk_positioning` is honoured instead of
    // silently falling through to outfield `positioning`.
    values.push(
      currentSkills.mental.positioning,
      currentSkills.mental.composure,
    );
    keys.push(isGoalkeeper ? 'gk_positioning' : 'positioning', 'composure');

    // Set pieces (same for all players)
    values.push(
      currentSkills.setPieces.freeKicks,
      currentSkills.setPieces.penalties,
    );
    keys.push('freeKicks', 'penalties');

    return { values, keys };
  }
}
