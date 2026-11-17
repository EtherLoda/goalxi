import { Inject, Injectable } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { LOGGER_SERVICE, PinoLoggerService } from '@goalxi/logger';
import {
  GAME_SETTINGS,
  TeamAcademyEntity,
  YouthPromiseEntity,
  YouthPromiseStatus,
  YouthPromiseType,
  currentSeasonWeek,
  evaluateAcademyRating,
  resolveGameStart,
  rollIntakeBoom,
} from '@goalxi/database';
import { CronLocked } from '../common/cron-lock/cron-lock.decorator';
import { CronLockService } from '../common/cron-lock/cron-lock.service';

/**
 * RFC 0002 M3 — academy season rollover.
 *
 * Runs on the Monday that opens a season and, per academy:
 *  1. resolves promises left open (fulfilled if the target was met, else
 *     broken and counted as a breach),
 *  2. folds this season's counters into `rating_points` (max one star
 *     movement per season) and re-derives capacity,
 *  3. resets the counters and rolls the 5% bumper-intake flag.
 *
 * `last_rolled_season` makes the pass idempotent: a retry in the same
 * season is a no-op rather than a second rating step.
 */
@Injectable()
export class AcademySeasonService {
  private readonly gameStart: Date;

  constructor(
    @Inject(LOGGER_SERVICE) private readonly logger: PinoLoggerService,
    @InjectRepository(TeamAcademyEntity)
    private readonly academyRepo: Repository<TeamAcademyEntity>,
    @Inject(CronLockService) private readonly cronLock: CronLockService,
  ) {
    this.gameStart = resolveGameStart(process.env.GAME_START_DATE);
  }

  @Cron('0 10 * * 1', { timeZone: GAME_SETTINGS.CRON_TIME_ZONE })
  @CronLocked('academy.season.rollover', { ttlMs: 30 * 60_000 })
  async rolloverSeason() {
    const { season, week } = currentSeasonWeek(new Date(), this.gameStart);
    if (week !== 1) return;

    const rows = await this.academyRepo.find();
    let rolled = 0;
    for (const row of rows) {
      if (row.lastRolledSeason >= season) continue;
      const changed = await this.academyRepo.manager.transaction(async (manager) => {
        const academyRepo = manager.getRepository(TeamAcademyEntity);
        const promiseRepo = manager.getRepository(YouthPromiseEntity);
        const academy = await academyRepo.findOne({
          where: { id: row.id },
          lock: { mode: 'pessimistic_write' },
        });
        if (!academy || academy.lastRolledSeason >= season) return false;

        const open = await promiseRepo.find({
          where: { teamId: academy.teamId, status: YouthPromiseStatus.OPEN },
        });
        let broken = 0;
        for (const promise of open) {
          const met =
            promise.type === YouthPromiseType.APPEARANCES &&
            promise.progress >= promise.target;
          promise.status = met
            ? YouthPromiseStatus.FULFILLED
            : YouthPromiseStatus.BROKEN;
          promise.resolvedWeek = week;
          if (!met) broken += 1;
        }
        if (open.length > 0) await promiseRepo.save(open);

        const rating = evaluateAcademyRating(academy.ratingPoints, {
          promotions: academy.seasonPromotions,
          starterApps: academy.seasonStarterApps,
          wins: academy.seasonYouthWins,
          breaches: academy.seasonBreaches + broken,
        });
        academy.ratingPoints = rating.ratingPoints;
        academy.rating = rating.rating;
        academy.capacity = rating.rating >= 5 ? 20 : rating.rating >= 4 ? 18 : 16;
        academy.seasonPromotions = 0;
        academy.seasonStarterApps = 0;
        academy.seasonYouthWins = 0;
        academy.seasonBreaches = 0;
        academy.seasonIntakeBonus = rollIntakeBoom() ? 1 : 0;
        academy.lastRolledSeason = season;
        await academyRepo.save(academy);
        return true;
      });
      if (changed) rolled += 1;
    }

    if (rolled > 0) {
      this.logger.info(
        '[AcademySeason] Rolled season ' + season + ' for ' + rolled + ' academies',
      );
    }
  }
}
