import {
  Injectable,
  Logger,
  Inject,
  OnApplicationBootstrap,
} from '@nestjs/common';
import { LOGGER_SERVICE, PinoLoggerService } from '@goalxi/logger';
import { Cron } from '@nestjs/schedule';
import { GAME_SETTINGS } from '@goalxi/database';
import { WeatherService } from './weather.service';
import { CronLocked } from '../common/cron-lock/cron-lock.decorator';
import { CronLockService } from '../common/cron-lock/cron-lock.service';

@Injectable()
export class WeatherSchedulerService implements OnApplicationBootstrap {
  @Inject(CronLockService)
  private readonly cronLock!: CronLockService;

  constructor(
    @Inject(LOGGER_SERVICE)
    private readonly logger: PinoLoggerService,
    private readonly weatherService: WeatherService,
  ) {}

  // ===== BOOTSTRAP: make sure *today* has a row =====
  // The daily cron only fires at 00:00 UTC. If this process is down at that
  // minute (deploys, laptops, a crash loop) the table simply has no row for
  // the day, and `match-scheduler` then writes `weather = null` on every
  // fixture it preprocesses. Catching up on boot costs one read and keeps
  // the two paths in agreement; it returns the existing row first, so a
  // restart never re-rolls a day that already resolved.
  async onApplicationBootstrap(): Promise<void> {
    try {
      const weather = await this.weatherService.ensureTodayWeather();
      this.logger.info(
        `[WeatherScheduler] Boot check — today is ${weather.date}: ${weather.actualWeather}`,
      );
    } catch (error) {
      this.logger.warn(
        `[WeatherScheduler] Boot weather check failed: ${(error as Error).message}`,
      );
    }
  }

  // ===== SCHEDULER: Daily Weather Generation =====
  // Run at midnight (00:00) UTC every day
  //
  // TTL 15 min: daily cron, and the handler only touches one day's row,
  // so a 15-minute crash window is generous while still letting a
  // crashed tick be retried well before the next midnight.
  @Cron('0 0 0 * * *', { timeZone: GAME_SETTINGS.CRON_TIME_ZONE })
  @CronLocked('settlement.weather.daily', { ttlMs: 15 * 60_000 })
  async generateDailyWeather() {
    const now = new Date();
    this.logger.info(
      `[WeatherScheduler] Generating daily weather at ${now.toISOString()}`,
    );

    try {
      const weather = await this.weatherService.createOrUpdateTodayWeather();
      this.logger.info(
        `[WeatherScheduler] �?Generated weather for ${weather.date}: ${weather.actualWeather}`,
      );
      this.logger.info(
        `[WeatherScheduler] 📰 Tomorrow's forecast: ${JSON.stringify(weather.forecasts)}`,
      );
    } catch (error) {
      this.logger.error(
        `[WeatherScheduler] �?Failed to generate weather: ${(error as Error).message}`,
      );
    }
  }
}
