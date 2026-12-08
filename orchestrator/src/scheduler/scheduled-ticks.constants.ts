import { GAME_SETTINGS } from '@goalxi/database';

export type ScheduledTickId =
  | 'training.roster-lock'
  | 'weekly.settlement'
  | 'fan.semiweekly'
  | 'power.weekly-refresh'
  | 'finance.weekly'
  | 'senior-decline.weekly'
  | 'season.playoffs'
  | 'season.playoff-swap'
  | 'season.start'
  | 'league.award'
  | 'academy.season-rollover'
  | 'morale.daily'
  | 'player-wage.birthday'
  | 'weather.daily'
  | 'staff.contracts'
  | 'injury.recovery';

export interface ScheduledTickDefinition {
  id: ScheduledTickId;
  /** 5-field cron expression in UTC. */
  pattern: string;
  tz: string;
  /** Number of BullMQ attempts (1 = no automatic retry for non-idempotent multi-step flows). */
  attempts: number;
  description: string;
}

/**
 * Canonical registry of low-frequency ticks migrated from `@Cron` to
 * persistent BullMQ Job Schedulers (`scheduled-ticks` queue).
 *
 * Because BullMQ persists `nextMillis` in Redis, a tick whose scheduled
 * instant passed while `orchestrator` was offline is promoted on restart
 * and executed in chronological order (`concurrency: 1`).
 */
export const SCHEDULED_TICKS: readonly ScheduledTickDefinition[] = [
  {
    id: 'training.roster-lock',
    pattern: '0 10 * * 5',
    tz: GAME_SETTINGS.CRON_TIME_ZONE,
    attempts: 3,
    description: 'Freeze non-bot training rosters before Friday training (Fri 10:00 UTC)',
  },
  {
    id: 'weekly.settlement',
    pattern: '0 12 * * 5',
    tz: GAME_SETTINGS.CRON_TIME_ZONE,
    attempts: 3,
    description: 'Enqueue weekly training, condition, construction and youth jobs (Fri 12:00 UTC)',
  },
  {
    id: 'fan.semiweekly',
    pattern: '0 12 * * 3,6',
    tz: GAME_SETTINGS.CRON_TIME_ZONE,
    attempts: 3,
    description: 'Enqueue semi-weekly fan growth & emotion reversion settlement (Wed & Sat 12:00 UTC)',
  },
  {
    id: 'power.weekly-refresh',
    pattern: '5 12 * * 5',
    tz: GAME_SETTINGS.CRON_TIME_ZONE,
    attempts: 3,
    description: 'Refresh team rosterPower after weekly training/form settlement (Fri 12:05 UTC)',
  },
  {
    id: 'finance.weekly',
    pattern: '0 0 * * 1',
    tz: GAME_SETTINGS.CRON_TIME_ZONE,
    attempts: 3,
    description: 'Enqueue weekly finance settlement for non-bot teams (Mon 00:00 UTC)',
  },
  {
    id: 'senior-decline.weekly',
    pattern: '0 0 * * 1',
    tz: GAME_SETTINGS.CRON_TIME_ZONE,
    attempts: 3,
    description: 'Enqueue weekly senior-player skill decline (Mon 00:00 UTC)',
  },
  {
    id: 'season.playoffs',
    pattern: '0 0 * * 1',
    tz: GAME_SETTINGS.CRON_TIME_ZONE,
    attempts: 1,
    description: 'Check regular-season completion and generate playoff fixtures (Mon 00:00 UTC)',
  },
  {
    id: 'season.playoff-swap',
    pattern: '0 0 * * 0',
    tz: GAME_SETTINGS.CRON_TIME_ZONE,
    attempts: 3,
    description: 'Process completed playoff results and swap league tiers (Sun 00:00 UTC)',
  },
  {
    id: 'season.start',
    pattern: '30 0 * * 0',
    tz: GAME_SETTINGS.CRON_TIME_ZONE,
    attempts: 1,
    description: 'Execute season promotions/relegations, archive, next-season standings & schedule before new season starts (Sun 00:30 UTC)',
  },
  {
    id: 'league.award',
    pattern: '0 0 * * 0',
    tz: GAME_SETTINGS.CRON_TIME_ZONE,
    attempts: 3,
    description: 'Distribute end-of-season league awards and prize money (Sun 00:00 UTC)',
  },
  {
    id: 'academy.season-rollover',
    pattern: '10 0 * * 1',
    tz: GAME_SETTINGS.CRON_TIME_ZONE,
    attempts: 3,
    description: 'Roll over youth academy season counters and intake boom flags (Mon 00:10 UTC)',
  },
  {
    id: 'morale.daily',
    pattern: '0 0 * * 0,1,3,5',
    tz: GAME_SETTINGS.CRON_TIME_ZONE,
    attempts: 1,
    description: 'Revert non-bot team morale toward neutral 4x weekly (Sun/Mon/Wed/Fri 00:00 UTC)',
  },
  {
    id: 'player-wage.birthday',
    pattern: '0 0 * * *',
    tz: GAME_SETTINGS.CRON_TIME_ZONE,
    attempts: 3,
    description: 'Enqueue birthday wage updates for players turning a game-year (00:00 UTC)',
  },
  {
    id: 'weather.daily',
    pattern: '0 0 * * *',
    tz: GAME_SETTINGS.CRON_TIME_ZONE,
    attempts: 3,
    description: 'Generate daily weather and tomorrow forecast (00:00 UTC)',
  },
  {
    id: 'staff.contracts',
    pattern: '5 0 * * *',
    tz: GAME_SETTINGS.CRON_TIME_ZONE,
    attempts: 3,
    description: 'Auto-renew or deactivate expired staff contracts (00:05 UTC)',
  },
  {
    id: 'injury.recovery',
    pattern: '0 2 * * *',
    tz: GAME_SETTINGS.CRON_TIME_ZONE,
    attempts: 3,
    description: 'Apply daily injury recovery to non-bot players (02:00 UTC)',
  },
] as const;
