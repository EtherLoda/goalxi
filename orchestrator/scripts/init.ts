/**
 * Init CLI — one-shot database initialization.
 *
 *   pnpm init:run --open-date=2026-09-04
 *   pnpm init:run --open-date=2026-09-04 --season-start=2026-09-07
 *   pnpm init:run --season-start=next-monday --force
 *   pnpm init:run --season-start=this-monday --small --force
 *   pnpm init:run --wipe-only
 *
 * Flags:
 *   --season-start  Season 1 Week 1 opening Monday (`YYYY-MM-DD`,
 *                   `next-monday`, or `this-monday`). Stored in
 *                   `system_config.init_date`. Must be a Monday
 *                   (00:00 UTC) so matchdays and weekly crons stay
 *                   aligned.
 *   --init-date     Legacy alias for `--season-start`.
 *   --open-date     Server opening date (`YYYY-MM-DD` or `today`).
 *                   May be ANY day of the week on or before
 *                   `--season-start`. Stored in `system_config.open_date`.
 *                   The window `[open-date, season-start)` is the
 *                   Pre-Season (季前备战期). If only `--open-date` is
 *                   supplied, `--season-start` defaults to the upcoming
 *                   Monday.
 *   --force         Drop every row from every game table and rebuild
 *                   from scratch. Default is idempotent (refuses when
 *                   data already exists).
 *   --wipe-only     Drop every game-state row and exit. No dates are
 *                   required in this mode.
 *   --small         Build a 1 L1 + 1 L2 = 32-team pyramid (local dev).
 *                   Default is the full 85 leagues / 1360 teams pyramid.
 *   --help          Print this banner.
 *
 * Exit code:
 *   0  success
 *   1  user error (missing/invalid dates, non-Monday season start,
 *      init already done without --force)
 *   2  runtime error (DB connection, generator throw)
 */

import { parseArgs } from 'util';
import { DataSource } from 'typeorm';
import { PinoLoggerService } from '@goalxi/logger';
import {
  SystemConfigEntity,
  SYSTEM_CONFIG_INIT_DATE_KEY,
  LeagueEntity,
  MatchEntity,
  PlayerEntity,
  StaffEntity,
  StadiumEntity,
  TeamEntity,
  WeatherEntity,
  TacticsPresetEntity,
  AnnouncementEntity,
  CupEntity,
  CupRoundEntity,
  CupEntryEntity,
  CupBracketSlotEntity,
  startOfUtcDay,
} from '@goalxi/database';
import { DatabaseOptions } from '../src/config/database-options';
import { InitService } from '../src/init/init.service';
import { InitOptions } from '../src/init/init.types';
import { resolveInitScheduleDates } from '../src/init/init-cli-dates';
import { LeagueGenerator } from '../src/bootstrap/generators/league.generator';
import { TeamGenerator } from '../src/bootstrap/generators/team.generator';
import { ScheduleGenerator } from '../src/bootstrap/generators/schedule.generator';
import { WeatherGenerator } from '../src/bootstrap/generators/weather.generator';
import { TacticsPresetGenerator } from '../src/bootstrap/generators/tactics-preset.generator';
import { AnnouncementGenerator } from '../src/bootstrap/generators/announcement.generator';
import { CupGenerator } from '../src/bootstrap/generators/cup.generator';

function printHelp(): void {
  console.log(
    [
      'Init CLI — one-shot database initialization.',
      '',
      'Usage:',
      '  pnpm init:run --open-date=2026-09-04',
      '  pnpm init:run --open-date=2026-09-04 --season-start=2026-09-07 --force',
      '  pnpm init:run --season-start=next-monday --force',
      '  pnpm init:run --season-start=this-monday --small --force',
      '  pnpm init:run --init-date=2026-09-07 --force   (legacy alias)',
      '  pnpm init:run --wipe-only',
      '',
      'Flags:',
      '  --season-start  S1W1 opening Monday (YYYY-MM-DD | next-monday | this-monday).',
      '  --init-date     Legacy alias for --season-start.',
      '  --open-date     Server opening date (YYYY-MM-DD | today). Any weekday <= season-start.',
      '                  Window [open-date, season-start) is the Pre-Season (季前备战期).',
      '  --force         Drop every game-state row and rebuild.',
      '  --wipe-only     Drop every game-state row and exit (no date flags needed).',
      '  --small         1 L1 + 1 L2 = 32 teams (dev).',
      '  --help          Print this banner.',
    ].join('\n'),
  );
}

