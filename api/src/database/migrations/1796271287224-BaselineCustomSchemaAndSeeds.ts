import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Companion to BaselineSchema1796271287223 for database objects that TypeORM
 * entity metadata does not represent directly:
 *   - PostgreSQL extensions (`pg_trgm`) and GIN trigram search indexes
 *   - `match_event` range checks and partial/GIN indexes
 *   - Non-entity operational tables (`player_match_rating`,
 *     `match_snapshot_bundle`, `match_names`) with integer `match_id` FKs
 *   - Partial unique / filter indexes & CHECK constraints from legacy migrations
 *   - Reference dictionary seeds (`event_class_def`, `event_outcome_def`,
 *     system user, `forum_category`, initial welcome `forum_thread`)
 */
export class BaselineCustomSchemaAndSeeds1796271287224
  implements MigrationInterface
{
  name = 'BaselineCustomSchemaAndSeeds1796271287224';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1. pg_trgm extension + GIN trigram search indexes
    await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS "pg_trgm"`);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_team_name_trgm"
      ON "team" USING GIN (name gin_trgm_ops)
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_player_name_trgm"
      ON "player" USING GIN (name gin_trgm_ops)
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_league_name_trgm"
      ON "league" USING GIN (name gin_trgm_ops)
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_player_latin_name_trgm"
      ON "player" USING GIN (latin_name gin_trgm_ops)
      WHERE latin_name IS NOT NULL
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_team_name"
      ON "team" (LOWER("name"))
      WHERE "deleted_at" IS NULL
    `);

    // 2. match_event constraints and partial/GIN indexes
    await queryRunner.query(`
      ALTER TABLE "match_event"
        ADD CONSTRAINT "chk_event_class_id_range"
          CHECK ("event_class_id" BETWEEN 1 AND 100),
        ADD CONSTRAINT "chk_outcome_id_range"
          CHECK ("outcome_id" IS NULL OR "outcome_id" BETWEEN 1 AND 100)
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_event_primary_specialty"
      ON "match_event" ("primary_specialty_code")
      WHERE "primary_specialty_code" IS NOT NULL
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_player_specialty_fires"
      ON "match_event" ("player_id", "primary_specialty_code")
      WHERE "primary_specialty_code" IS NOT NULL
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_event_specialty_gin"
      ON "match_event" USING GIN ("specialty_contributions" jsonb_path_ops)
      WHERE "specialty_contributions" IS NOT NULL
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_event_class_outcome"
      ON "match_event" ("event_class_id", "outcome_id")
      WHERE "event_class_id" IS NOT NULL
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_player_class_outcome"
      ON "match_event" ("player_id", "event_class_id", "outcome_id")
      WHERE "player_id" IS NOT NULL AND "event_class_id" IS NOT NULL
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_match_event_pending_reveal"
      ON "match_event" ("event_scheduled_time")
      WHERE "is_revealed" = false
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_match_event_snapshot_pending"
      ON "match_event" ("match_id")
      WHERE "type_name" = 'snapshot'
    `);

    // 3. Non-entity operational tables (numeric int match_id & player_id)
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "player_match_rating" (
        "match_id" integer NOT NULL,
        "player_id" integer NOT NULL,
        "rating" real NOT NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "PK_player_match_rating" PRIMARY KEY ("match_id", "player_id"),
        CONSTRAINT "FK_player_match_rating_match" FOREIGN KEY ("match_id")
          REFERENCES "match"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_player_match_rating_player"
      ON "player_match_rating" ("player_id")
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "match_snapshot_bundle" (
        "match_id" integer NOT NULL,
        "snapshots" jsonb NOT NULL,
        "snapshot_count" smallint NOT NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "PK_match_snapshot_bundle" PRIMARY KEY ("match_id"),
        CONSTRAINT "FK_match_snapshot_bundle_match" FOREIGN KEY ("match_id")
          REFERENCES "match"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(`
      DO $$
      BEGIN
        ALTER TABLE "match_snapshot_bundle"
          ALTER COLUMN "snapshots" SET COMPRESSION lz4;
      EXCEPTION WHEN OTHERS THEN
        RAISE NOTICE 'lz4 compression unavailable, keeping default: %', SQLERRM;
      END
      $$
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "match_names" (
        "match_id" integer NOT NULL,
        "names" jsonb NOT NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "PK_match_names" PRIMARY KEY ("match_id"),
        CONSTRAINT "FK_match_names_match" FOREIGN KEY ("match_id")
          REFERENCES "match"("id") ON DELETE CASCADE
      )
    `);

    // 4. Domain CHECK constraints and partial/specialized indexes
    await queryRunner.query(`
      ALTER TABLE "finance"
      ADD CONSTRAINT "finance_balance_floor" CHECK ("balance" >= -1000000)
    `);
    await queryRunner.query(`
      ALTER TABLE "player"
      ADD CONSTRAINT "CHK_player_shirt_number"
      CHECK ("shirt_number" IS NULL OR ("shirt_number" BETWEEN 1 AND 50))
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_player_team_shirt_number"
      ON "player" ("team_id", "shirt_number")
      WHERE "shirt_number" IS NOT NULL AND "deleted_at" IS NULL
    `);
    await queryRunner.query(`
      ALTER TABLE "stadium"
      ADD CONSTRAINT "CHK_stadium_level" CHECK ("level" >= 1 AND "level" <= 5)
    `);
    await queryRunner.query(`
      ALTER TABLE "team"
        ADD CONSTRAINT "CHK_team_financial_status"
          CHECK ("financial_status" IN ('healthy', 'warning', 'critical', 'bankrupt')),
        ADD CONSTRAINT "CHK_team_floor_weeks"
          CHECK ("floor_weeks" >= 0)
    `);
    await queryRunner.query(`
      ALTER TABLE "team_academy"
        ADD CONSTRAINT "CHK_team_academy_rating" CHECK ("rating" BETWEEN 1 AND 5),
        ADD CONSTRAINT "CHK_team_academy_capacity" CHECK ("capacity" BETWEEN 1 AND 40)
    `);
    await queryRunner.query(`
      ALTER TABLE "bankruptcy_event"
        ADD CONSTRAINT "CHK_bankruptcy_event_kind"
          CHECK ("kind" IN ('warning', 'critical', 'bankruptcy')),
        ADD CONSTRAINT "CHK_bankruptcy_event_mail_status"
          CHECK ("mail_status" IN ('pending', 'sent', 'failed', 'skipped'))
    `);
    await queryRunner.query(`
      ALTER TABLE "cup"
      ADD CONSTRAINT "CHK_cup_status"
      CHECK ("status" IN ('pending', 'in_progress', 'completed', 'cancelled'))
    `);
    await queryRunner.query(`
      ALTER TABLE "cup_round"
        ADD CONSTRAINT "CHK_cup_round_kind"
          CHECK ("kind" IN ('qualifying', 'proper', 'knockout', 'final')),
        ADD CONSTRAINT "CHK_cup_round_status"
          CHECK ("status" IN ('pending', 'in_progress', 'completed'))
    `);
    await queryRunner.query(`
      ALTER TABLE "cup_entry"
        ADD CONSTRAINT "CHK_cup_entry_tier_positive" CHECK ("tier" >= 1),
        ADD CONSTRAINT "CHK_cup_entry_seed_positive" CHECK ("seed_rank" >= 0),
        ADD CONSTRAINT "CHK_cup_entry_elo_range" CHECK ("elo_snapshot" BETWEEN 0 AND 5000)
    `);
    await queryRunner.query(`
      ALTER TABLE "cup_bracket_slot"
        ADD CONSTRAINT "CHK_cup_bracket_slot_isbye" CHECK (
          (NOT "is_bye") OR ("is_bye" AND "home_team_id" IS NOT NULL AND "away_team_id" IS NULL)
        ),
        ADD CONSTRAINT "FK_cup_bracket_slot_winner"
          FOREIGN KEY ("winner_team_id") REFERENCES "team"("id") ON DELETE SET NULL
    `);
    await queryRunner.query(`
      ALTER TABLE "scout_candidate"
        ADD CONSTRAINT "FK_scout_candidate_team_id"
          FOREIGN KEY ("team_id") REFERENCES "team"("id") ON DELETE CASCADE
    `);
    await queryRunner.query(`
      ALTER TABLE "transfer_watch"
        ADD CONSTRAINT "FK_transfer_watch_team"
          FOREIGN KEY ("team_id") REFERENCES "team"("id") ON DELETE CASCADE
    `);
    await queryRunner.query(`
      ALTER TABLE "transfer_market_sale"
        ADD CONSTRAINT "FK_tms_tx"
          FOREIGN KEY ("transfer_transaction_id") REFERENCES "transfer_transaction"("id") ON DELETE CASCADE
    `);
    await queryRunner.query(`
      ALTER TABLE "player"
        ADD CONSTRAINT "FK_player_sell_on_team"
          FOREIGN KEY ("sell_on_team_id") REFERENCES "team"("id") ON DELETE SET NULL
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_match_unsettled"
      ON "match" ("completed_at")
      WHERE "settled_at" IS NULL AND "status" = 'completed'
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_announcement_feed"
      ON "announcement" ("is_active", "published_at" DESC)
    `);

    // 5. Reference dictionaries & baseline seeds
    await queryRunner.query(`
      INSERT INTO "event_class_def" ("id", "code", "family", "outcomes", "is_visible", "sort_order", "description") VALUES
        ( 1, 'KICKOFF',       'neutral',  ARRAY[]::SMALLINT[],               TRUE,  10, '{"zh":"开球","en":"Kick-off"}'),
        ( 2, 'PERIOD',        'period',   ARRAY[26,27]::SMALLINT[],          TRUE,  20, '{"zh":"时段","en":"Period"}'),
        ( 3, 'SHOT',          'positive', ARRAY[1,2,3,4]::SMALLINT[],        TRUE,  30, '{"zh":"射门","en":"Shot"}'),
        ( 4, 'FOUL',          'negative', ARRAY[5,6,7,8,9]::SMALLINT[],      TRUE,  40, '{"zh":"犯规","en":"Foul"}'),
        ( 5, 'FREE_KICK',     'neutral',  ARRAY[10,11,12]::SMALLINT[],       TRUE,  50, '{"zh":"任意球","en":"Free kick"}'),
        ( 6, 'CORNER',        'neutral',  ARRAY[10,11]::SMALLINT[],          TRUE,  60, '{"zh":"角球","en":"Corner"}'),
        ( 7, 'PENALTY',       'positive', ARRAY[1,4,13]::SMALLINT[],         TRUE,  70, '{"zh":"点球","en":"Penalty"}'),
        ( 8, 'SUBSTITUTION',  'neutral',  ARRAY[14,15,16]::SMALLINT[],       TRUE,  80, '{"zh":"换人","en":"Substitution"}'),
        ( 9, 'INJURY',        'negative', ARRAY[17,18]::SMALLINT[],          TRUE,  90, '{"zh":"伤病","en":"Injury"}'),
        (10, 'VAR',           'neutral',  ARRAY[19,20,21,22,23]::SMALLINT[], TRUE, 100, '{"zh":"VAR","en":"VAR decision"}'),
        (11, 'OWN_GOAL',      'positive', ARRAY[]::SMALLINT[],               TRUE, 110, '{"zh":"乌龙球","en":"Own goal"}'),
        (12, 'CELEBRATION',   'positive', ARRAY[]::SMALLINT[],               TRUE, 120, '{"zh":"庆祝","en":"Celebration"}'),
        (13, 'LINEUP',        'neutral',  ARRAY[24,25]::SMALLINT[],          TRUE, 130, '{"zh":"出场名单","en":"Lineup"}'),
        (14, 'WEATHER',       'neutral',  ARRAY[]::SMALLINT[],               TRUE, 140, '{"zh":"天气","en":"Weather"}'),
        (15, 'ATTENDANCE',    'neutral',  ARRAY[]::SMALLINT[],               TRUE, 150, '{"zh":"上座","en":"Attendance"}'),
        (16, 'MATCH_META',    'period',   ARRAY[26,27,28]::SMALLINT[],       TRUE, 160, '{"zh":"比赛元信息","en":"Match meta"}'),
        (17, 'SNAPSHOT',      'neutral',  ARRAY[]::SMALLINT[],               FALSE,990, '{"zh":"快照","en":"Snapshot"}'),
        (18, 'TURNOVER',      'neutral',  ARRAY[29]::SMALLINT[],             TRUE, 170, '{"zh":"球权转换","en":"Turnover"}')
      ON CONFLICT ("id") DO NOTHING
    `);

    await queryRunner.query(`
      INSERT INTO "event_outcome_def" ("id", "code", "is_positive", "is_countable", "sort_order", "description") VALUES
        ( 1, 'GOAL',             TRUE,  TRUE,  10, '{"zh":"进球","en":"Goal"}'),
        ( 2, 'SAVE',             TRUE,  TRUE,  20, '{"zh":"扑救","en":"Save"}'),
        ( 3, 'BLOCKED',          FALSE, TRUE,  30, '{"zh":"封堵","en":"Blocked"}'),
        ( 4, 'MISS',             FALSE, TRUE,  40, '{"zh":"射偏","en":"Miss"}'),
        ( 5, 'WARNING',          FALSE, FALSE, 50, '{"zh":"口头警告","en":"Warning"}'),
        ( 6, 'YELLOW',           FALSE, TRUE,  60, '{"zh":"黄牌","en":"Yellow card"}'),
        ( 7, 'SECOND_YELLOW',    FALSE, TRUE,  70, '{"zh":"第二张黄牌","en":"Second yellow"}'),
        ( 8, 'RED',              FALSE, TRUE,  80, '{"zh":"红牌","en":"Red card"}'),
        ( 9, 'PENALTY_AWARDED',  FALSE, TRUE,  90, '{"zh":"判罚点球","en":"Penalty awarded"}'),
        (10, 'AWARDED',          FALSE, FALSE,100, '{"zh":"判给","en":"Awarded"}'),
        (11, 'TAKEN',            FALSE, TRUE, 110, '{"zh":"开出","en":"Taken"}'),
        (12, 'DIRECT_GOAL',      TRUE,  TRUE, 120, '{"zh":"直接任意球破门","en":"Direct free-kick goal"}'),
        (13, 'SAVED',            TRUE,  TRUE, 130, '{"zh":"点球扑出","en":"Penalty saved"}'),
        (14, 'TACTICAL',         TRUE,  FALSE,140, '{"zh":"战术调整","en":"Tactical"}'),
        (15, 'SUB_INJURY',       TRUE,  FALSE,150, '{"zh":"因伤换人","en":"Injury sub"}'),
        (16, 'SUB_TIRED',        TRUE,  FALSE,160, '{"zh":"体能换人","en":"Tiredness sub"}'),
        (17, 'INJURY_MILD',      FALSE, TRUE, 170, '{"zh":"轻伤","en":"Mild injury"}'),
        (18, 'INJURY_SEVERE',    FALSE, TRUE, 180, '{"zh":"重伤","en":"Severe injury"}'),
        (19, 'GOAL_AWARDED',     TRUE,  TRUE, 190, '{"zh":"进球有效","en":"Goal awarded"}'),
        (20, 'GOAL_DENIED',      FALSE, TRUE, 200, '{"zh":"进球无效","en":"Goal denied"}'),
        (21, 'PENALTY_DENIED',   FALSE, TRUE, 210, '{"zh":"点球取消","en":"Penalty denied"}'),
        (22, 'RED_CARD',         FALSE, TRUE, 220, '{"zh":"红牌罚下","en":"Red card via VAR"}'),
        (23, 'CANCELLED',        FALSE, FALSE,230, '{"zh":"取消","en":"Cancelled"}'),
        (24, 'HOME',             TRUE,  FALSE,240, '{"zh":"主队","en":"Home"}'),
        (25, 'AWAY',             TRUE,  FALSE,250, '{"zh":"客队","en":"Away"}'),
        (26, 'START',            TRUE,  FALSE,260, '{"zh":"开始","en":"Start"}'),
        (27, 'END',              FALSE, FALSE,270, '{"zh":"结束","en":"End"}'),
        (28, 'FORFEIT',          FALSE, TRUE, 280, '{"zh":"弃权","en":"Forfeit"}'),
        (29, 'INTERCEPT',        TRUE,  TRUE, 290, '{"zh":"断球","en":"Intercepted"}')
      ON CONFLICT ("id") DO NOTHING
    `);

    await queryRunner.query(`
      INSERT INTO "user" (
        "id", "username", "email", "password", "supporter_level", "created_at", "updated_at"
      ) VALUES (
        '00000000-0000-0000-0000-000000000001',
        'system',
        'system@goalxi.local',
        '!disabled-system-account!',
        0,
        now(),
        now()
      ) ON CONFLICT ("id") DO NOTHING
    `);

    await queryRunner.query(`
      INSERT INTO "forum_category" (
        "id", "slug", "name", "description", "scope_type", "created_at", "updated_at"
      ) VALUES
        (1, 'announcements',   'Announcements',   'Official news from the GoalXI team.',   'public', now(), now()),
        (2, 'general',         'General',         'Off-topic chat and introductions.',     'public', now(), now()),
        (3, 'tactics',         'Tactics',         'Formations, player roles, set pieces.', 'public', now(), now()),
        (4, 'transfer-market', 'Transfer Market', 'Buy, sell, and discuss transfers.',     'public', now(), now())
      ON CONFLICT ("id") DO NOTHING
    `);
    await queryRunner.query(`
      SELECT setval(
        pg_get_serial_sequence('forum_category', 'id'),
        GREATEST((SELECT COALESCE(MAX("id"), 0) FROM "forum_category"), 1)
      )
    `);

    await queryRunner.query(`
      INSERT INTO "forum_thread" (
        "id", "category_id", "author_id", "title", "body", "is_pinned",
        "reply_count", "hot_score", "created_at", "updated_at"
      ) VALUES (
        1,
        1,
        '00000000-0000-0000-0000-000000000001',
        'Welcome to GoalXI',
        'Welcome to the GoalXI community forum!\n\nThis is a place to talk tactics, swap transfer tips, report bugs, and get to know other managers.\n\nA few quick rules:\n- Be respectful. We play a game, not a war.\n- No spam, ads, or multi-account abuse.\n- Bug reports go in the right category so the team can find them.\n\nHave fun, and may your team lift the cup.',
        true,
        0,
        100,
        now(),
        now()
      ) ON CONFLICT ("id") DO NOTHING
    `);
    await queryRunner.query(`
      SELECT setval(
        pg_get_serial_sequence('forum_thread', 'id'),
        GREATEST((SELECT COALESCE(MAX("id"), 0) FROM "forum_thread"), 1)
      )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM "forum_thread" WHERE "id" = 1`);
    await queryRunner.query(
      `DELETE FROM "forum_category" WHERE "id" IN (1, 2, 3, 4)`,
    );
    await queryRunner.query(
      `DELETE FROM "user" WHERE "id" = '00000000-0000-0000-0000-000000000001'`,
    );
    await queryRunner.query(
      `DELETE FROM "event_outcome_def" WHERE "id" BETWEEN 1 AND 29`,
    );
    await queryRunner.query(
      `DELETE FROM "event_class_def" WHERE "id" BETWEEN 1 AND 18`,
    );

    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_announcement_feed"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_match_unsettled"`);
    await queryRunner.query(
      `ALTER TABLE "player" DROP CONSTRAINT IF EXISTS "FK_player_sell_on_team"`,
    );
    await queryRunner.query(
      `ALTER TABLE "transfer_market_sale" DROP CONSTRAINT IF EXISTS "FK_tms_tx"`,
    );
    await queryRunner.query(
      `ALTER TABLE "transfer_watch" DROP CONSTRAINT IF EXISTS "FK_transfer_watch_team"`,
    );
    await queryRunner.query(
      `ALTER TABLE "scout_candidate" DROP CONSTRAINT IF EXISTS "FK_scout_candidate_team_id"`,
    );
    await queryRunner.query(`
      ALTER TABLE "cup_bracket_slot"
        DROP CONSTRAINT IF EXISTS "FK_cup_bracket_slot_winner",
        DROP CONSTRAINT IF EXISTS "CHK_cup_bracket_slot_isbye"
    `);
    await queryRunner.query(`
      ALTER TABLE "cup_entry"
        DROP CONSTRAINT IF EXISTS "CHK_cup_entry_elo_range",
        DROP CONSTRAINT IF EXISTS "CHK_cup_entry_seed_positive",
        DROP CONSTRAINT IF EXISTS "CHK_cup_entry_tier_positive"
    `);
    await queryRunner.query(`
      ALTER TABLE "cup_round"
        DROP CONSTRAINT IF EXISTS "CHK_cup_round_status",
        DROP CONSTRAINT IF EXISTS "CHK_cup_round_kind"
    `);
    await queryRunner.query(
      `ALTER TABLE "cup" DROP CONSTRAINT IF EXISTS "CHK_cup_status"`,
    );
    await queryRunner.query(`
      ALTER TABLE "bankruptcy_event"
        DROP CONSTRAINT IF EXISTS "CHK_bankruptcy_event_mail_status",
        DROP CONSTRAINT IF EXISTS "CHK_bankruptcy_event_kind"
    `);
    await queryRunner.query(`
      ALTER TABLE "team_academy"
        DROP CONSTRAINT IF EXISTS "CHK_team_academy_capacity",
        DROP CONSTRAINT IF EXISTS "CHK_team_academy_rating"
    `);
    await queryRunner.query(`
      ALTER TABLE "team"
        DROP CONSTRAINT IF EXISTS "CHK_team_floor_weeks",
        DROP CONSTRAINT IF EXISTS "CHK_team_financial_status"
    `);
    await queryRunner.query(
      `ALTER TABLE "stadium" DROP CONSTRAINT IF EXISTS "CHK_stadium_level"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "UQ_player_team_shirt_number"`,
    );
    await queryRunner.query(
      `ALTER TABLE "player" DROP CONSTRAINT IF EXISTS "CHK_player_shirt_number"`,
    );
    await queryRunner.query(
      `ALTER TABLE "finance" DROP CONSTRAINT IF EXISTS "finance_balance_floor"`,
    );

    await queryRunner.query(`DROP TABLE IF EXISTS "match_names"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "match_snapshot_bundle"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_player_match_rating_player"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "player_match_rating"`);

    await queryRunner.query(
      `DROP INDEX IF EXISTS "idx_match_event_snapshot_pending"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "idx_match_event_pending_reveal"`,
    );
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_player_class_outcome"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_event_class_outcome"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_event_specialty_gin"`);
    await queryRunner.query(
      `DROP INDEX IF EXISTS "idx_player_specialty_fires"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "idx_event_primary_specialty"`,
    );
    await queryRunner.query(`
      ALTER TABLE "match_event"
        DROP CONSTRAINT IF EXISTS "chk_outcome_id_range",
        DROP CONSTRAINT IF EXISTS "chk_event_class_id_range"
    `);

    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_team_name"`);
    await queryRunner.query(
      `DROP INDEX IF EXISTS "idx_player_latin_name_trgm"`,
    );
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_league_name_trgm"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_player_name_trgm"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_team_name_trgm"`);
  }
}
