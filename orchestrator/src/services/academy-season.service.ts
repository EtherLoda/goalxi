import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { LOGGER_SERVICE, PinoLoggerService } from '@goalxi/logger';
import {
  GAME_SETTINGS,
  TeamAcademyEntity,
  currentSeasonWeek,
  resolveGameStart,
  resolveInitDate,
  isBeforeGameStart,
} from '@goalxi/database';
import { CronLocked } from '../common/cron-lock/cron-lock.decorator';
import { CronLockService } from '../common/cron-lock/cron-lock.service';

/**
 * RFC 0002 M3 — academy season rollover.
 *
 * Runs on the Monday that opens a season and, per academy:
 *  1. resets the display counters (the rating itself now moves every week
 *     in the youth tick and on promotion — 2026-11-23),
 *  2. resets the counters and rolls the 5% bumper-intake flag.
 *
 * `last_rolled_season` makes the pass idempotent: a retry in the same
 * season is a no-op rather than a second rating step.
 */
@Injectable()
export class AcademySeasonService implements OnModuleInit {
  private gameStart: Date;

  constructor(
    @Inject(LOGGER_SERVICE) private readonly logger: PinoLoggerService,
    @InjectRepository(TeamAcademyEntity)
    private readonly academyRepo: Repository<TeamAcademyEntity>,
    @Inject(CronLockService) private readonly cronLock: CronLockService,
  ) {
    this.gameStart = resolveGameStart(process.env.GAME_START_DATE);
  }

  async onModuleInit(): Promise<void> {
    if (this.academyRepo?.manager) {
      this.gameStart = await resolveInitDate(
        this.academyRepo.manager,
        process.env.GAME_START_DATE,
      );
    }
  }

  @CronLocked('academy.season.rollover', { ttlMs: 30 * 60_000 })
  async rolloverSeason() {
    // Pre-open (2026-11-23): no weekly settlement before the opening Monday.
    if (isBeforeGameStart(new Date(), this.gameStart)) return;

    const { season, week } = currentSeasonWeek(new Date(), this.gameStart);
    if (week !== 1) return;

    const rows = await this.academyRepo.find();
    let rolled = 0;
    for (const row of rows) {
      if (row.lastRolledSeason >= season) continue;
      const changed = await this.academyRepo.manager.transaction(async (manager) => {
        const academyRepo = manager.getRepository(TeamAcademyEntity);
        const academy = await academyRepo.findOne({
          where: { id: row.id },
          lock: { mode: 'pessimistic_write' },
        });
        if (!academy || academy.lastRolledSeason >= season) return false;

        academy.seasonPromotions = 0;
        academy.seasonStarterApps = 0;
        academy.seasonYouthWins = 0;
        academy.seasonIntakeBonus = 0;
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
