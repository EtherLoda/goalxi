import { Injectable, Inject } from '@nestjs/common';
import { LOGGER_SERVICE, PinoLoggerService } from '@goalxi/logger';
import { DataSource } from 'typeorm';
import {
  LeagueEntity,
  SYSTEM_CONFIG_INIT_DATE_KEY,
  SYSTEM_CONFIG_OPEN_DATE_KEY,
  TeamEntity,
  startOfUtcDay,
} from '@goalxi/database';
import { LeagueGenerator } from '../bootstrap/generators/league.generator';
import { TeamGenerator } from '../bootstrap/generators/team.generator';
import { ScheduleGenerator } from '../bootstrap/generators/schedule.generator';
import { WeatherGenerator } from '../bootstrap/generators/weather.generator';
import { TacticsPresetGenerator } from '../bootstrap/generators/tactics-preset.generator';
import { AnnouncementGenerator } from '../bootstrap/generators/announcement.generator';
import { InitOptions } from './init.types';

/**
 * One-shot orchestrator for the production / dev game init.
 * Called from:
 *   - `scripts/init.ts` CLI (`pnpm init:run`).
 *   - `BootstrapService` when the system_config row is
 *     missing (auto-recover path, with sane defaults).
 *
 * The full init pipeline:
 *
 *   1. wipe            — drop every row from every game
 *                        table (only when `--force` or
 *                        `--wipe-only`)
 *   2. init_date       — write `system_config.init_date`
 *                        so later boots and the match
 *                        scheduler anchor on a stable
 *                        value
 *   3. leagues         — China I/II/III/IV pyramid (or
 *                        small pyramid under `--small`)
 *   4. teams           — 16 BOT teams per league, with
 *                        squad + staff + finance + fan
 *                        + stadium (via the shared
 *                        `createTeam` helper). Bot
 *                        teams have no owning user —
 *                        `team.userId` lands as null
 *                        for every row.
 *   5-8. parallel pass — presets / schedule /
 *                        weather / announcements.
 *                        Each reads from the team +
 *                        league tables that steps 3-4
 *                        just populated and writes to a
 *                        disjoint table, so they run in
 *                        parallel via `Promise.all`.
 *                        Wall-clock for the pass is
 *                        `max(t_presets, t_schedule,
 *                        t_weather, t_announcement)`
 *                        instead of the sum.
 *
 * Each step is idempotent on its own — re-running init
 * without `--force` is a no-op for every step that's
 * already done. The init date step is the only one that
 * always runs (it overwrites the previous value with the
 * CLI-supplied date so an "init-date-only" update is
 * possible via the CLI).
 */
@Injectable()
export class InitService {
  constructor(
    @Inject(LOGGER_SERVICE)
    private readonly logger: PinoLoggerService,
    private readonly dataSource: DataSource,
    private readonly leagueGenerator: LeagueGenerator,
    private readonly teamGenerator: TeamGenerator,
    private readonly scheduleGenerator: ScheduleGenerator,
    private readonly weatherGenerator: WeatherGenerator,
    private readonly tacticsPresetGenerator: TacticsPresetGenerator,
    private readonly announcementGenerator: AnnouncementGenerator,
  ) {}