interface CliArgs {
  seasonStart?: string;
  initDate?: string;
  openDate?: string;
  force: boolean;
  wipeOnly: boolean;
  small: boolean;
  help: boolean;
}

function parseCli(): CliArgs {
  const { values } = parseArgs({
    options: {
      'season-start': { type: 'string' },
      'init-date': { type: 'string' },
      'open-date': { type: 'string' },
      force: { type: 'boolean', default: false },
      'wipe-only': { type: 'boolean', default: false },
      small: { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
    allowPositionals: false,
    strict: true,
  });
  return {
    seasonStart: values['season-start'],
    initDate: values['init-date'],
    openDate: values['open-date'],
    force: Boolean(values.force),
    wipeOnly: Boolean(values['wipe-only']),
    small: Boolean(values.small),
    help: Boolean(values.help),
  };
}

async function hasExistingInit(dataSource: DataSource): Promise<boolean> {
  const repo = dataSource.getRepository(SystemConfigEntity);
  const row = await repo.findOne({
    where: { key: SYSTEM_CONFIG_INIT_DATE_KEY },
  });
  if (row) {
    return true;
  }
  // Fallback: if any league already exists, the DB has
  // been initialized under an older scheme. Treat as
  // "already initialized" so a bare `pnpm init:run`
  // without --force refuses to no-op silently.
  const leagueCount = await dataSource
    .getRepository(LeagueEntity)
    .createQueryBuilder('l')
    .getCount();
  return leagueCount > 0;
}

// Plain console-logging shim matching the
// `PinoLoggerService` shape the InitService expects.
const consoleLogger = {
  info: (m: string) => console.log(m),
  warn: (m: string) => console.warn(m),
  error: (m: string) => console.error(m),
  debug: () => undefined,
};

type LOGGER_TYPE = PinoLoggerService;

function asLogger<T>(logger: typeof consoleLogger): T {
  return logger as unknown as T;
}

async function main(): Promise<number> {
  const args = parseCli();
  if (args.help) {
    printHelp();
    return 0;
  }

  let resolvedSeasonStart: Date;
  let resolvedOpenDate: Date;

  if (args.wipeOnly) {
    // Wipe-only exits immediately after TRUNCATE; never validate or read
    // GAME_START_DATE so a stale env var can never block wiping the DB.
    const today = startOfUtcDay(new Date());
    resolvedSeasonStart = today;
    resolvedOpenDate = today;
  } else {
    const resolved = resolveInitScheduleDates({
      seasonStartRaw: args.seasonStart,
      initDateRaw: args.initDate,
      openDateRaw: args.openDate,
    });
    if (!resolved.ok) {
      console.error(`[init] ${resolved.error}`);
      return 1;
    }
    resolvedSeasonStart = resolved.seasonStart;
    resolvedOpenDate = resolved.openDate;

    const opensInFuture = resolvedSeasonStart.getTime() > Date.now();
    const beijingStart = new Date(resolvedSeasonStart.getTime() + 8 * 3600_000)
      .toISOString()
      .slice(0, 16)
      .replace('T', ' ');
    console.log(
      `[init] server open: ${resolvedOpenDate.toISOString().slice(0, 10)} | ` +
        `S1W1 kickoff anchor: ${resolvedSeasonStart.toISOString()} (${beijingStart} Beijing)` +
        (resolved.preSeasonDays > 0
          ? ` — Pre-Season window: ${resolved.preSeasonDays} day(s)`
          : '') +
        (opensInFuture ? ' [pre-season active]' : ' [live]'),
    );
  }

  console.log(
    `[init] connecting to ${process.env.DATABASE_HOST ?? 'localhost'}:${process.env.DATABASE_PORT ?? '5432'}/${process.env.DATABASE_NAME ?? '<db>'}...`,
  );
  const dataSource = new DataSource(DatabaseOptions.build());
  await dataSource.initialize();

  console.log('[init] connected');

  try {
    if (!args.force && !args.wipeOnly) {
      const already = await hasExistingInit(dataSource);
      if (already) {
        console.error(
          '[init] DB already initialized. Re-run with --force to wipe + rebuild.',
        );
        return 1;
      }
    }

    // Hand-roll the InitService collaborators from the
    // raw DataSource. The CLI runs outside the Nest DI
    // container, so we instantiate each generator with
    // its repository + the console logger.
    const ds = dataSource;
    const leagueGen = new LeagueGenerator(
      asLogger<LOGGER_TYPE>(consoleLogger),
      ds.getRepository(LeagueEntity),
    );
    const teamGen = new TeamGenerator(
      asLogger<LOGGER_TYPE>(consoleLogger),
      ds.getRepository(TeamEntity),
      ds.getRepository(PlayerEntity),
      ds.getRepository(StaffEntity),
      ds.getRepository(StadiumEntity),
      ds.getRepository(LeagueEntity),
      ds,
    );
    const scheduleGen = new ScheduleGenerator(
      asLogger<LOGGER_TYPE>(consoleLogger),
      ds.getRepository(MatchEntity),
      ds.getRepository(LeagueEntity),
      ds.getRepository(TeamEntity),
      ds.getRepository(StadiumEntity),
    );
    const weatherGen = new WeatherGenerator(
      asLogger<LOGGER_TYPE>(consoleLogger),
      ds.getRepository(WeatherEntity),
    );
    const presetGen = new TacticsPresetGenerator(
      asLogger<LOGGER_TYPE>(consoleLogger),
      ds.getRepository(TacticsPresetEntity),
      ds.getRepository(TeamEntity),
      ds.getRepository(PlayerEntity),
    );
    const announcementGen = new AnnouncementGenerator(
      asLogger<LOGGER_TYPE>(consoleLogger),
      ds.getRepository(AnnouncementEntity),
    );
    const cupGen = new CupGenerator(
      asLogger<LOGGER_TYPE>(consoleLogger),
      ds.getRepository(CupEntity),
      ds.getRepository(CupRoundEntity),
      ds.getRepository(CupEntryEntity),
      ds.getRepository(CupBracketSlotEntity),
      ds.getRepository(TeamEntity),
      ds.getRepository(LeagueEntity),
    );

    const svc = new InitService(
      asLogger<LOGGER_TYPE>(consoleLogger),
      ds,
      leagueGen,
      teamGen,
      scheduleGen,
      weatherGen,
      presetGen,
      announcementGen,
      cupGen,
    );

    const options: InitOptions = {
      initDate: resolvedSeasonStart,
      openDate: resolvedOpenDate,
      force: args.force,
      wipeOnly: args.wipeOnly,
      small: args.small,
    };
    const result = await svc.run(options);

    console.log(
      `[init] ✅ done in ${result.elapsedMs}ms` +
        (result.leagues !== undefined
          ? ` — ${result.leagues} leagues, ${result.teams} teams, ${result.matches} matches`
          : ''),
    );
    return 0;
  } catch (err) {
    console.error('[init] ❌ failed:', err);
    return 2;
  } finally {
    await dataSource.destroy();
  }
}

main().then(
  (code) => process.exit(code),
  (err) => {
    console.error('[init] ❌ uncaught:', err);
    process.exit(2);
  },
);
