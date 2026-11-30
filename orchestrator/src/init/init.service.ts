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
import { CupGenerator } from '../bootstrap/generators/cup.generator';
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
    private readonly cupGenerator: CupGenerator,
  ) {}

  /**
   * The one entry point. Returns a small summary object so
   * the CLI can print a `Done in Nms, X leagues / Y teams /
   * Z matches` banner.
   */
  async run(options: InitOptions): Promise<InitResult> {
    const start = Date.now();
    const seasonStart = startOfUtcDay(options.initDate);
    const openDate = startOfUtcDay(options.openDate ?? seasonStart);
    this.logger.info(
      `[Init] start (openDate=${openDate.toISOString().split('T')[0]}, ` +
        `seasonStart=${seasonStart.toISOString().split('T')[0]}, ` +
        `force=${options.force}, wipeOnly=${options.wipeOnly}, small=${options.small})`,
    );

    // 1. wipe
    if (options.force || options.wipeOnly) {
      const wiped = await this.wipeAllData();
      this.logger.warn(`[Init] wiped ${wiped.tables} table(s)`);
      if (options.wipeOnly) {
        return {
          wiped: true,
          elapsedMs: Date.now() - start,
        };
      }
    }

    // 2. leagues
    await this.leagueGenerator.generatePyramid({ small: options.small });
    this.logger.info('[Init] leagues ensured');

    // 3. teams (includes the post-enrichment pass for
    //    city, foundedYear, jerseyTertiary, eloRating,
    //    bio, and stadium.name). Bot teams have no
    //    owning user — `team.userId` lands as null
    //    for every row, no fake `bot_manager` user is
    //    created. The onboarding claim flow is the
    //    only path that flips a team to a real
    //    owner. See `CreateTeamParams.userId` for the
    //    rationale.
    await this.teamGenerator.generateAllTeams({
      small: options.small,
    });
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

    // 4-8. presets / schedule / weather / announcements / cup
    //     all read from the team + league tables that
    //     steps 2-3 just populated, and they each write
    //     to a disjoint table (`tactics_preset`, `match`,
    //     `weather`, `announcement`, `cup*`). Run them in
    //     parallel via Promise.all instead of serially.
    const [
      presetsResult,
      scheduleResult,
      weatherResult,
      announcementResult,
      cupResult,
    ] = await Promise.all([
      this.tacticsPresetGenerator.generate().then(() => 'tactics presets'),
      this.scheduleGenerator
        .generateSeason1Schedule(seasonStart)
        .then(() => 'schedule'),
      this.weatherGenerator
        .generateInitialWeather(weatherStart, weatherDays)
        .then(() => 'weather'),
      this.announcementGenerator
        .generate(seasonStart, openDate)
        .then(() => 'announcements'),
      this.cupGenerator
        .generateCupForSeason(1, seasonStart)
        .then(() => 'national cup'),
    ]);
    this.logger.info(
      `[Init] parallel pass ensured (${[
        presetsResult,
        scheduleResult,
        weatherResult,
        announcementResult,
        cupResult,
      ].join(', ')})`,
    );

    // 9. system_config anchors — written LAST so an interrupted or failed
    //    init never leaves a half-populated DB marked as initialized.
    await this.writeConfigDate(SYSTEM_CONFIG_OPEN_DATE_KEY, openDate);
    await this.writeInitDate(seasonStart);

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
