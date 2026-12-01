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
  startOfUtcDay,
} from '@goalxi/database';
import { DatabaseOptions } from '../src/config/database-options';
import { InitService } from '../src/init/init.service';
import { InitOptions } from '../src/init/init.types';
import { resolveInitScheduleDates } from '../src/init/init-cli-dates';
import {
  createOraInitReporter,
  formatDuration,
} from '../src/init/init-cli-reporter';
import { LeagueGenerator } from '../src/bootstrap/generators/league.generator';
import { TeamGenerator } from '../src/bootstrap/generators/team.generator';
import { ScheduleGenerator } from '../src/bootstrap/generators/schedule.generator';
import { WeatherGenerator } from '../src/bootstrap/generators/weather.generator';
import { TacticsPresetGenerator } from '../src/bootstrap/generators/tactics-preset.generator';
import { AnnouncementGenerator } from '../src/bootstrap/generators/announcement.generator';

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
  const leagueCount = await dataSource
    .getRepository(LeagueEntity)
    .createQueryBuilder('l')
    .getCount();
  return leagueCount > 0;
}

// Quiet logger shim for the CLI: normal progress is rendered cleanly by `ora`,
// so raw info/warn/debug lines don't tear the spinner output.
const quietLogger = {
  info: () => undefined,
  warn: () => undefined,
  error: (m: string) => console.error(m),
  debug: () => undefined,
};

type LOGGER_TYPE = PinoLoggerService;

function asLogger<T>(logger: typeof quietLogger): T {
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
  let preSeasonDays = 0;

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
      console.error(`✖ ${resolved.error}`);
      return 1;
    }
    resolvedSeasonStart = resolved.seasonStart;
    resolvedOpenDate = resolved.openDate;
    preSeasonDays = resolved.preSeasonDays;
  }

  const dbHost = process.env.DATABASE_HOST ?? 'localhost';
  const dbPort = process.env.DATABASE_PORT ?? '5432';
  const dbName = process.env.DATABASE_NAME ?? 'goalxi';

  console.log('');
  console.log('⚽ GoalXI Game Initialization');
  console.log('────────────────────────────────────────────────────────');
  console.log(`  数据库   : ${dbHost}:${dbPort}/${dbName}`);
  if (args.wipeOnly) {
    console.log('  模式     : 仅清空游戏数据 (--wipe-only)');
  } else {
    const modeLabel = args.small
      ? '开发精简模式 (2 联赛 / 32 球队)'
      : '完整金字塔模式 (85 联赛 / 1,360 球队)';
    const beijingStart = new Date(resolvedSeasonStart.getTime() + 8 * 3600_000)
      .toISOString()
      .slice(0, 16)
      .replace('T', ' ');
    const statusTag =
      resolvedSeasonStart.getTime() > Date.now() ? '季前备战中' : '已开赛';
    console.log(`  模式     : ${modeLabel}${args.force ? ' · --force 重建' : ''}`);
    console.log(
      `  开服日期 : ${resolvedOpenDate.toISOString().slice(0, 10)} (UTC 00:00)`,
    );
    console.log(
      `  S1W1开赛 : ${resolvedSeasonStart.toISOString().slice(0, 10)} 00:00 UTC (${beijingStart} 北京时间) [${statusTag}]`,
    );
    if (preSeasonDays > 0) {
      console.log(`  季前窗口 : ${preSeasonDays} 天季前备战期`);
    }
  }
  console.log('────────────────────────────────────────────────────────');

  const reporter = createOraInitReporter();
  const dataSource = new DataSource(DatabaseOptions.build());

  reporter.stepStart('db', `连接数据库 ${dbHost}:${dbPort}/${dbName}...`);
  try {
    await dataSource.initialize();
    reporter.stepSucceed('db', `连接数据库 — ${dbHost}:${dbPort}/${dbName}`);
  } catch (err) {
    reporter.stepFail('db', `连接数据库失败 — ${dbHost}:${dbPort}/${dbName}`);
    console.error(err);
    return 2;
  }

  try {
    if (!args.force && !args.wipeOnly) {
      reporter.stepStart('check', '检查数据库初始化状态...');
      const already = await hasExistingInit(dataSource);
      if (already) {
        reporter.stepFail(
          'check',
          '数据库已初始化，请加 --force 参数清空并重建',
        );
        return 1;
      }
      reporter.stepSucceed('check', '检查数据库状态 — 空库，可安全初始化');
    }

    const ds = dataSource;
    const leagueGen = new LeagueGenerator(
      asLogger<LOGGER_TYPE>(quietLogger),
      ds.getRepository(LeagueEntity),
    );
    const teamGen = new TeamGenerator(
      asLogger<LOGGER_TYPE>(quietLogger),
      ds.getRepository(TeamEntity),
      ds.getRepository(PlayerEntity),
      ds.getRepository(StaffEntity),
      ds.getRepository(StadiumEntity),
      ds.getRepository(LeagueEntity),
      ds,
    );
    const scheduleGen = new ScheduleGenerator(
      asLogger<LOGGER_TYPE>(quietLogger),
      ds.getRepository(MatchEntity),
      ds.getRepository(LeagueEntity),
      ds.getRepository(TeamEntity),
      ds.getRepository(StadiumEntity),
    );
    const weatherGen = new WeatherGenerator(
      asLogger<LOGGER_TYPE>(quietLogger),
      ds.getRepository(WeatherEntity),
    );
    const presetGen = new TacticsPresetGenerator(
      asLogger<LOGGER_TYPE>(quietLogger),
      ds.getRepository(TacticsPresetEntity),
      ds.getRepository(TeamEntity),
      ds.getRepository(PlayerEntity),
    );
    const announcementGen = new AnnouncementGenerator(
      asLogger<LOGGER_TYPE>(quietLogger),
      ds.getRepository(AnnouncementEntity),
    );

    const svc = new InitService(
      asLogger<LOGGER_TYPE>(quietLogger),
      ds,
      leagueGen,
      teamGen,
      scheduleGen,
      weatherGen,
      presetGen,
      announcementGen,
    );

    const options: InitOptions = {
      initDate: resolvedSeasonStart,
      openDate: resolvedOpenDate,
      force: args.force,
      wipeOnly: args.wipeOnly,
      small: args.small,
      reporter,
    };
    const result = await svc.run(options);

    console.log('────────────────────────────────────────────────────────');
    if (result.wiped) {
      console.log(`✅ 清库完成，总耗时 ${formatDuration(result.elapsedMs)}`);
    } else {
      console.log(
        `✅ 初始化全部完成，总耗时 ${formatDuration(result.elapsedMs)} — ` +
          `${result.leagues ?? 0} 联赛 · ${(result.teams ?? 0).toLocaleString()} 球队 · ${(result.matches ?? 0).toLocaleString()} 场比赛`,
      );
    }
    console.log('');
    return 0;
  } catch (err) {
    reporter.stopIfSpinning();
    console.error('\n❌ 初始化失败:', err);
    return 2;
  } finally {
    await dataSource.destroy();
  }
}

main().then(
  (code) => process.exit(code),
  (err) => {
    console.error('\n❌ 未捕获异常:', err);
    process.exit(2);
  },
);