  /**
   * The one entry point. Returns a small summary object so
   * the CLI can print a `Done in Nms, X leagues / Y teams /
   * Z matches` banner.
   */
  async run(options: InitOptions): Promise<InitResult> {
    const start = Date.now();
    const reporter = options.reporter;
    const seasonStart = startOfUtcDay(options.initDate);
    const openDate = startOfUtcDay(options.openDate ?? seasonStart);
    const openIso = openDate.toISOString().split('T')[0];
    const seasonIso = seasonStart.toISOString().split('T')[0];
    this.logger.info(
      `[Init] start (openDate=${openIso}, seasonStart=${seasonIso}, ` +
        `force=${options.force}, wipeOnly=${options.wipeOnly}, small=${options.small})`,
    );

    const runStep = async <T>(
      id: string,
      startLabel: string,
      fn: () => Promise<T>,
      succeedLabel: (value: T) => string,
    ): Promise<T> => {
      reporter?.stepStart(id, startLabel);
      try {
        const value = await fn();
        reporter?.stepSucceed(id, succeedLabel(value));
        return value;
      } catch (err) {
        reporter?.stepFail(id, `${startLabel} 失败`);
        throw err;
      }
    };

    // 1. wipe
    if (options.force || options.wipeOnly) {
      const wiped = await runStep(
        'wipe',
        '清空旧游戏数据表...',
        () => this.wipeAllData(),
        (w) => `清空旧游戏数据 — 已清空 ${w.tables} 张表（保留论坛版块与字典表）`,
      );
      this.logger.warn(`[Init] wiped ${wiped.tables} table(s)`);
      if (options.wipeOnly) {
        return {
          wiped: true,
          elapsedMs: Date.now() - start,
        };
      }
    }

    // 2. leagues
    await runStep(
      'leagues',
      options.small
        ? '生成联赛金字塔（开发模式: I + II.1）...'
        : '生成联赛金字塔（CN: I ~ IV.64）...',
      () => this.leagueGenerator.generatePyramid({ small: options.small }),
      () =>
        options.small
          ? '生成联赛金字塔 — 2 个联赛（I, II.1）'
          : '生成联赛金字塔 — 85 个联赛（I ~ IV.64）',
    );
    this.logger.info('[Init] leagues ensured');

    // 3. teams (includes squad + finance + fan + stadium + standing + post-enrichment)
    const expectedTeams = options.small ? 32 : 1360;
    await runStep(
      'teams',
      `创建球队与球员（0/${expectedTeams} 队）...`,
      () =>
        this.teamGenerator.generateAllTeams({
          small: options.small,
          onProgress: (current, total, detail) => {
            reporter?.stepProgress('teams', current, total, detail);
          },
        }),
      () =>
        `创建球队与球员 — ${expectedTeams.toLocaleString()} 支球队 / ${(expectedTeams * 16).toLocaleString()} 名球员（含球场、财务、球迷、积分榜、省份与 ELO）`,
    );
    this.logger.info('[Init] teams ensured');

    // Compute weather window: if there is a pre-season window
    // (`openDate < seasonStart`), start weather from `openDate` and extend
    // through the full first matchweek so pre-season UI weather pills and
    // Week 1 fixtures are both covered.
    const preSeasonDays = Math.max(
      0,
      Math.round((seasonStart.getTime() - openDate.getTime()) / 86_400_000),
    );
    const weatherStart = preSeasonDays > 0 ? openDate : seasonStart;
    const weatherDays = preSeasonDays + 7;

    // 4-7. presets / schedule / weather / announcements
    //     all read from the team + league tables that
    //     steps 2-3 just populated, and they each write
    //     to a disjoint table (`tactics_preset`, `match`,
    //     `weather`, `announcement`). Run them in
    //     parallel via Promise.all instead of serially.
    //     Cup generation is intentionally disabled for now.
    const parallelState = {
      presets: `0/${expectedTeams}`,
      schedule: `0/${options.small ? 2 : 85}`,
      weather: '生成中',
      announcements: '生成中',
    };
    const updateParallelText = () => {
      reporter?.stepText?.(
        'parallel',
        `并行生成配套数据 — 阵型 ${parallelState.presets} · 赛程 ${parallelState.schedule} · 天气 ${parallelState.weather} · 公告 ${parallelState.announcements}`,
      );
    };

    const [
      presetsResult,
      scheduleResult,
      weatherResult,
      announcementResult,
    ] = await runStep(
      'parallel',
      '并行生成默认阵型、赛季赛程、天气预报与开服公告...',
      () =>
        Promise.all([
          this.tacticsPresetGenerator
            .generate({
              onProgress: (current, total) => {
                parallelState.presets =
                  current >= total ? '✓' : `${current}/${total}`;
                updateParallelText();
              },
            })
            .then(() => {
              parallelState.presets = '✓';
              updateParallelText();
              return 'tactics presets';
            }),
          this.scheduleGenerator
            .generateSeason1Schedule(seasonStart, {
              onProgress: (current, total) => {
                parallelState.schedule =
                  current >= total ? '✓' : `${current}/${total} 联赛`;
                updateParallelText();
              },
            })
            .then(() => {
              parallelState.schedule = '✓';
              updateParallelText();
              return 'schedule';
            }),
          this.weatherGenerator
            .generateInitialWeather(weatherStart, weatherDays)
            .then(() => {
              parallelState.weather = '✓';
              updateParallelText();
              return 'weather';
            }),
          this.announcementGenerator
            .generate(seasonStart, openDate)
            .then(() => {
              parallelState.announcements = '✓';
              updateParallelText();
              return 'announcements';
            }),
        ]),
      () =>
        `生成配套数据 — 默认阵型 ✓ · S1 联赛赛程 ✓ · ${weatherDays} 天天气预报 ✓ · 开服公告 ✓`,
    );
    this.logger.info(
      `[Init] parallel pass ensured (${[
        presetsResult,
        scheduleResult,
        weatherResult,
        announcementResult,
      ].join(', ')})`,
    );

    // 8. system_config anchors — written LAST so an interrupted or failed
    //    init never leaves a half-populated DB marked as initialized.
    await runStep(
      'config',
      '写入系统时间锚点 (open_date / init_date)...',
      async () => {
        await this.writeConfigDate(SYSTEM_CONFIG_OPEN_DATE_KEY, openDate);
        await this.writeInitDate(seasonStart);
      },
      () => `写入系统时间锚点 — open_date=${openIso}, init_date=${seasonIso}`,
    );

    // summary
    const summary = await this.summarize();
    const elapsedMs = Date.now() - start;
    this.logger.info(
      `[Init] done in ${elapsedMs}ms — ` +
        `${summary.leagues} leagues, ${summary.teams} teams, ` +
        `${summary.matches} matches`,
    );

    return {
      wiped: false,
      elapsedMs,
      ...summary,
    };
  }

  // ---------- step implementations ----------

  private async writeInitDate(initDate: Date): Promise<void> {
    await this.writeConfigDate(SYSTEM_CONFIG_INIT_DATE_KEY, initDate);
  }

  private async writeConfigDate(key: string, date: Date): Promise<void> {
    const day = startOfUtcDay(date);
    const iso = day.toISOString().split('T')[0];
    // Upsert via the unique PK on `key`. We do this with a
    // raw query so the no-op (value unchanged) path doesn't
    // bump `updated_at` and pretend the init was redone.
    await this.dataSource.query(
      `INSERT INTO "system_config" ("key", "value", "created_at", "updated_at")
       VALUES ($1, $2, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
       ON CONFLICT ("key") DO UPDATE
         SET "value" = EXCLUDED."value",
             "updated_at" = CURRENT_TIMESTAMP
         WHERE "system_config"."value" IS DISTINCT FROM EXCLUDED."value"`,
      [key, iso],
    );
    this.logger.info(`[Init] system_config.${key} = ${iso}`);
  }

  private async wipeAllData(): Promise<{ tables: number }> {
    // TRUNCATE … RESTART IDENTITY CASCADE in one shot.
    // Schema is preserved (we don't DROP) and the
    // RESTART IDENTITY resets any serial PKs so a fresh
    // init has monotonic ids again.
    //
    // We explicitly list every game-state table so we
    // don't accidentally truncate something we shouldn't
    // (e.g. `migrations`).
    //
    // Two categories of tables are INTENTIONALLY omitted:
    //
    //   1. Dictionary / reference / migration-seeded config data
    //      shared across all environments (dev / staging / prod)
    //      with stable, hand-assigned ids:
    //        - `event_class_def`       (RFC 0002, SMALLINT PKs)
    //        - `event_outcome_def`     (RFC 0002, SMALLINT PKs)
    //        - `forum_category`        (seeded once by 1720000000000-CreateForumTables;
    //                                   init does not re-seed categories, so truncating
    //                                   it permanently bricks the forum. Instead we
    //                                   reset its thread_count/post_count counters to 0.)
    //      Truncating them would force a reseed from the
    //      migration on every --force init and risk id drift
    //      between environments.
    //
    //   2. Append-only audit tables that must outlive init
    //      so historical traceability isn't lost on rebuild:
    //        - `player_history` (legacy name pinned by tripwire spec)
    //
    // Both omissions are documented here so a future
    // contributor doesn't "fix" the omission by adding them
    // back without understanding the consequences. The
    // source-level tripwire spec in `init.service.spec.ts`
    // pins this list so a drift on either side (missing
    // table or wrongly-added table) fails the test.
    const tables = [
      'match_event',
      'match_tactics',
      'match_team_stats',
      'match_snapshot_bundle',
      'match_names',
      'player_match_rating',
      'match',
      'cup_bracket_slot',
      'cup_entry',
      'cup_round',
      'cup',
      'tactics_preset',
      'staff',
      'season_result',
      'transaction',
      'transfer_market_sale',
      'transfer_watch',
      'transfer_transaction',
      'player_event',
      'player_competition_stats',
      'player_transaction',
      'injury',
      'auction',
      'archived_player_event',
      'archived_transaction',
      'archived_player_competition_stats',
      'archived_season_result',
      'league_standing',
      'scout_candidate',
      'stadium_construction',
      'finance_season_summary',
      'finance',
      'bankruptcy_event',
      'fan',
      'stadium',
      'team_academy',
      'youth_training_log',
      'youth_offer',
      'youth_fixture_request',
      'youth_player',
      'youth_team',
      'youth_league',
      'player',
      'team',
      'league',
      'announcement_read',
      'announcement',
      'weather',
      'system_config',
      'session',
      'friendship',
      'mail_message_reference',
      'mail_message',
      'mail_thread_participant',
      'mail_block',
      'mail_thread',
      'forum_reaction',
      'forum_post',
      'forum_thread',
      'training_roster_lock',
      'training_update',
      'coach_player_assignment',
      '"user"',
    ];
    if (tables.length === 0) {
      return { tables: 0 };
    }
    const sql = `TRUNCATE TABLE ${tables.join(', ')} RESTART IDENTITY CASCADE`;
    this.logger.warn(`[Init] executing: ${sql.replace(/\s+/g, ' ')}`);
    await this.dataSource.query(sql);
    // Keep migration-seeded forum categories intact, but zero out their
    // cached counters now that all threads and posts have been wiped.
    await this.dataSource.query(
      `UPDATE "forum_category" SET "thread_count" = 0, "post_count" = 0`,
    );
    return { tables: tables.length };
  }

  private async summarize(): Promise<{
    leagues: number;
    teams: number;
    matches: number;
  }> {
    const [leagues, teams, matches] = await Promise.all([
      this.dataSource.getRepository(LeagueEntity).count(),
      this.dataSource.getRepository(TeamEntity).count(),
      this.dataSource
        .getRepository('match')
        .createQueryBuilder('m')
        .where('m.season = :s', { s: 1 })
        .getCount(),
    ]);
    return { leagues, teams, matches };
  }
}

export interface InitResult {
  wiped: boolean;
  elapsedMs: number;
  leagues?: number;
  teams?: number;
  matches?: number;
}
