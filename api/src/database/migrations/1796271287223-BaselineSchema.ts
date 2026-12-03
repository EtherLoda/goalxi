import { MigrationInterface, QueryRunner } from "typeorm";

export class BaselineSchema1796271287223 implements MigrationInterface {
    name = 'BaselineSchema1796271287223'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
            CREATE TABLE "session" (
                "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
                "hash" character varying(255) NOT NULL,
                "user_id" uuid NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "PK_session_id" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE TABLE "user" (
                "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
                "username" character varying(50),
                "email" character varying,
                "password" character varying NOT NULL,
                "bio" character varying NOT NULL DEFAULT '',
                "nickname" character varying(50),
                "avatar" character varying NOT NULL DEFAULT '',
                "supporter_level" integer NOT NULL DEFAULT '0',
                "role" character varying(20) NOT NULL DEFAULT 'user',
                "onboarding_status" character varying(20) NOT NULL DEFAULT 'teamless',
                "bankruptcy_until" TIMESTAMP WITH TIME ZONE,
                "preferred_language" character varying(8) NOT NULL DEFAULT 'en',
                "timezone" character varying(64) NOT NULL DEFAULT 'UTC',
                "squad_sort" character varying(64),
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "PK_user_id" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE UNIQUE INDEX "UQ_user_username" ON "user" ("username")
            WHERE "deleted_at" IS NULL
        `);
        await queryRunner.query(`
            CREATE UNIQUE INDEX "UQ_user_email" ON "user" ("email")
            WHERE "deleted_at" IS NULL
                AND "email" IS NOT NULL
        `);
        await queryRunner.query(`
            CREATE TABLE "league" (
                "id" SERIAL NOT NULL,
                "name" character varying NOT NULL,
                "country" character varying(2) NOT NULL DEFAULT 'CN',
                "tier" integer NOT NULL DEFAULT '1',
                "tierDivision" integer NOT NULL DEFAULT '1',
                "maxTeams" integer NOT NULL DEFAULT '16',
                "promotion_slots" integer NOT NULL DEFAULT '1',
                "playoff_slots" integer NOT NULL DEFAULT '4',
                "relegation_slots" integer NOT NULL DEFAULT '4',
                "status" character varying NOT NULL DEFAULT 'active',
                "parent_league_id" integer,
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "PK_league_id" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_league_country_tier_division" ON "league" ("country", "tier", "tierDivision")
        `);
        await queryRunner.query(`
            CREATE TABLE "team" (
                "id" SERIAL NOT NULL,
                "user_id" uuid,
                "manager_since" TIMESTAMP WITH TIME ZONE,
                "league_id" integer,
                "name" character varying NOT NULL,
                "short_code" character varying(5) NOT NULL,
                "nationality" character varying(2),
                "country" character varying(2) NOT NULL DEFAULT 'CN',
                "province" character varying(64),
                "logo_url" character varying NOT NULL DEFAULT '',
                "jersey_color_primary" character varying NOT NULL DEFAULT '#FF0000',
                "jersey_color_secondary" character varying NOT NULL DEFAULT '#FFFFFF',
                "jersey_color_tertiary" character varying(7) NOT NULL DEFAULT '#000000',
                "founded_year" integer,
                "bio" text,
                "bench_config" jsonb,
                "is_bot" boolean NOT NULL DEFAULT true,
                "bot_level" integer NOT NULL DEFAULT '5',
                "stamina_training_intensity" double precision NOT NULL DEFAULT '0.1',
                "training_intensity_last_changed_at" TIMESTAMP WITH TIME ZONE,
                "elo_rating" integer NOT NULL DEFAULT '1500',
                "morale" double precision NOT NULL DEFAULT '5.5',
                "roster_power" double precision NOT NULL DEFAULT '400',
                "perf_delta" double precision NOT NULL DEFAULT '0',
                "locked_cash" integer NOT NULL DEFAULT '0',
                "financial_status" character varying(16) NOT NULL DEFAULT 'healthy',
                "floor_weeks" integer NOT NULL DEFAULT '0',
                "last_evaluated_season" integer,
                "last_evaluated_week" integer,
                "warning_sent_season" integer,
                "critical_sent_season" integer,
                "scout_draws_this_week" integer NOT NULL DEFAULT '0',
                "scout_week_index" integer,
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "UQ_aaa91f8517bc1f015f3a49b636f" UNIQUE ("short_code"),
                CONSTRAINT "PK_team_id" PRIMARY KEY ("id")
            );
            COMMENT ON COLUMN "team"."nationality" IS 'ISO 3166-1 alpha-2 country code (e.g., CN, US, GB, DE)';
            COMMENT ON COLUMN "team"."bench_config" IS 'Bench configuration for substitutions'
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_team_financial_status" ON "team" ("financial_status")
            WHERE "financial_status" <> 'healthy'
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_61d5f175df34e436f88cb7f285" ON "team" ("league_id")
        `);
        await queryRunner.query(`
            CREATE TABLE "weather" (
                "id" SERIAL NOT NULL,
                "date" date NOT NULL,
                "location_id" character varying(50) NOT NULL DEFAULT 'default',
                "actual_weather" character varying(20) NOT NULL,
                "forecasts" jsonb,
                "tomorrow_weather" character varying(20),
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "PK_weather_id" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE UNIQUE INDEX "IDX_3764707740ebf6544f39f00977" ON "weather" ("date", "location_id")
        `);
        await queryRunner.query(`
            CREATE TABLE "stadium" (
                "id" SERIAL NOT NULL,
                "team_id" integer NOT NULL,
                "capacity" integer NOT NULL DEFAULT '5000',
                "level" integer NOT NULL DEFAULT '1',
                "is_built" boolean NOT NULL DEFAULT true,
                "name" character varying(128) NOT NULL DEFAULT 'Home Stadium',
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "PK_stadium_id" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE TABLE "match" (
                "id" SERIAL NOT NULL,
                "league_id" integer,
                "season" integer NOT NULL,
                "week" integer NOT NULL,
                "round" integer,
                "home_team_id" integer NOT NULL,
                "away_team_id" integer NOT NULL,
                "scheduled_at" TIMESTAMP NOT NULL,
                "status" character varying(20) NOT NULL DEFAULT 'scheduled',
                "type" character varying(30) NOT NULL DEFAULT 'league',
                "is_youth" boolean NOT NULL DEFAULT false,
                "youth_kind" character varying(16),
                "home_score" integer,
                "away_score" integer,
                "simulation_completed_at" TIMESTAMP,
                "simulation_started_at" TIMESTAMP,
                "tactics_locked_at" TIMESTAMP,
                "actual_end_time" TIMESTAMP,
                "tactics_locked" boolean NOT NULL DEFAULT false,
                "home_forfeit" boolean NOT NULL DEFAULT false,
                "away_forfeit" boolean NOT NULL DEFAULT false,
                "started_at" TIMESTAMP,
                "completed_at" TIMESTAMP,
                "lineup_broadcast_at" TIMESTAMP WITH TIME ZONE,
                "match_end_broadcast_at" TIMESTAMP WITH TIME ZONE,
                "first_half_injury_time" integer,
                "second_half_injury_time" integer,
                "has_extra_time" boolean NOT NULL DEFAULT false,
                "requires_winner" boolean NOT NULL DEFAULT false,
                "extra_time_first_half_injury" integer,
                "extra_time_second_half_injury" integer,
                "has_penalty_shootout" boolean NOT NULL DEFAULT false,
                "lower_league_id" integer,
                "playoff_swapped_at" TIMESTAMP WITH TIME ZONE,
                "settled_at" TIMESTAMP WITH TIME ZONE,
                "weather" character varying(20),
                "attendance" integer,
                "ticket_revenue" integer,
                "home_power_snapshot" double precision,
                "away_power_snapshot" double precision,
                "youth_league_id" integer,
                "stadium_id" integer,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "PK_match_id" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_1f7c792df9daf90dd7f8e93dea" ON "match" ("is_youth", "season", "week")
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_0aadd299fcea6119b1165ab672" ON "match" ("season", "week", "type", "status")
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_9d1fda8f8ec05f668f9f8d768f" ON "match" ("league_id", "season", "status", "completed_at")
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_f6b92d7af929d55558a67fd7bc" ON "match" ("away_team_id")
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_0ff90eb8a8a558b9e7d26e5e8b" ON "match" ("home_team_id")
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_56c1948265cd25148fcf5d88d1" ON "match" ("league_id", "season", "week")
        `);
        await queryRunner.query(`
            CREATE TABLE "tactics_preset" (
                "id" SERIAL NOT NULL,
                "team_id" integer NOT NULL,
                "name" character varying(100) NOT NULL,
                "is_default" boolean NOT NULL DEFAULT false,
                "formation" character varying(10) NOT NULL,
                "lineup" jsonb NOT NULL,
                "lineup_v2" jsonb,
                "instructions" jsonb,
                "substitutions" jsonb,
                "substitutions_v2" jsonb,
                "pitchWidth" character varying(10) NOT NULL DEFAULT 'balanced',
                "defensiveLine" character varying(10) NOT NULL DEFAULT 'mid',
                "team_tactic" character varying(20),
                "free_kick_taker_id" integer,
                "penalty_taker_id" integer,
                "created_at" TIMESTAMP NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
                CONSTRAINT "PK_tactics_preset_id" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_4c3e8cb3e9049cc191f30bbf4a" ON "tactics_preset" ("team_id", "is_default")
        `);
        await queryRunner.query(`
            CREATE TABLE "match_tactics" (
                "id" BIGSERIAL NOT NULL,
                "match_id" integer NOT NULL,
                "team_id" integer NOT NULL,
                "preset_id" integer,
                "formation" character varying(10) NOT NULL,
                "lineup" jsonb NOT NULL,
                "lineup_v2" jsonb,
                "instructions" jsonb,
                "substitutions" jsonb,
                "substitutions_v2" jsonb,
                "pitchWidth" character varying(10) NOT NULL DEFAULT 'balanced',
                "defensiveLine" character varying(10) NOT NULL DEFAULT 'mid',
                "team_tactic" character varying(20),
                "match_attitude" character varying(16) NOT NULL DEFAULT 'normal',
                "free_kick_taker_id" integer,
                "penalty_taker_id" integer,
                "submitted_at" TIMESTAMP NOT NULL,
                "created_at" TIMESTAMP NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
                CONSTRAINT "PK_match_tactics_id" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE TABLE "player" (
                "id" SERIAL NOT NULL,
                "team_id" integer,
                "name" character varying NOT NULL,
                "latin_name" character varying(80),
                "nationality" character varying(2),
                "country" character varying(2) NOT NULL DEFAULT 'CN',
                "created_day" integer NOT NULL,
                "is_youth" boolean NOT NULL DEFAULT false,
                "reveal_level" integer NOT NULL DEFAULT '0',
                "revealed_skills" jsonb NOT NULL DEFAULT '[]'::jsonb,
                "potential_revealed" boolean NOT NULL DEFAULT true,
                "youth_fog" jsonb NOT NULL DEFAULT '{}'::jsonb,
                "academy_product" boolean NOT NULL DEFAULT false,
                "sell_on_team_id" integer,
                "sell_on_pct" smallint,
                "sell_on_expires_season" integer,
                "joined_team_day" integer,
                "mother_club_id" integer,
                "youth_league_id" integer,
                "is_goalkeeper" boolean NOT NULL DEFAULT false,
                "position" character varying(8),
                "shirt_number" smallint,
                "on_transfer" boolean NOT NULL DEFAULT false,
                "core_specialty" character varying(32),
                "core_specialty_tier" character varying(8) NOT NULL DEFAULT 'SILVER',
                "specialty" character varying(50),
                "current_skills" jsonb NOT NULL,
                "potential_skills" jsonb NOT NULL,
                "potential_ability" integer NOT NULL DEFAULT '50',
                "experience" double precision NOT NULL DEFAULT '0',
                "form" double precision NOT NULL DEFAULT '4.5',
                "match_minutes" integer NOT NULL DEFAULT '0',
                "recent_match_minutes" integer NOT NULL DEFAULT '0',
                "form_last_changed_season" integer NOT NULL DEFAULT '0',
                "form_last_changed_week" integer NOT NULL DEFAULT '0',
                "stamina" double precision NOT NULL DEFAULT '4.5',
                "current_wage" integer NOT NULL DEFAULT '2000',
                "career_stats" jsonb NOT NULL DEFAULT '{}',
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "current_injury_value" integer NOT NULL DEFAULT '0',
                "injury_type" character varying(20),
                "injury_state" character varying(10),
                "injured_at" TIMESTAMP WITH TIME ZONE,
                "active_yellow_cards" smallint NOT NULL DEFAULT '0',
                "suspended_matches" smallint NOT NULL DEFAULT '0',
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "PK_player_id" PRIMARY KEY ("id")
            );
            COMMENT ON COLUMN "player"."nationality" IS 'ISO 3166-1 alpha-2 country code (e.g., CN, US, GB, DE)'
        `);
        await queryRunner.query(`
            CREATE TABLE "match_event" (
                "id" BIGSERIAL NOT NULL,
                "match_id" integer NOT NULL,
                "minute" integer NOT NULL,
                "second" integer NOT NULL DEFAULT '0',
                "clock_seconds" integer,
                "type_name" character varying(64) NOT NULL,
                "team_id" integer,
                "player_id" integer,
                "related_player_id" integer,
                "phase" character varying(16) NOT NULL DEFAULT 'FIRST_HALF',
                "lane" character varying(8),
                "isHome" boolean,
                "data" jsonb,
                "specialty_contributions" jsonb,
                "primary_specialty_code" character varying(32) GENERATED ALWAYS AS ((specialty_contributions->0->>'specialtyCode')) STORED,
                "primary_specialty_tier" character varying(8) GENERATED ALWAYS AS ((specialty_contributions->0->>'tier')) STORED,
                "event_class_id" smallint NOT NULL,
                "outcome_id" smallint,
                "outcome_code" character varying(32),
                "shot_outcome" character varying(16) GENERATED ALWAYS AS (CASE WHEN "event_class_id" = 3 THEN "outcome_code" ELSE NULL END) STORED,
                "foul_outcome" character varying(16) GENERATED ALWAYS AS (CASE WHEN "event_class_id" = 4 THEN "outcome_code" ELSE NULL END) STORED,
                "corner_outcome" character varying(16) GENERATED ALWAYS AS (CASE WHEN "event_class_id" = 6 THEN "outcome_code" ELSE NULL END) STORED,
                "free_kick_outcome" character varying(16) GENERATED ALWAYS AS (CASE WHEN "event_class_id" = 5 THEN "outcome_code" ELSE NULL END) STORED,
                "shotType" character varying(32),
                "bodyPart" character varying(16),
                "cardType" character varying(16),
                "injurySeverity" character varying(16),
                "subPosition" character varying(16),
                "penaltyOutcome" character varying(16),
                "event_scheduled_time" TIMESTAMP,
                "is_revealed" boolean NOT NULL DEFAULT false,
                "created_at" TIMESTAMP NOT NULL DEFAULT now(),
                CONSTRAINT "PK_match_event_id" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_07974a36c36e4415b764e95b97" ON "match_event" ("player_id", "event_class_id")
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_c47a98eeac3a22c7b301938e44" ON "match_event" ("match_id", "event_scheduled_time")
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_fd5c4b0a7322bc10169808d9b0" ON "match_event" ("match_id", "phase", "minute")
        `);
        await queryRunner.query(`
            CREATE TABLE "match_team_stats" (
                "id" BIGSERIAL NOT NULL,
                "match_id" integer NOT NULL,
                "team_id" integer NOT NULL,
                "possession_percentage" numeric(5, 2),
                "shots" integer NOT NULL DEFAULT '0',
                "shots_on_target" integer NOT NULL DEFAULT '0',
                "corners" integer NOT NULL DEFAULT '0',
                "free_kicks" integer NOT NULL DEFAULT '0',
                "free_kick_goals" integer NOT NULL DEFAULT '0',
                "indirect_free_kicks" integer NOT NULL DEFAULT '0',
                "indirect_free_kick_goals" integer NOT NULL DEFAULT '0',
                "penalties" integer NOT NULL DEFAULT '0',
                "penalty_goals" integer NOT NULL DEFAULT '0',
                "fouls" integer NOT NULL DEFAULT '0',
                "tackles" integer NOT NULL DEFAULT '0',
                "interceptions" integer NOT NULL DEFAULT '0',
                "yellow_cards" integer NOT NULL DEFAULT '0',
                "red_cards" integer NOT NULL DEFAULT '0',
                "lane_strength_averages" jsonb,
                "created_at" TIMESTAMP NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
                CONSTRAINT "PK_match_team_stats_id" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE TABLE "event_class_def" (
                "id" smallint NOT NULL,
                "code" character varying(32) NOT NULL,
                "family" character varying(16) NOT NULL,
                "outcomes" smallint array NOT NULL DEFAULT '{}',
                "is_visible" boolean NOT NULL DEFAULT true,
                "sort_order" smallint NOT NULL,
                "description" jsonb NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "UQ_fa4a37bc48030e7b1b616bb2373" UNIQUE ("code"),
                CONSTRAINT "PK_d51992b6bfd4adeb558aab4c19c" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE TABLE "event_outcome_def" (
                "id" smallint NOT NULL,
                "code" character varying(32) NOT NULL,
                "is_positive" boolean NOT NULL,
                "is_countable" boolean NOT NULL,
                "sort_order" smallint NOT NULL,
                "description" jsonb NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "UQ_c5cb806ef65019a5c9c2a4a6f50" UNIQUE ("code"),
                CONSTRAINT "PK_db84184be7b669bccb6a6a5b35d" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE TABLE "season_result" (
                "id" SERIAL NOT NULL,
                "team_id" integer NOT NULL,
                "league_id" integer NOT NULL,
                "season" integer NOT NULL,
                "final_position" integer NOT NULL,
                "points" integer NOT NULL DEFAULT '0',
                "wins" integer NOT NULL DEFAULT '0',
                "draws" integer NOT NULL DEFAULT '0',
                "losses" integer NOT NULL DEFAULT '0',
                "goals_for" integer NOT NULL DEFAULT '0',
                "goals_against" integer NOT NULL DEFAULT '0',
                "promoted" boolean NOT NULL DEFAULT false,
                "relegated" boolean NOT NULL DEFAULT false,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "UQ_b9550bda80c368a5fe0a345a855" UNIQUE ("team_id", "season"),
                CONSTRAINT "PK_season_result_id" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE TABLE "archived_season_result" (
                "id" BIGSERIAL NOT NULL,
                "team_id" integer NOT NULL,
                "league_id" integer NOT NULL,
                "season" integer NOT NULL,
                "final_position" integer NOT NULL,
                "points" integer NOT NULL DEFAULT '0',
                "wins" integer NOT NULL DEFAULT '0',
                "draws" integer NOT NULL DEFAULT '0',
                "losses" integer NOT NULL DEFAULT '0',
                "goals_for" integer NOT NULL DEFAULT '0',
                "goals_against" integer NOT NULL DEFAULT '0',
                "goal_difference" integer NOT NULL DEFAULT '0',
                "promoted" boolean NOT NULL DEFAULT false,
                "relegated" boolean NOT NULL DEFAULT false,
                "archived_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "PK_archived_season_result_id" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_e8098b474fe8a62454ac7f9230" ON "archived_season_result" ("team_id", "season")
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_455dc2714d39239ad78991aa75" ON "archived_season_result" ("season", "league_id", "final_position")
        `);
        await queryRunner.query(`
            CREATE TABLE "archived_player_competition_stats" (
                "id" BIGSERIAL NOT NULL,
                "player_id" integer NOT NULL,
                "league_id" integer,
                "season" integer NOT NULL,
                "competition_type" character varying(20) NOT NULL DEFAULT 'LEAGUE',
                "goals" integer NOT NULL DEFAULT '0',
                "assists" integer NOT NULL DEFAULT '0',
                "tackles" integer NOT NULL DEFAULT '0',
                "shots" integer NOT NULL DEFAULT '0',
                "saves" integer NOT NULL DEFAULT '0',
                "yellow_cards" integer NOT NULL DEFAULT '0',
                "red_cards" integer NOT NULL DEFAULT '0',
                "starts" integer NOT NULL DEFAULT '0',
                "substitute_appearances" integer NOT NULL DEFAULT '0',
                "appearances" integer NOT NULL DEFAULT '0',
                "minutes" integer NOT NULL DEFAULT '0',
                "archived_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "PK_archived_player_competition_stats_id" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_06b5a349543a943cc9230296cb" ON "archived_player_competition_stats" ("league_id", "season", "assists")
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_8d427b0ce934594bc33b1c978c" ON "archived_player_competition_stats" ("league_id", "season", "goals")
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_5ba01b3e0460cb815bf4c4b4f2" ON "archived_player_competition_stats" ("player_id", "season")
        `);
        await queryRunner.query(`
            CREATE TYPE "public"."archived_transaction_type_enum" AS ENUM(
                'TICKET_INCOME',
                'SPONSORSHIP',
                'TRANSFER_IN',
                'PRIZE_MONEY',
                'OTHER_INCOME',
                'WAGES',
                'STAFF_EXPENSES',
                'TRANSFER_OUT',
                'OTHER_EXPENSE',
                'YOUTH_TEAM'
            )
        `);
        await queryRunner.query(`
            CREATE TABLE "archived_transaction" (
                "id" BIGSERIAL NOT NULL,
                "team_id" integer NOT NULL,
                "season" integer NOT NULL,
                "amount" integer NOT NULL,
                "type" "public"."archived_transaction_type_enum" NOT NULL,
                "description" character varying,
                "related_id" character varying(64),
                "archived_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "PK_archived_transaction_id" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_034b9ae81875aff1e8a18eb261" ON "archived_transaction" ("season", "type")
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_a4c9155372ba2c981dd803cb8d" ON "archived_transaction" ("team_id", "season")
        `);
        await queryRunner.query(`
            CREATE TABLE "player_event" (
                "id" BIGSERIAL NOT NULL,
                "player_id" integer NOT NULL,
                "season" integer NOT NULL,
                "date" TIMESTAMP WITH TIME ZONE NOT NULL,
                "event_type" character varying(50) NOT NULL,
                "icon" character varying(100),
                "title_key" character varying(255),
                "match_id" integer,
                "title_data" jsonb,
                "details" jsonb,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "PK_player_event_id" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_6ec9bff9b97adb25d7d0311635" ON "player_event" ("player_id", "event_type")
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_a8fb46ff844432508055652745" ON "player_event" ("player_id", "season")
        `);
        await queryRunner.query(`
            CREATE TABLE "archived_player_event" (
                "id" BIGSERIAL NOT NULL,
                "player_id" integer NOT NULL,
                "season" integer NOT NULL,
                "date" TIMESTAMP WITH TIME ZONE NOT NULL,
                "event_type" character varying(50) NOT NULL,
                "icon" character varying(100),
                "title_key" character varying(255),
                "match_id" integer,
                "title_data" jsonb,
                "details" jsonb,
                "archived_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "PK_archived_player_event_id" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_f16c9317ffd8846f9588fe857b" ON "archived_player_event" ("season", "event_type")
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_e29ba53053c72f2a3f43bf4f3e" ON "archived_player_event" ("player_id", "event_type")
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_9b85c78f75d3bd19f070de4c0c" ON "archived_player_event" ("player_id", "season")
        `);
        await queryRunner.query(`
            CREATE TABLE "league_standing" (
                "id" SERIAL NOT NULL,
                "league_id" integer NOT NULL,
                "team_id" integer NOT NULL,
                "season" integer NOT NULL DEFAULT '1',
                "position" integer NOT NULL DEFAULT '0',
                "played" integer NOT NULL DEFAULT '0',
                "points" integer NOT NULL DEFAULT '0',
                "wins" integer NOT NULL DEFAULT '0',
                "draws" integer NOT NULL DEFAULT '0',
                "losses" integer NOT NULL DEFAULT '0',
                "goals_for" integer NOT NULL DEFAULT '0',
                "goals_against" integer NOT NULL DEFAULT '0',
                "goal_difference" integer NOT NULL DEFAULT '0',
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "UQ_2437d82b91912d5f67006ed8c44" UNIQUE ("league_id", "team_id", "season"),
                CONSTRAINT "PK_league_standing_id" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_1b54e2eadd30429ea1a36f1403" ON "league_standing" ("league_id", "season", "position")
        `);
        await queryRunner.query(`
            CREATE TABLE "finance" (
                "id" SERIAL NOT NULL,
                "team_id" integer NOT NULL,
                "balance" integer NOT NULL DEFAULT '100000',
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "REL_76cf79cc11b1240125136c70c0" UNIQUE ("team_id"),
                CONSTRAINT "PK_finance_id" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE TABLE "finance_season_summary" (
                "id" BIGSERIAL NOT NULL,
                "team_id" integer NOT NULL,
                "season" integer NOT NULL,
                "total_income" integer NOT NULL DEFAULT '0',
                "total_expense" integer NOT NULL DEFAULT '0',
                "net" integer NOT NULL DEFAULT '0',
                "ticket_income" integer NOT NULL DEFAULT '0',
                "sponsorship" integer NOT NULL DEFAULT '0',
                "prize_money" integer NOT NULL DEFAULT '0',
                "transfer_in" integer NOT NULL DEFAULT '0',
                "other_income" integer NOT NULL DEFAULT '0',
                "wages" integer NOT NULL DEFAULT '0',
                "staff_expenses" integer NOT NULL DEFAULT '0',
                "youth_team" integer NOT NULL DEFAULT '0',
                "transfer_out" integer NOT NULL DEFAULT '0',
                "other_expense" integer NOT NULL DEFAULT '0',
                "generated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "PK_finance_season_summary_id" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_finance_season_summary_season" ON "finance_season_summary" ("season")
        `);
        await queryRunner.query(`
            CREATE UNIQUE INDEX "UQ_finance_season_summary_team_season" ON "finance_season_summary" ("team_id", "season")
        `);
        await queryRunner.query(`
            CREATE TYPE "public"."transaction_type_enum" AS ENUM(
                'TICKET_INCOME',
                'SPONSORSHIP',
                'TRANSFER_IN',
                'PRIZE_MONEY',
                'OTHER_INCOME',
                'WAGES',
                'STAFF_EXPENSES',
                'TRANSFER_OUT',
                'OTHER_EXPENSE',
                'YOUTH_TEAM'
            )
        `);
        await queryRunner.query(`
            CREATE TABLE "transaction" (
                "id" BIGSERIAL NOT NULL,
                "team_id" integer NOT NULL,
                "season" integer NOT NULL,
                "week" integer NOT NULL,
                "amount" integer NOT NULL,
                "type" "public"."transaction_type_enum" NOT NULL,
                "description" character varying,
                "related_id" character varying(64),
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "PK_transaction_id" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_12db266700b04da93a4e6518c3" ON "transaction" ("season", "team_id")
        `);
        await queryRunner.query(`
            CREATE TYPE "public"."auction_status_enum" AS ENUM(
                'ACTIVE',
                'SETTLING',
                'SOLD',
                'EXPIRED',
                'CANCELLED'
            )
        `);
        await queryRunner.query(`
            CREATE TABLE "auction" (
                "id" SERIAL NOT NULL,
                "player_id" integer NOT NULL,
                "team_id" integer NOT NULL,
                "start_price" integer NOT NULL,
                "buyout_price" integer NOT NULL,
                "current_price" integer NOT NULL,
                "current_bidder_id" integer,
                "bid_lock_amount" integer NOT NULL DEFAULT '0',
                "started_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "ends_at" TIMESTAMP WITH TIME ZONE,
                "bid_history" jsonb NOT NULL DEFAULT '[]',
                "status" "public"."auction_status_enum" NOT NULL DEFAULT 'ACTIVE',
                "winner_id" integer,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "PK_auction_id" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE TYPE "public"."transfer_transaction_type_enum" AS ENUM('BUYOUT', 'AUCTION_COMPLETE')
        `);
        await queryRunner.query(`
            CREATE TYPE "public"."transfer_transaction_status_enum" AS ENUM('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED')
        `);
        await queryRunner.query(`
            CREATE TABLE "transfer_transaction" (
                "id" BIGSERIAL NOT NULL,
                "auction_id" integer NOT NULL,
                "player_id" integer NOT NULL,
                "from_team_id" integer NOT NULL,
                "to_team_id" integer NOT NULL,
                "amount" integer NOT NULL,
                "type" "public"."transfer_transaction_type_enum" NOT NULL,
                "status" "public"."transfer_transaction_status_enum" NOT NULL DEFAULT 'PENDING',
                "failure_reason" character varying,
                "settled_at" TIMESTAMP WITH TIME ZONE,
                "claimed_at" TIMESTAMP WITH TIME ZONE,
                "season" integer NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "PK_transfer_transaction_id" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE TABLE "transfer_market_sale" (
                "id" BIGSERIAL NOT NULL,
                "transfer_transaction_id" bigint NOT NULL,
                "auction_id" integer NOT NULL,
                "player_id" integer NOT NULL,
                "player_name" character varying NOT NULL,
                "seller_team_id" integer NOT NULL,
                "seller_team_name" character varying NOT NULL,
                "buyer_team_id" integer NOT NULL,
                "buyer_team_name" character varying NOT NULL,
                "price" integer NOT NULL,
                "start_price" integer NOT NULL,
                "bid_count" smallint NOT NULL,
                "distinct_bidders" smallint NOT NULL,
                "season" integer NOT NULL,
                "game_day" integer NOT NULL,
                "settled_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "age_days" integer NOT NULL,
                "is_goalkeeper" boolean NOT NULL,
                "position" character varying(8),
                "position_group" character varying(4) NOT NULL,
                "skills" jsonb NOT NULL,
                "top_skills" character varying array NOT NULL,
                "pace" numeric(4, 2),
                "strength" numeric(4, 2),
                "finishing" numeric(4, 2),
                "passing" numeric(4, 2),
                "dribbling" numeric(4, 2),
                "defending" numeric(4, 2),
                "positioning" numeric(4, 2),
                "composure" numeric(4, 2),
                "reflexes" numeric(4, 2),
                "handling" numeric(4, 2),
                "aerial" numeric(4, 2),
                "potential_ability" integer NOT NULL,
                "potential_level" smallint NOT NULL,
                "core_specialty" character varying(32),
                "core_specialty_tier" character varying(8),
                "specialty" character varying(50),
                "experience" real NOT NULL DEFAULT '0',
                "injured" boolean NOT NULL DEFAULT false,
                "flags" integer NOT NULL DEFAULT '0',
                "excluded" boolean NOT NULL DEFAULT false,
                "approximate" boolean NOT NULL DEFAULT false,
                "snapshot_version" smallint NOT NULL DEFAULT '1',
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "PK_transfer_market_sale_id" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE UNIQUE INDEX "ux_tms_tx" ON "transfer_market_sale" ("transfer_transaction_id")
        `);
        await queryRunner.query(`
            CREATE INDEX "ix_tms_pot" ON "transfer_market_sale" ("position_group", "potential_level")
        `);
        await queryRunner.query(`
            CREATE INDEX "ix_tms_age" ON "transfer_market_sale" ("position_group", "age_days")
        `);
        await queryRunner.query(`
            CREATE INDEX "ix_tms_lookup" ON "transfer_market_sale" ("position_group", "game_day")
        `);
        await queryRunner.query(`
            CREATE TABLE "transfer_watch" (
                "id" SERIAL NOT NULL,
                "team_id" integer NOT NULL,
                "auction_id" integer NOT NULL,
                "player_id" integer NOT NULL,
                "player_name" character varying NOT NULL,
                "age" smallint NOT NULL,
                "age_days" smallint,
                "position" character varying(8),
                "is_goalkeeper" boolean NOT NULL DEFAULT false,
                "seller_team_name" character varying,
                "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "PK_transfer_watch_id" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE INDEX "ix_transfer_watch_team" ON "transfer_watch" ("team_id")
        `);
        await queryRunner.query(`
            CREATE UNIQUE INDEX "ux_transfer_watch_team_auction" ON "transfer_watch" ("team_id", "auction_id")
        `);
        await queryRunner.query(`
            CREATE TABLE "player_competition_stats" (
                "id" BIGSERIAL NOT NULL,
                "player_id" integer NOT NULL,
                "league_id" integer,
                "season" integer NOT NULL,
                "competition_type" character varying(20) NOT NULL DEFAULT 'LEAGUE',
                "goals" integer NOT NULL DEFAULT '0',
                "assists" integer NOT NULL DEFAULT '0',
                "tackles" integer NOT NULL DEFAULT '0',
                "shots" integer NOT NULL DEFAULT '0',
                "saves" integer NOT NULL DEFAULT '0',
                "yellow_cards" integer NOT NULL DEFAULT '0',
                "red_cards" integer NOT NULL DEFAULT '0',
                "starts" integer NOT NULL DEFAULT '0',
                "substitute_appearances" integer NOT NULL DEFAULT '0',
                "appearances" integer NOT NULL DEFAULT '0',
                "minutes" integer NOT NULL DEFAULT '0',
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "PK_player_competition_stats_id" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_5793fa95902f1f45968808bfec" ON "player_competition_stats" ("league_id", "season", "tackles")
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_1ee28f6a2af1006543dfc4eeb6" ON "player_competition_stats" ("league_id", "season", "assists")
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_d348cf21d1d81c847330e2bb2b" ON "player_competition_stats" ("league_id", "season", "goals")
        `);
        await queryRunner.query(`
            CREATE TABLE "player_transaction" (
                "id" BIGSERIAL NOT NULL,
                "player_id" integer NOT NULL,
                "from_team_id" integer NOT NULL,
                "to_team_id" integer NOT NULL,
                "price" integer NOT NULL,
                "pwi" integer,
                "age_days" integer,
                "season" integer NOT NULL,
                "transaction_date" TIMESTAMP WITH TIME ZONE NOT NULL,
                "auction_id" integer,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "PK_player_transaction_id" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE TABLE "injury" (
                "id" SERIAL NOT NULL,
                "player_id" integer NOT NULL,
                "match_id" integer,
                "injury_type" character varying(20) NOT NULL,
                "severity" integer NOT NULL,
                "injury_value" integer NOT NULL,
                "estimated_max_days" integer NOT NULL,
                "occurred_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "recovered_at" TIMESTAMP WITH TIME ZONE,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "PK_injury_id" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE TABLE "youth_league" (
                "id" SERIAL NOT NULL,
                "name" character varying NOT NULL,
                "parentTier" integer NOT NULL,
                "maxTeams" integer NOT NULL DEFAULT '16',
                "status" character varying NOT NULL DEFAULT 'active',
                "senior_league_id" integer,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "PK_youth_league_id" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE TABLE "youth_team" (
                "id" SERIAL NOT NULL,
                "team_id" integer NOT NULL,
                "youth_league_id" integer NOT NULL,
                "name" character varying NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "PK_youth_team_id" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE TYPE "public"."staff_role_enum" AS ENUM(
                'fitness_coach',
                'strength_coach',
                'psychology_coach',
                'technical_coach',
                'set_piece_coach',
                'goalkeeper_coach',
                'tactical_assistant',
                'finance_director',
                'psychology_expert',
                'team_doctor',
                'youth_coach',
                'youth_scout',
                'youth_analyst'
            )
        `);
        await queryRunner.query(`
            CREATE TYPE "public"."staff_level_enum" AS ENUM('1', '2', '3', '4', '5')
        `);
        await queryRunner.query(`
            CREATE TABLE "staff" (
                "id" SERIAL NOT NULL,
                "team_id" integer NOT NULL,
                "name" character varying NOT NULL,
                "role" "public"."staff_role_enum" NOT NULL,
                "level" "public"."staff_level_enum" NOT NULL,
                "salary" integer NOT NULL,
                "contract_expiry" TIMESTAMP NOT NULL,
                "auto_renew" boolean NOT NULL DEFAULT true,
                "is_active" boolean NOT NULL DEFAULT true,
                "nationality" character varying,
                "appearance" jsonb,
                "youth_report" text,
                "trained_skill" character varying(50),
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "PK_staff_id" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE TABLE "team_academy" (
                "id" SERIAL NOT NULL,
                "team_id" integer NOT NULL,
                "name" character varying(80),
                "rating" integer NOT NULL DEFAULT '1',
                "capacity" integer NOT NULL DEFAULT '16',
                "coach_staff_id" integer,
                "founded_week" integer NOT NULL,
                "season_intake_bonus" integer NOT NULL DEFAULT '0',
                "slot_player_ids" jsonb NOT NULL DEFAULT '[]'::jsonb,
                "training_focus" character varying(20) NOT NULL DEFAULT 'physical',
                "scout_staff_id" integer,
                "analyst_staff_id" integer,
                "scout_call_week" integer NOT NULL DEFAULT '0',
                "scout_calls_used" integer NOT NULL DEFAULT '0',
                "recruit_week" integer NOT NULL DEFAULT '0',
                "rating_points" integer NOT NULL DEFAULT '0',
                "week_senior_apps" integer NOT NULL DEFAULT '0',
                "season_promotions" integer NOT NULL DEFAULT '0',
                "season_starter_apps" integer NOT NULL DEFAULT '0',
                "season_youth_wins" integer NOT NULL DEFAULT '0',
                "last_rolled_season" integer NOT NULL DEFAULT '0',
                "obs_week" integer NOT NULL DEFAULT '0',
                "obs_points" integer NOT NULL DEFAULT '3',
                "obs_max" integer NOT NULL DEFAULT '1',
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "PK_team_academy_id" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE UNIQUE INDEX "IDX_b1d30a031cfa93b6ae70e704d4" ON "team_academy" ("team_id")
        `);
        await queryRunner.query(`
            CREATE TABLE "youth_player" (
                "id" SERIAL NOT NULL,
                "academy_id" integer,
                "name" character varying(80) NOT NULL,
                "latin_name" character varying(80),
                "nationality" character varying(2),
                "country" character varying(2) NOT NULL DEFAULT 'CN',
                "position" character varying(8),
                "is_goalkeeper" boolean NOT NULL DEFAULT false,
                "current_skills" jsonb NOT NULL,
                "potential_skills" jsonb NOT NULL,
                "potential_ability" integer NOT NULL DEFAULT '50',
                "core_specialty" character varying(32),
                "core_specialty_tier" character varying(8),
                "youth_fog" jsonb NOT NULL DEFAULT '{}'::jsonb,
                "potential_revealed" boolean NOT NULL DEFAULT false,
                "specialty_revealed" boolean NOT NULL DEFAULT false,
                "injury_weeks" integer NOT NULL DEFAULT '0',
                "injury_state" character varying(16),
                "injury_type" character varying(16),
                "created_day" integer NOT NULL DEFAULT '0',
                "experience" double precision NOT NULL DEFAULT '0',
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "PK_youth_player_id" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_1c9112faebeb8f5b06cd756ddb" ON "youth_player" ("academy_id")
        `);
        await queryRunner.query(`
            CREATE TABLE "youth_training_log" (
                "id" BIGSERIAL NOT NULL,
                "player_id" integer NOT NULL,
                "team_id" integer NOT NULL,
                "season" integer NOT NULL,
                "week" integer NOT NULL,
                "slot_index" integer,
                "skill_key" character varying(32),
                "exposure_minutes" integer NOT NULL DEFAULT '0',
                "tp_granted" double precision NOT NULL DEFAULT '0',
                "breakdown" jsonb,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "PK_youth_training_log_id" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_cb065c0b54f6d3cc4a768b78a4" ON "youth_training_log" ("player_id", "season", "week")
        `);
        await queryRunner.query(`
            CREATE TABLE "youth_offer" (
                "id" SERIAL NOT NULL,
                "team_id" integer NOT NULL,
                "player_id" integer NOT NULL,
                "age_weeks" integer NOT NULL,
                "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "status" character varying(16) NOT NULL DEFAULT 'open',
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "PK_youth_offer_id" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE UNIQUE INDEX "IDX_714600079e0173192af81a6daa" ON "youth_offer" ("player_id")
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_2c473bdeaef6c2fecd7d78e87c" ON "youth_offer" ("team_id", "status")
        `);
        await queryRunner.query(`
            CREATE TABLE "youth_fixture_request" (
                "id" SERIAL NOT NULL,
                "season" integer NOT NULL,
                "week" integer NOT NULL,
                "from_team_id" integer NOT NULL,
                "to_team_id" integer,
                "kind" character varying(16) NOT NULL DEFAULT 'pool',
                "status" character varying(16) NOT NULL DEFAULT 'open',
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "PK_youth_fixture_request_id" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE UNIQUE INDEX "IDX_f48ce9f87eef43a377406c7b7e" ON "youth_fixture_request" ("season", "week", "from_team_id")
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_440a25898a4717a1f58636a287" ON "youth_fixture_request" ("season", "week", "status")
        `);
        await queryRunner.query(`
            CREATE TABLE "scout_candidate" (
                "id" SERIAL NOT NULL,
                "team_id" integer NOT NULL,
                "player_data" jsonb NOT NULL,
                "expires_at" TIMESTAMP NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "PK_scout_candidate_id" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE TABLE "coach_player_assignment" (
                "id" SERIAL NOT NULL,
                "coach_id" integer NOT NULL,
                "player_id" integer NOT NULL,
                "training_category" character varying(50) NOT NULL,
                "assigned_at" TIMESTAMP NOT NULL DEFAULT now(),
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "UQ_coach_player_assignment_player" UNIQUE ("player_id"),
                CONSTRAINT "UQ_2ccbd8ff7d017b6b6ace9d257ae" UNIQUE ("coach_id", "player_id"),
                CONSTRAINT "PK_coach_player_assignment_id" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE TABLE "training_update" (
                "id" BIGSERIAL NOT NULL,
                "team_id" integer NOT NULL,
                "season" integer NOT NULL,
                "week" integer NOT NULL,
                "player_updates" jsonb NOT NULL DEFAULT '[]',
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "UQ_training_update_team_season_week" UNIQUE ("team_id", "season", "week"),
                CONSTRAINT "PK_training_update_id" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_training_update_team_id" ON "training_update" ("team_id")
        `);
        await queryRunner.query(`
            CREATE TABLE "training_roster_lock" (
                "id" SERIAL NOT NULL,
                "team_id" integer NOT NULL,
                "season" integer NOT NULL,
                "week" integer NOT NULL,
                "locked_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "stamina_intensity" double precision NOT NULL,
                "fitness_coach_bonus" double precision NOT NULL,
                "entries" jsonb NOT NULL DEFAULT '[]',
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "UQ_training_roster_lock_team_season_week" UNIQUE ("team_id", "season", "week"),
                CONSTRAINT "PK_training_roster_lock_id" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_training_roster_lock_team_id" ON "training_roster_lock" ("team_id")
        `);
        await queryRunner.query(`
            CREATE TYPE "public"."stadium_construction_kind_enum" AS ENUM('EXPAND', 'DEMOLISH', 'UPGRADE')
        `);
        await queryRunner.query(`
            CREATE TYPE "public"."stadium_construction_status_enum" AS ENUM('IN_PROGRESS', 'COMPLETED', 'CANCELLED')
        `);
        await queryRunner.query(`
            CREATE TABLE "stadium_construction" (
                "id" SERIAL NOT NULL,
                "team_id" integer NOT NULL,
                "kind" "public"."stadium_construction_kind_enum" NOT NULL,
                "delta_seats" integer NOT NULL,
                "starting_capacity" integer NOT NULL,
                "target_level" integer,
                "ending_capacity" integer NOT NULL,
                "total_weeks" integer NOT NULL,
                "remaining_weeks" integer NOT NULL,
                "cost" integer NOT NULL,
                "refund" integer NOT NULL DEFAULT '0',
                "status" "public"."stadium_construction_status_enum" NOT NULL DEFAULT 'IN_PROGRESS',
                "season_started" integer NOT NULL,
                "week_started" integer NOT NULL,
                "season_completed" integer,
                "week_completed" integer,
                "completed_at" TIMESTAMP WITH TIME ZONE,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "PK_stadium_construction_id" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_stadium_construction_status_remaining" ON "stadium_construction" ("status", "remaining_weeks")
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_stadium_construction_team_status" ON "stadium_construction" ("team_id", "status")
        `);
        await queryRunner.query(`
            CREATE TABLE "fan" (
                "id" SERIAL NOT NULL,
                "team_id" integer NOT NULL,
                "total_fans" integer NOT NULL DEFAULT '10000',
                "last_weekly_change" integer NOT NULL DEFAULT '0',
                "fan_emotion" integer NOT NULL DEFAULT '50',
                "recent_form" character varying(10) NOT NULL DEFAULT '',
                "season_expectation" integer NOT NULL DEFAULT '1',
                "seasons_in_tier" integer NOT NULL DEFAULT '1',
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "PK_fan_id" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE TYPE "public"."announcement_type_enum" AS ENUM('GENERAL', 'FEATURE', 'EVENT', 'MAINTENANCE')
        `);
        await queryRunner.query(`
            CREATE TABLE "announcement" (
                "id" SERIAL NOT NULL,
                "slug" character varying(120),
                "title" character varying(255) NOT NULL,
                "summary" character varying(500),
                "content" text NOT NULL,
                "title_en" character varying(255),
                "summary_en" character varying(500),
                "content_en" text,
                "type" "public"."announcement_type_enum" NOT NULL DEFAULT 'GENERAL',
                "tone" character varying(16) NOT NULL DEFAULT 'primary',
                "is_active" boolean NOT NULL DEFAULT true,
                "is_pinned" boolean NOT NULL DEFAULT false,
                "priority" integer NOT NULL DEFAULT '0',
                "published_at" TIMESTAMP WITH TIME ZONE,
                "expires_at" TIMESTAMP WITH TIME ZONE,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "PK_announcement_id" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE UNIQUE INDEX "UQ_announcement_slug" ON "announcement" ("slug")
        `);
        await queryRunner.query(`
            CREATE TABLE "announcement_read" (
                "id" BIGSERIAL NOT NULL,
                "user_id" uuid NOT NULL,
                "announcement_id" integer NOT NULL,
                "read_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "UQ_announcement_read_user_announcement" UNIQUE ("user_id", "announcement_id"),
                CONSTRAINT "PK_announcement_read_id" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_announcement_read_user" ON "announcement_read" ("user_id")
        `);
        await queryRunner.query(`
            CREATE TABLE "cup" (
                "id" SERIAL NOT NULL,
                "season" integer NOT NULL,
                "type" character varying(32) NOT NULL,
                "name" character varying(128) NOT NULL,
                "status" character varying(16) NOT NULL DEFAULT 'pending',
                "prize_currency" character varying(8) NOT NULL DEFAULT 'CNY',
                "prize_pool" bigint NOT NULL DEFAULT '0',
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "PK_cup_id" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE UNIQUE INDEX "IDX_d3b2a305e1469042259f400960" ON "cup" ("season", "type")
        `);
        await queryRunner.query(`
            CREATE TABLE "cup_round" (
                "id" SERIAL NOT NULL,
                "cup_id" integer NOT NULL,
                "round_number" integer NOT NULL,
                "round_name" character varying(64) NOT NULL,
                "kind" character varying(16) NOT NULL DEFAULT 'qualifying',
                "status" character varying(16) NOT NULL DEFAULT 'pending',
                "slot_count" integer NOT NULL DEFAULT '0',
                "tactics_deadline" TIMESTAMP WITH TIME ZONE,
                "scheduled_at" TIMESTAMP WITH TIME ZONE,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "PK_cup_round_id" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE UNIQUE INDEX "IDX_1819eb62e4c3efe4d6cbaa7b00" ON "cup_round" ("cup_id", "round_number")
        `);
        await queryRunner.query(`
            CREATE TABLE "cup_bracket_slot" (
                "id" SERIAL NOT NULL,
                "cup_id" integer NOT NULL,
                "round_id" integer NOT NULL,
                "round_number" integer NOT NULL,
                "slot_index" integer NOT NULL,
                "home_team_id" integer,
                "away_team_id" integer,
                "match_id" integer,
                "winner_team_id" integer,
                "source_slot_id" integer,
                "is_bye" boolean NOT NULL DEFAULT false,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "PK_cup_bracket_slot_id" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_70861a9c0872b913b5fcd5446b" ON "cup_bracket_slot" ("cup_id", "round_id", "away_team_id")
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_f1166301d19f34174cb292a9a9" ON "cup_bracket_slot" ("cup_id", "round_id", "home_team_id")
        `);
        await queryRunner.query(`
            CREATE UNIQUE INDEX "IDX_0e235696d6a13f03d708d7151c" ON "cup_bracket_slot" ("cup_id", "round_id", "slot_index")
        `);
        await queryRunner.query(`
            CREATE TABLE "cup_entry" (
                "id" SERIAL NOT NULL,
                "cup_id" integer NOT NULL,
                "team_id" integer NOT NULL,
                "entry_round" integer NOT NULL,
                "source_league_id" integer,
                "tier" integer NOT NULL,
                "seed_rank" integer NOT NULL DEFAULT '0',
                "elo_snapshot" integer NOT NULL DEFAULT '1500',
                "eliminated_in_round" integer,
                "final_position" integer,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "PK_cup_entry_id" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_0466db7a80019cc07b6b73df36" ON "cup_entry" ("cup_id", "entry_round")
        `);
        await queryRunner.query(`
            CREATE UNIQUE INDEX "IDX_02d8116e57987ad089efbdd48a" ON "cup_entry" ("cup_id", "team_id")
        `);
        await queryRunner.query(`
            CREATE TABLE "system_config" (
                "key" character varying(64) NOT NULL,
                "value" character varying(256) NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "PK_eedd3cd0f227c7fb5eff2204e93" PRIMARY KEY ("key")
            )
        `);
        await queryRunner.query(`
            CREATE TABLE "forum_category" (
                "id" SERIAL NOT NULL,
                "slug" character varying(80) NOT NULL,
                "name" character varying(120) NOT NULL,
                "description" text,
                "scope_type" character varying(20) NOT NULL DEFAULT 'public',
                "thread_count" integer NOT NULL DEFAULT '0',
                "post_count" integer NOT NULL DEFAULT '0',
                "is_active" boolean NOT NULL DEFAULT true,
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "PK_forum_category_id" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE UNIQUE INDEX "UQ_forum_category_slug" ON "forum_category" ("slug")
            WHERE "deleted_at" IS NULL
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_forum_category_scope" ON "forum_category" ("scope_type")
        `);
        await queryRunner.query(`
            CREATE TABLE "forum_thread" (
                "id" SERIAL NOT NULL,
                "category_id" integer NOT NULL,
                "author_id" uuid NOT NULL,
                "title" character varying(200) NOT NULL,
                "body" text NOT NULL,
                "is_pinned" boolean NOT NULL DEFAULT false,
                "reply_count" integer NOT NULL DEFAULT '0',
                "last_reply_at" TIMESTAMP WITH TIME ZONE,
                "last_reply_user_id" uuid,
                "hot_score" double precision NOT NULL DEFAULT '0',
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "PK_forum_thread_id" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_forum_thread_author" ON "forum_thread" ("author_id")
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_forum_thread_category_hot" ON "forum_thread" ("category_id", "hot_score")
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_forum_thread_category_pinned" ON "forum_thread" ("category_id", "is_pinned", "last_reply_at")
        `);
        await queryRunner.query(`
            CREATE TABLE "forum_post" (
                "id" SERIAL NOT NULL,
                "thread_id" integer NOT NULL,
                "author_id" uuid NOT NULL,
                "body" text NOT NULL,
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "PK_forum_post_id" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_forum_post_author" ON "forum_post" ("author_id")
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_forum_post_thread_created" ON "forum_post" ("thread_id", "created_at")
        `);
        await queryRunner.query(`
            CREATE TABLE "forum_reaction" (
                "id" BIGSERIAL NOT NULL,
                "post_id" integer NOT NULL,
                "user_id" uuid NOT NULL,
                "type" character varying(16) NOT NULL DEFAULT 'like',
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "UQ_forum_reaction_post_user_type" UNIQUE ("post_id", "user_id", "type"),
                CONSTRAINT "PK_forum_reaction_id" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_forum_reaction_user" ON "forum_reaction" ("user_id")
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_forum_reaction_post" ON "forum_reaction" ("post_id")
        `);
        await queryRunner.query(`
            CREATE TABLE "mail_thread" (
                "id" SERIAL NOT NULL,
                "kind" character varying(16) NOT NULL,
                "severity" character varying(16) NOT NULL DEFAULT 'info',
                "subject" character varying(120) NOT NULL,
                "direct_key" character varying(80),
                "created_by_user_id" uuid,
                "sent_by_user_id" uuid,
                "dedupe_key" character varying(200),
                "last_message_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "last_message_preview" character varying(200) NOT NULL DEFAULT '',
                "message_count" integer NOT NULL DEFAULT '0',
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "CHK_mail_thread_severity" CHECK ("severity" IN ('info', 'warning', 'critical')),
                CONSTRAINT "CHK_mail_thread_kind" CHECK ("kind" IN ('DIRECT', 'SYSTEM')),
                CONSTRAINT "PK_mail_thread_id" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE UNIQUE INDEX "UQ_mail_thread_dedupe_key" ON "mail_thread" ("dedupe_key")
            WHERE "dedupe_key" IS NOT NULL
        `);
        await queryRunner.query(`
            CREATE UNIQUE INDEX "UQ_mail_thread_direct_key" ON "mail_thread" ("direct_key")
            WHERE "direct_key" IS NOT NULL
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_mail_thread_last_message_at" ON "mail_thread" ("last_message_at")
        `);
        await queryRunner.query(`
            CREATE TABLE "mail_thread_participant" (
                "thread_id" integer NOT NULL,
                "user_id" uuid NOT NULL,
                "last_read_at" TIMESTAMP WITH TIME ZONE,
                "unread_count" integer NOT NULL DEFAULT '0',
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "CHK_mail_participant_unread_non_negative" CHECK ("unread_count" >= 0),
                CONSTRAINT "PK_257ca2d4c18a0bcb1ef82d55003" PRIMARY KEY ("thread_id", "user_id")
            )
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_mail_participant_user" ON "mail_thread_participant" ("user_id", "deleted_at")
        `);
        await queryRunner.query(`
            CREATE TABLE "mail_message" (
                "id" BIGSERIAL NOT NULL,
                "thread_id" integer NOT NULL,
                "sender_id" uuid,
                "sender_role" character varying(16) NOT NULL,
                "body" text NOT NULL,
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "CHK_mail_message_sender_role" CHECK ("sender_role" IN ('USER', 'SYSTEM')),
                CONSTRAINT "PK_mail_message_id" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_mail_message_sender" ON "mail_message" ("sender_id")
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_mail_message_thread_created" ON "mail_message" ("thread_id", "created_at")
        `);
        await queryRunner.query(`
            CREATE TABLE "mail_message_reference" (
                "id" BIGSERIAL NOT NULL,
                "message_id" bigint NOT NULL,
                "ref_type" character varying(16) NOT NULL,
                "ref_id" character varying(64) NOT NULL,
                "label" character varying(160) NOT NULL,
                "ordinal" integer NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "CHK_mail_ref_type" CHECK ("ref_type" IN ('PLAYER', 'MATCH')),
                CONSTRAINT "PK_mail_message_reference_id" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_mail_ref_type_id" ON "mail_message_reference" ("ref_type", "ref_id")
        `);
        await queryRunner.query(`
            CREATE UNIQUE INDEX "UQ_mail_ref_message_ordinal" ON "mail_message_reference" ("message_id", "ordinal")
        `);
        await queryRunner.query(`
            CREATE TABLE "mail_block" (
                "blocker_id" uuid NOT NULL,
                "blocked_id" uuid NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "CHK_mail_block_not_self" CHECK ("blocker_id" <> "blocked_id"),
                CONSTRAINT "PK_a5612aba4047ff96a07f6647c3d" PRIMARY KEY ("blocker_id", "blocked_id")
            )
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_mail_block_blocked" ON "mail_block" ("blocked_id")
        `);
        await queryRunner.query(`
            CREATE TABLE "friendship" (
                "id" SERIAL NOT NULL,
                "user_low_id" uuid NOT NULL,
                "user_high_id" uuid NOT NULL,
                "requester_id" uuid NOT NULL,
                "status" character varying(16) NOT NULL DEFAULT 'pending',
                "note" character varying(80),
                "responded_at" TIMESTAMP WITH TIME ZONE,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "CHK_friendship_ordered" CHECK ("user_low_id" < "user_high_id"),
                CONSTRAINT "PK_friendship_id" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_friendship_high_status" ON "friendship" ("user_high_id", "status")
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_friendship_low_status" ON "friendship" ("user_low_id", "status")
        `);
        await queryRunner.query(`
            CREATE UNIQUE INDEX "UQ_friendship_pair" ON "friendship" ("user_low_id", "user_high_id")
        `);
        await queryRunner.query(`
            CREATE TABLE "bankruptcy_event" (
                "id" BIGSERIAL NOT NULL,
                "team_id" integer NOT NULL,
                "user_id" uuid,
                "season" integer NOT NULL,
                "week" integer NOT NULL,
                "kind" character varying(16) NOT NULL,
                "balance" integer NOT NULL,
                "debt" integer NOT NULL DEFAULT '0',
                "expenses_due" integer NOT NULL DEFAULT '0',
                "expenses_paid" integer NOT NULL DEFAULT '0',
                "capped" boolean NOT NULL DEFAULT false,
                "mail_status" character varying(16) NOT NULL DEFAULT 'pending',
                "mail_thread_id" integer,
                "mail_error" text,
                "mail_attempts" integer NOT NULL DEFAULT '0',
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "UQ_bankruptcy_event_team_user_season_week_kind" UNIQUE ("team_id", "user_id", "season", "week", "kind"),
                CONSTRAINT "PK_bankruptcy_event_id" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_bankruptcy_event_mail_retry" ON "bankruptcy_event" ("mail_status", "created_at")
            WHERE "mail_status" IN ('pending', 'failed')
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_bankruptcy_event_user_created" ON "bankruptcy_event" ("user_id", "created_at")
        `);
        await queryRunner.query(`
            ALTER TABLE "session"
            ADD CONSTRAINT "FK_session_user" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "team"
            ADD CONSTRAINT "FK_add64c4bdc53d926d9c0992bccc" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "team"
            ADD CONSTRAINT "FK_61d5f175df34e436f88cb7f2859" FOREIGN KEY ("league_id") REFERENCES "league"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "match"
            ADD CONSTRAINT "FK_5243e7f168b381cf979cd039ec9" FOREIGN KEY ("league_id") REFERENCES "league"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "match"
            ADD CONSTRAINT "FK_0ff90eb8a8a558b9e7d26e5e8b5" FOREIGN KEY ("home_team_id") REFERENCES "team"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "match"
            ADD CONSTRAINT "FK_f6b92d7af929d55558a67fd7bcd" FOREIGN KEY ("away_team_id") REFERENCES "team"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "match"
            ADD CONSTRAINT "FK_9d4af35d30fd63dcc835c8eca6c" FOREIGN KEY ("youth_league_id") REFERENCES "youth_league"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "match"
            ADD CONSTRAINT "FK_0e3b895a9e2628a0b4a80d69685" FOREIGN KEY ("stadium_id") REFERENCES "stadium"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "tactics_preset"
            ADD CONSTRAINT "FK_0b9598b1b8d26dc1706b0a29a86" FOREIGN KEY ("team_id") REFERENCES "team"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "match_tactics"
            ADD CONSTRAINT "FK_79feeee44a5484c823eb6983758" FOREIGN KEY ("match_id") REFERENCES "match"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "match_tactics"
            ADD CONSTRAINT "FK_a4d9060b72a223641f2cc20a73a" FOREIGN KEY ("team_id") REFERENCES "team"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "match_tactics"
            ADD CONSTRAINT "FK_a3f54cbe60822be9cbd9d2f6fae" FOREIGN KEY ("preset_id") REFERENCES "tactics_preset"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "player"
            ADD CONSTRAINT "FK_9deb77a11ad43ce17975f13dc85" FOREIGN KEY ("team_id") REFERENCES "team"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "player"
            ADD CONSTRAINT "FK_e990397f69f2d7e8a2d318320a9" FOREIGN KEY ("youth_league_id") REFERENCES "youth_league"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "match_event"
            ADD CONSTRAINT "FK_9f789e95a157139a4e508a9f35d" FOREIGN KEY ("match_id") REFERENCES "match"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "match_event"
            ADD CONSTRAINT "FK_8a8f47c06aae3a29ace8f375dbc" FOREIGN KEY ("team_id") REFERENCES "team"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "match_event"
            ADD CONSTRAINT "FK_edba289307c9b420a525540d723" FOREIGN KEY ("player_id") REFERENCES "player"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "match_event"
            ADD CONSTRAINT "FK_4be4a6f512dbc9cf1968f9101a9" FOREIGN KEY ("related_player_id") REFERENCES "player"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "match_team_stats"
            ADD CONSTRAINT "FK_12b4fef7f3e5e1b3490524cc26c" FOREIGN KEY ("match_id") REFERENCES "match"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "match_team_stats"
            ADD CONSTRAINT "FK_980a78509a7d4ae5f695e729f9c" FOREIGN KEY ("team_id") REFERENCES "team"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "season_result"
            ADD CONSTRAINT "FK_90d629c1e4a4960584f6079a9c3" FOREIGN KEY ("team_id") REFERENCES "team"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "season_result"
            ADD CONSTRAINT "FK_12e4008b7733ffc8a7a298a0172" FOREIGN KEY ("league_id") REFERENCES "league"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "archived_season_result"
            ADD CONSTRAINT "FK_f0cf13ae0022fdc4d32f2c43bcb" FOREIGN KEY ("team_id") REFERENCES "team"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "archived_season_result"
            ADD CONSTRAINT "FK_9dbe4841cc18a4a332b6d16a32d" FOREIGN KEY ("league_id") REFERENCES "league"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "archived_transaction"
            ADD CONSTRAINT "FK_dd89bdd11fa338e3ea719711b49" FOREIGN KEY ("team_id") REFERENCES "team"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "player_event"
            ADD CONSTRAINT "FK_631574747c86dba378635256f11" FOREIGN KEY ("player_id") REFERENCES "player"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "player_event"
            ADD CONSTRAINT "FK_46576bf6c739e9a274e134cb767" FOREIGN KEY ("match_id") REFERENCES "match"("id") ON DELETE
            SET NULL ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "archived_player_event"
            ADD CONSTRAINT "FK_f482782bb0a5d7d78351c3bcbbb" FOREIGN KEY ("player_id") REFERENCES "player"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "archived_player_event"
            ADD CONSTRAINT "FK_b6e3ac959b57c7e6b1be1da1d26" FOREIGN KEY ("match_id") REFERENCES "match"("id") ON DELETE
            SET NULL ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "league_standing"
            ADD CONSTRAINT "FK_2e7dfaa760c36a7f4db7c02c74b" FOREIGN KEY ("league_id") REFERENCES "league"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "league_standing"
            ADD CONSTRAINT "FK_28724bfc80791038e4aec16f304" FOREIGN KEY ("team_id") REFERENCES "team"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "finance"
            ADD CONSTRAINT "FK_76cf79cc11b1240125136c70c0d" FOREIGN KEY ("team_id") REFERENCES "team"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "finance_season_summary"
            ADD CONSTRAINT "FK_30b87f5445ccceef14c09c866bf" FOREIGN KEY ("team_id") REFERENCES "team"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "transaction"
            ADD CONSTRAINT "FK_319e5ba7b0e0d669a6e3f993a81" FOREIGN KEY ("team_id") REFERENCES "team"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "auction"
            ADD CONSTRAINT "FK_c6f3246b7ac7bd4de47b610486b" FOREIGN KEY ("player_id") REFERENCES "player"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "auction"
            ADD CONSTRAINT "FK_89f4cb36e83689add5122994866" FOREIGN KEY ("team_id") REFERENCES "team"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "auction"
            ADD CONSTRAINT "FK_a6e710e1c634362697f45397cc4" FOREIGN KEY ("current_bidder_id") REFERENCES "team"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "auction"
            ADD CONSTRAINT "FK_7b44e48cf5002fffcf0f1b648d1" FOREIGN KEY ("winner_id") REFERENCES "team"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "transfer_transaction"
            ADD CONSTRAINT "FK_5aa98bd23185c92d984b58d51e1" FOREIGN KEY ("auction_id") REFERENCES "auction"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "transfer_transaction"
            ADD CONSTRAINT "FK_49a78f812a09d206271ad070ed7" FOREIGN KEY ("player_id") REFERENCES "player"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "transfer_transaction"
            ADD CONSTRAINT "FK_f17f96eb67c71dea57d7e9a2bdf" FOREIGN KEY ("from_team_id") REFERENCES "team"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "transfer_transaction"
            ADD CONSTRAINT "FK_e3271e5fd8853ee8d3d1fb3f4ef" FOREIGN KEY ("to_team_id") REFERENCES "team"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "player_transaction"
            ADD CONSTRAINT "FK_7aa09c3efe5271f9b5cbac88f42" FOREIGN KEY ("player_id") REFERENCES "player"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "player_transaction"
            ADD CONSTRAINT "FK_208904b782b1b7f91ab6b7b8e39" FOREIGN KEY ("from_team_id") REFERENCES "team"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "player_transaction"
            ADD CONSTRAINT "FK_e19ce30822541272c138a6d7456" FOREIGN KEY ("to_team_id") REFERENCES "team"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "player_transaction"
            ADD CONSTRAINT "FK_45e941155f5a8b50d464f448546" FOREIGN KEY ("auction_id") REFERENCES "auction"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "injury"
            ADD CONSTRAINT "FK_d4dcab03a8aa3a7a781a4009bc1" FOREIGN KEY ("player_id") REFERENCES "player"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "youth_league"
            ADD CONSTRAINT "FK_6b42927ceda911d3fa4e332e5ae" FOREIGN KEY ("senior_league_id") REFERENCES "league"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "youth_team"
            ADD CONSTRAINT "FK_e499901f5c5edb46e2cead2a129" FOREIGN KEY ("team_id") REFERENCES "team"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "youth_team"
            ADD CONSTRAINT "FK_c0699aa0c7090c9d98f0bb782a2" FOREIGN KEY ("youth_league_id") REFERENCES "youth_league"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "team_academy"
            ADD CONSTRAINT "FK_b1d30a031cfa93b6ae70e704d44" FOREIGN KEY ("team_id") REFERENCES "team"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "team_academy"
            ADD CONSTRAINT "FK_9094acde64643da0b7938580725" FOREIGN KEY ("coach_staff_id") REFERENCES "staff"("id") ON DELETE
            SET NULL ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "team_academy"
            ADD CONSTRAINT "FK_d96a5afd98faaa785576d43e920" FOREIGN KEY ("scout_staff_id") REFERENCES "staff"("id") ON DELETE
            SET NULL ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "team_academy"
            ADD CONSTRAINT "FK_7487e50f44c27152c47249e1cd4" FOREIGN KEY ("analyst_staff_id") REFERENCES "staff"("id") ON DELETE
            SET NULL ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "youth_player"
            ADD CONSTRAINT "FK_1c9112faebeb8f5b06cd756ddb0" FOREIGN KEY ("academy_id") REFERENCES "team_academy"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "youth_training_log"
            ADD CONSTRAINT "FK_d945cb8c45216811bfc408656a1" FOREIGN KEY ("player_id") REFERENCES "player"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "youth_training_log"
            ADD CONSTRAINT "FK_cd80347a994b5fbe9571d5b58ac" FOREIGN KEY ("team_id") REFERENCES "team"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "youth_offer"
            ADD CONSTRAINT "FK_fb720c33a1a858b11a754d495f3" FOREIGN KEY ("team_id") REFERENCES "team"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "youth_offer"
            ADD CONSTRAINT "FK_714600079e0173192af81a6daa8" FOREIGN KEY ("player_id") REFERENCES "player"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "youth_fixture_request"
            ADD CONSTRAINT "FK_0a8458e14d34fc887b54872528c" FOREIGN KEY ("from_team_id") REFERENCES "team"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "youth_fixture_request"
            ADD CONSTRAINT "FK_0df7e00fee6f0d6875401fdafb8" FOREIGN KEY ("to_team_id") REFERENCES "team"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "coach_player_assignment"
            ADD CONSTRAINT "FK_2d77ba8cff1513b999e81521a49" FOREIGN KEY ("coach_id") REFERENCES "staff"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "coach_player_assignment"
            ADD CONSTRAINT "FK_f274d17d72732cf80e8306b3a4b" FOREIGN KEY ("player_id") REFERENCES "player"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "training_update"
            ADD CONSTRAINT "FK_9db1ae7ac9ae1b1dfc879327f65" FOREIGN KEY ("team_id") REFERENCES "team"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "stadium_construction"
            ADD CONSTRAINT "FK_a11b7ebcecec706963ce1dea38a" FOREIGN KEY ("team_id") REFERENCES "team"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "announcement_read"
            ADD CONSTRAINT "FK_e1f713592723393bdd0abec20fb" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "announcement_read"
            ADD CONSTRAINT "FK_cf3946278b58639abffd1592be3" FOREIGN KEY ("announcement_id") REFERENCES "announcement"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "cup_round"
            ADD CONSTRAINT "FK_e9e0c796c1b42a757e9a9ef6d1b" FOREIGN KEY ("cup_id") REFERENCES "cup"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "cup_bracket_slot"
            ADD CONSTRAINT "FK_aaa174ddfc091e3ae44602bba7e" FOREIGN KEY ("cup_id") REFERENCES "cup"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "cup_bracket_slot"
            ADD CONSTRAINT "FK_080b207ceea9e9457122e7d4dab" FOREIGN KEY ("round_id") REFERENCES "cup_round"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "cup_bracket_slot"
            ADD CONSTRAINT "FK_1fccbd819fec639c62505db7093" FOREIGN KEY ("home_team_id") REFERENCES "team"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "cup_bracket_slot"
            ADD CONSTRAINT "FK_e16361ed66c25af2d2024765b0a" FOREIGN KEY ("away_team_id") REFERENCES "team"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "cup_bracket_slot"
            ADD CONSTRAINT "FK_383d8c3c6baab1a9d42df41f096" FOREIGN KEY ("match_id") REFERENCES "match"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "cup_bracket_slot"
            ADD CONSTRAINT "FK_eb91bddcc1d56b253581c1c2d88" FOREIGN KEY ("source_slot_id") REFERENCES "cup_bracket_slot"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "cup_entry"
            ADD CONSTRAINT "FK_63aaade397ad9aae330d6d7ef87" FOREIGN KEY ("cup_id") REFERENCES "cup"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "cup_entry"
            ADD CONSTRAINT "FK_22b90a2eb949682ebff67f78687" FOREIGN KEY ("team_id") REFERENCES "team"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "cup_entry"
            ADD CONSTRAINT "FK_6337caa8dbbf8855dd32ca31a60" FOREIGN KEY ("source_league_id") REFERENCES "league"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "forum_thread"
            ADD CONSTRAINT "FK_d8cc0d0d2ff9b33ece2432c0cac" FOREIGN KEY ("category_id") REFERENCES "forum_category"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "forum_thread"
            ADD CONSTRAINT "FK_4b3d76c123204253d899dc31bd6" FOREIGN KEY ("author_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "forum_thread"
            ADD CONSTRAINT "FK_a3fc21e40238b32cf3443ee4da3" FOREIGN KEY ("last_reply_user_id") REFERENCES "user"("id") ON DELETE
            SET NULL ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "forum_post"
            ADD CONSTRAINT "FK_bb34fcd1bfc72242f80448d79cd" FOREIGN KEY ("thread_id") REFERENCES "forum_thread"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "forum_post"
            ADD CONSTRAINT "FK_4d906b6a0b54dda8e300f6b18ab" FOREIGN KEY ("author_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "forum_reaction"
            ADD CONSTRAINT "FK_592f193d240e59c04b2572ddc8e" FOREIGN KEY ("post_id") REFERENCES "forum_post"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "forum_reaction"
            ADD CONSTRAINT "FK_7ecc35667f3a3e85be16a47dcfb" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "mail_thread"
            ADD CONSTRAINT "FK_ae4f52981812992b125a926e372" FOREIGN KEY ("created_by_user_id") REFERENCES "user"("id") ON DELETE
            SET NULL ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "mail_thread"
            ADD CONSTRAINT "FK_083c29dcf3b1c16ed5b9dd0a5ca" FOREIGN KEY ("sent_by_user_id") REFERENCES "user"("id") ON DELETE
            SET NULL ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "mail_thread_participant"
            ADD CONSTRAINT "FK_5735d830b1cf5c6d0af5c4c514b" FOREIGN KEY ("thread_id") REFERENCES "mail_thread"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "mail_thread_participant"
            ADD CONSTRAINT "FK_614d1511ea1dc5dce3470ba6d3f" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "mail_message"
            ADD CONSTRAINT "FK_3fd3e9b07b5575c8577ccad23af" FOREIGN KEY ("thread_id") REFERENCES "mail_thread"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "mail_message"
            ADD CONSTRAINT "FK_61962054ed5fd47c998bceb6258" FOREIGN KEY ("sender_id") REFERENCES "user"("id") ON DELETE
            SET NULL ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "mail_message_reference"
            ADD CONSTRAINT "FK_3958f7701db3d4186f4f76e7412" FOREIGN KEY ("message_id") REFERENCES "mail_message"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "mail_block"
            ADD CONSTRAINT "FK_e2df16cc5d670c3166e03f347e5" FOREIGN KEY ("blocker_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "mail_block"
            ADD CONSTRAINT "FK_dd3df8d0570490ac88dce467e90" FOREIGN KEY ("blocked_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "friendship"
            ADD CONSTRAINT "FK_33596a63be04314eeec6c65bbf6" FOREIGN KEY ("user_low_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "friendship"
            ADD CONSTRAINT "FK_0226286702fecca11e7f3aea758" FOREIGN KEY ("user_high_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "friendship"
            ADD CONSTRAINT "FK_dbc5539de9195a9bed909357ffb" FOREIGN KEY ("requester_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "bankruptcy_event"
            ADD CONSTRAINT "FK_2e1de6210d3191e479e3c7aab27" FOREIGN KEY ("team_id") REFERENCES "team"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "bankruptcy_event"
            ADD CONSTRAINT "FK_6f44f19ccd133ed93dfb96ca305" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE
            SET NULL ON UPDATE NO ACTION
        `);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
            ALTER TABLE "bankruptcy_event" DROP CONSTRAINT "FK_6f44f19ccd133ed93dfb96ca305"
        `);
        await queryRunner.query(`
            ALTER TABLE "bankruptcy_event" DROP CONSTRAINT "FK_2e1de6210d3191e479e3c7aab27"
        `);
        await queryRunner.query(`
            ALTER TABLE "friendship" DROP CONSTRAINT "FK_dbc5539de9195a9bed909357ffb"
        `);
        await queryRunner.query(`
            ALTER TABLE "friendship" DROP CONSTRAINT "FK_0226286702fecca11e7f3aea758"
        `);
        await queryRunner.query(`
            ALTER TABLE "friendship" DROP CONSTRAINT "FK_33596a63be04314eeec6c65bbf6"
        `);
        await queryRunner.query(`
            ALTER TABLE "mail_block" DROP CONSTRAINT "FK_dd3df8d0570490ac88dce467e90"
        `);
        await queryRunner.query(`
            ALTER TABLE "mail_block" DROP CONSTRAINT "FK_e2df16cc5d670c3166e03f347e5"
        `);
        await queryRunner.query(`
            ALTER TABLE "mail_message_reference" DROP CONSTRAINT "FK_3958f7701db3d4186f4f76e7412"
        `);
        await queryRunner.query(`
            ALTER TABLE "mail_message" DROP CONSTRAINT "FK_61962054ed5fd47c998bceb6258"
        `);
        await queryRunner.query(`
            ALTER TABLE "mail_message" DROP CONSTRAINT "FK_3fd3e9b07b5575c8577ccad23af"
        `);
        await queryRunner.query(`
            ALTER TABLE "mail_thread_participant" DROP CONSTRAINT "FK_614d1511ea1dc5dce3470ba6d3f"
        `);
        await queryRunner.query(`
            ALTER TABLE "mail_thread_participant" DROP CONSTRAINT "FK_5735d830b1cf5c6d0af5c4c514b"
        `);
        await queryRunner.query(`
            ALTER TABLE "mail_thread" DROP CONSTRAINT "FK_083c29dcf3b1c16ed5b9dd0a5ca"
        `);
        await queryRunner.query(`
            ALTER TABLE "mail_thread" DROP CONSTRAINT "FK_ae4f52981812992b125a926e372"
        `);
        await queryRunner.query(`
            ALTER TABLE "forum_reaction" DROP CONSTRAINT "FK_7ecc35667f3a3e85be16a47dcfb"
        `);
        await queryRunner.query(`
            ALTER TABLE "forum_reaction" DROP CONSTRAINT "FK_592f193d240e59c04b2572ddc8e"
        `);
        await queryRunner.query(`
            ALTER TABLE "forum_post" DROP CONSTRAINT "FK_4d906b6a0b54dda8e300f6b18ab"
        `);
        await queryRunner.query(`
            ALTER TABLE "forum_post" DROP CONSTRAINT "FK_bb34fcd1bfc72242f80448d79cd"
        `);
        await queryRunner.query(`
            ALTER TABLE "forum_thread" DROP CONSTRAINT "FK_a3fc21e40238b32cf3443ee4da3"
        `);
        await queryRunner.query(`
            ALTER TABLE "forum_thread" DROP CONSTRAINT "FK_4b3d76c123204253d899dc31bd6"
        `);
        await queryRunner.query(`
            ALTER TABLE "forum_thread" DROP CONSTRAINT "FK_d8cc0d0d2ff9b33ece2432c0cac"
        `);
        await queryRunner.query(`
            ALTER TABLE "cup_entry" DROP CONSTRAINT "FK_6337caa8dbbf8855dd32ca31a60"
        `);
        await queryRunner.query(`
            ALTER TABLE "cup_entry" DROP CONSTRAINT "FK_22b90a2eb949682ebff67f78687"
        `);
        await queryRunner.query(`
            ALTER TABLE "cup_entry" DROP CONSTRAINT "FK_63aaade397ad9aae330d6d7ef87"
        `);
        await queryRunner.query(`
            ALTER TABLE "cup_bracket_slot" DROP CONSTRAINT "FK_eb91bddcc1d56b253581c1c2d88"
        `);
        await queryRunner.query(`
            ALTER TABLE "cup_bracket_slot" DROP CONSTRAINT "FK_383d8c3c6baab1a9d42df41f096"
        `);
        await queryRunner.query(`
            ALTER TABLE "cup_bracket_slot" DROP CONSTRAINT "FK_e16361ed66c25af2d2024765b0a"
        `);
        await queryRunner.query(`
            ALTER TABLE "cup_bracket_slot" DROP CONSTRAINT "FK_1fccbd819fec639c62505db7093"
        `);
        await queryRunner.query(`
            ALTER TABLE "cup_bracket_slot" DROP CONSTRAINT "FK_080b207ceea9e9457122e7d4dab"
        `);
        await queryRunner.query(`
            ALTER TABLE "cup_bracket_slot" DROP CONSTRAINT "FK_aaa174ddfc091e3ae44602bba7e"
        `);
        await queryRunner.query(`
            ALTER TABLE "cup_round" DROP CONSTRAINT "FK_e9e0c796c1b42a757e9a9ef6d1b"
        `);
        await queryRunner.query(`
            ALTER TABLE "announcement_read" DROP CONSTRAINT "FK_cf3946278b58639abffd1592be3"
        `);
        await queryRunner.query(`
            ALTER TABLE "announcement_read" DROP CONSTRAINT "FK_e1f713592723393bdd0abec20fb"
        `);
        await queryRunner.query(`
            ALTER TABLE "stadium_construction" DROP CONSTRAINT "FK_a11b7ebcecec706963ce1dea38a"
        `);
        await queryRunner.query(`
            ALTER TABLE "training_update" DROP CONSTRAINT "FK_9db1ae7ac9ae1b1dfc879327f65"
        `);
        await queryRunner.query(`
            ALTER TABLE "coach_player_assignment" DROP CONSTRAINT "FK_f274d17d72732cf80e8306b3a4b"
        `);
        await queryRunner.query(`
            ALTER TABLE "coach_player_assignment" DROP CONSTRAINT "FK_2d77ba8cff1513b999e81521a49"
        `);
        await queryRunner.query(`
            ALTER TABLE "youth_fixture_request" DROP CONSTRAINT "FK_0df7e00fee6f0d6875401fdafb8"
        `);
        await queryRunner.query(`
            ALTER TABLE "youth_fixture_request" DROP CONSTRAINT "FK_0a8458e14d34fc887b54872528c"
        `);
        await queryRunner.query(`
            ALTER TABLE "youth_offer" DROP CONSTRAINT "FK_714600079e0173192af81a6daa8"
        `);
        await queryRunner.query(`
            ALTER TABLE "youth_offer" DROP CONSTRAINT "FK_fb720c33a1a858b11a754d495f3"
        `);
        await queryRunner.query(`
            ALTER TABLE "youth_training_log" DROP CONSTRAINT "FK_cd80347a994b5fbe9571d5b58ac"
        `);
        await queryRunner.query(`
            ALTER TABLE "youth_training_log" DROP CONSTRAINT "FK_d945cb8c45216811bfc408656a1"
        `);
        await queryRunner.query(`
            ALTER TABLE "youth_player" DROP CONSTRAINT "FK_1c9112faebeb8f5b06cd756ddb0"
        `);
        await queryRunner.query(`
            ALTER TABLE "team_academy" DROP CONSTRAINT "FK_7487e50f44c27152c47249e1cd4"
        `);
        await queryRunner.query(`
            ALTER TABLE "team_academy" DROP CONSTRAINT "FK_d96a5afd98faaa785576d43e920"
        `);
        await queryRunner.query(`
            ALTER TABLE "team_academy" DROP CONSTRAINT "FK_9094acde64643da0b7938580725"
        `);
        await queryRunner.query(`
            ALTER TABLE "team_academy" DROP CONSTRAINT "FK_b1d30a031cfa93b6ae70e704d44"
        `);
        await queryRunner.query(`
            ALTER TABLE "youth_team" DROP CONSTRAINT "FK_c0699aa0c7090c9d98f0bb782a2"
        `);
        await queryRunner.query(`
            ALTER TABLE "youth_team" DROP CONSTRAINT "FK_e499901f5c5edb46e2cead2a129"
        `);
        await queryRunner.query(`
            ALTER TABLE "youth_league" DROP CONSTRAINT "FK_6b42927ceda911d3fa4e332e5ae"
        `);
        await queryRunner.query(`
            ALTER TABLE "injury" DROP CONSTRAINT "FK_d4dcab03a8aa3a7a781a4009bc1"
        `);
        await queryRunner.query(`
            ALTER TABLE "player_transaction" DROP CONSTRAINT "FK_45e941155f5a8b50d464f448546"
        `);
        await queryRunner.query(`
            ALTER TABLE "player_transaction" DROP CONSTRAINT "FK_e19ce30822541272c138a6d7456"
        `);
        await queryRunner.query(`
            ALTER TABLE "player_transaction" DROP CONSTRAINT "FK_208904b782b1b7f91ab6b7b8e39"
        `);
        await queryRunner.query(`
            ALTER TABLE "player_transaction" DROP CONSTRAINT "FK_7aa09c3efe5271f9b5cbac88f42"
        `);
        await queryRunner.query(`
            ALTER TABLE "transfer_transaction" DROP CONSTRAINT "FK_e3271e5fd8853ee8d3d1fb3f4ef"
        `);
        await queryRunner.query(`
            ALTER TABLE "transfer_transaction" DROP CONSTRAINT "FK_f17f96eb67c71dea57d7e9a2bdf"
        `);
        await queryRunner.query(`
            ALTER TABLE "transfer_transaction" DROP CONSTRAINT "FK_49a78f812a09d206271ad070ed7"
        `);
        await queryRunner.query(`
            ALTER TABLE "transfer_transaction" DROP CONSTRAINT "FK_5aa98bd23185c92d984b58d51e1"
        `);
        await queryRunner.query(`
            ALTER TABLE "auction" DROP CONSTRAINT "FK_7b44e48cf5002fffcf0f1b648d1"
        `);
        await queryRunner.query(`
            ALTER TABLE "auction" DROP CONSTRAINT "FK_a6e710e1c634362697f45397cc4"
        `);
        await queryRunner.query(`
            ALTER TABLE "auction" DROP CONSTRAINT "FK_89f4cb36e83689add5122994866"
        `);
        await queryRunner.query(`
            ALTER TABLE "auction" DROP CONSTRAINT "FK_c6f3246b7ac7bd4de47b610486b"
        `);
        await queryRunner.query(`
            ALTER TABLE "transaction" DROP CONSTRAINT "FK_319e5ba7b0e0d669a6e3f993a81"
        `);
        await queryRunner.query(`
            ALTER TABLE "finance_season_summary" DROP CONSTRAINT "FK_30b87f5445ccceef14c09c866bf"
        `);
        await queryRunner.query(`
            ALTER TABLE "finance" DROP CONSTRAINT "FK_76cf79cc11b1240125136c70c0d"
        `);
        await queryRunner.query(`
            ALTER TABLE "league_standing" DROP CONSTRAINT "FK_28724bfc80791038e4aec16f304"
        `);
        await queryRunner.query(`
            ALTER TABLE "league_standing" DROP CONSTRAINT "FK_2e7dfaa760c36a7f4db7c02c74b"
        `);
        await queryRunner.query(`
            ALTER TABLE "archived_player_event" DROP CONSTRAINT "FK_b6e3ac959b57c7e6b1be1da1d26"
        `);
        await queryRunner.query(`
            ALTER TABLE "archived_player_event" DROP CONSTRAINT "FK_f482782bb0a5d7d78351c3bcbbb"
        `);
        await queryRunner.query(`
            ALTER TABLE "player_event" DROP CONSTRAINT "FK_46576bf6c739e9a274e134cb767"
        `);
        await queryRunner.query(`
            ALTER TABLE "player_event" DROP CONSTRAINT "FK_631574747c86dba378635256f11"
        `);
        await queryRunner.query(`
            ALTER TABLE "archived_transaction" DROP CONSTRAINT "FK_dd89bdd11fa338e3ea719711b49"
        `);
        await queryRunner.query(`
            ALTER TABLE "archived_season_result" DROP CONSTRAINT "FK_9dbe4841cc18a4a332b6d16a32d"
        `);
        await queryRunner.query(`
            ALTER TABLE "archived_season_result" DROP CONSTRAINT "FK_f0cf13ae0022fdc4d32f2c43bcb"
        `);
        await queryRunner.query(`
            ALTER TABLE "season_result" DROP CONSTRAINT "FK_12e4008b7733ffc8a7a298a0172"
        `);
        await queryRunner.query(`
            ALTER TABLE "season_result" DROP CONSTRAINT "FK_90d629c1e4a4960584f6079a9c3"
        `);
        await queryRunner.query(`
            ALTER TABLE "match_team_stats" DROP CONSTRAINT "FK_980a78509a7d4ae5f695e729f9c"
        `);
        await queryRunner.query(`
            ALTER TABLE "match_team_stats" DROP CONSTRAINT "FK_12b4fef7f3e5e1b3490524cc26c"
        `);
        await queryRunner.query(`
            ALTER TABLE "match_event" DROP CONSTRAINT "FK_4be4a6f512dbc9cf1968f9101a9"
        `);
        await queryRunner.query(`
            ALTER TABLE "match_event" DROP CONSTRAINT "FK_edba289307c9b420a525540d723"
        `);
        await queryRunner.query(`
            ALTER TABLE "match_event" DROP CONSTRAINT "FK_8a8f47c06aae3a29ace8f375dbc"
        `);
        await queryRunner.query(`
            ALTER TABLE "match_event" DROP CONSTRAINT "FK_9f789e95a157139a4e508a9f35d"
        `);
        await queryRunner.query(`
            ALTER TABLE "player" DROP CONSTRAINT "FK_e990397f69f2d7e8a2d318320a9"
        `);
        await queryRunner.query(`
            ALTER TABLE "player" DROP CONSTRAINT "FK_9deb77a11ad43ce17975f13dc85"
        `);
        await queryRunner.query(`
            ALTER TABLE "match_tactics" DROP CONSTRAINT "FK_a3f54cbe60822be9cbd9d2f6fae"
        `);
        await queryRunner.query(`
            ALTER TABLE "match_tactics" DROP CONSTRAINT "FK_a4d9060b72a223641f2cc20a73a"
        `);
        await queryRunner.query(`
            ALTER TABLE "match_tactics" DROP CONSTRAINT "FK_79feeee44a5484c823eb6983758"
        `);
        await queryRunner.query(`
            ALTER TABLE "tactics_preset" DROP CONSTRAINT "FK_0b9598b1b8d26dc1706b0a29a86"
        `);
        await queryRunner.query(`
            ALTER TABLE "match" DROP CONSTRAINT "FK_0e3b895a9e2628a0b4a80d69685"
        `);
        await queryRunner.query(`
            ALTER TABLE "match" DROP CONSTRAINT "FK_9d4af35d30fd63dcc835c8eca6c"
        `);
        await queryRunner.query(`
            ALTER TABLE "match" DROP CONSTRAINT "FK_f6b92d7af929d55558a67fd7bcd"
        `);
        await queryRunner.query(`
            ALTER TABLE "match" DROP CONSTRAINT "FK_0ff90eb8a8a558b9e7d26e5e8b5"
        `);
        await queryRunner.query(`
            ALTER TABLE "match" DROP CONSTRAINT "FK_5243e7f168b381cf979cd039ec9"
        `);
        await queryRunner.query(`
            ALTER TABLE "team" DROP CONSTRAINT "FK_61d5f175df34e436f88cb7f2859"
        `);
        await queryRunner.query(`
            ALTER TABLE "team" DROP CONSTRAINT "FK_add64c4bdc53d926d9c0992bccc"
        `);
        await queryRunner.query(`
            ALTER TABLE "session" DROP CONSTRAINT "FK_session_user"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_bankruptcy_event_user_created"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_bankruptcy_event_mail_retry"
        `);
        await queryRunner.query(`
            DROP TABLE "bankruptcy_event"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."UQ_friendship_pair"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_friendship_low_status"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_friendship_high_status"
        `);
        await queryRunner.query(`
            DROP TABLE "friendship"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_mail_block_blocked"
        `);
        await queryRunner.query(`
            DROP TABLE "mail_block"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."UQ_mail_ref_message_ordinal"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_mail_ref_type_id"
        `);
        await queryRunner.query(`
            DROP TABLE "mail_message_reference"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_mail_message_thread_created"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_mail_message_sender"
        `);
        await queryRunner.query(`
            DROP TABLE "mail_message"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_mail_participant_user"
        `);
        await queryRunner.query(`
            DROP TABLE "mail_thread_participant"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_mail_thread_last_message_at"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."UQ_mail_thread_direct_key"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."UQ_mail_thread_dedupe_key"
        `);
        await queryRunner.query(`
            DROP TABLE "mail_thread"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_forum_reaction_post"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_forum_reaction_user"
        `);
        await queryRunner.query(`
            DROP TABLE "forum_reaction"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_forum_post_thread_created"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_forum_post_author"
        `);
        await queryRunner.query(`
            DROP TABLE "forum_post"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_forum_thread_category_pinned"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_forum_thread_category_hot"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_forum_thread_author"
        `);
        await queryRunner.query(`
            DROP TABLE "forum_thread"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_forum_category_scope"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."UQ_forum_category_slug"
        `);
        await queryRunner.query(`
            DROP TABLE "forum_category"
        `);
        await queryRunner.query(`
            DROP TABLE "system_config"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_02d8116e57987ad089efbdd48a"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_0466db7a80019cc07b6b73df36"
        `);
        await queryRunner.query(`
            DROP TABLE "cup_entry"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_0e235696d6a13f03d708d7151c"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_f1166301d19f34174cb292a9a9"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_70861a9c0872b913b5fcd5446b"
        `);
        await queryRunner.query(`
            DROP TABLE "cup_bracket_slot"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_1819eb62e4c3efe4d6cbaa7b00"
        `);
        await queryRunner.query(`
            DROP TABLE "cup_round"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_d3b2a305e1469042259f400960"
        `);
        await queryRunner.query(`
            DROP TABLE "cup"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_announcement_read_user"
        `);
        await queryRunner.query(`
            DROP TABLE "announcement_read"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."UQ_announcement_slug"
        `);
        await queryRunner.query(`
            DROP TABLE "announcement"
        `);
        await queryRunner.query(`
            DROP TYPE "public"."announcement_type_enum"
        `);
        await queryRunner.query(`
            DROP TABLE "fan"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_stadium_construction_team_status"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_stadium_construction_status_remaining"
        `);
        await queryRunner.query(`
            DROP TABLE "stadium_construction"
        `);
        await queryRunner.query(`
            DROP TYPE "public"."stadium_construction_status_enum"
        `);
        await queryRunner.query(`
            DROP TYPE "public"."stadium_construction_kind_enum"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_training_roster_lock_team_id"
        `);
        await queryRunner.query(`
            DROP TABLE "training_roster_lock"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_training_update_team_id"
        `);
        await queryRunner.query(`
            DROP TABLE "training_update"
        `);
        await queryRunner.query(`
            DROP TABLE "coach_player_assignment"
        `);
        await queryRunner.query(`
            DROP TABLE "scout_candidate"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_440a25898a4717a1f58636a287"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_f48ce9f87eef43a377406c7b7e"
        `);
        await queryRunner.query(`
            DROP TABLE "youth_fixture_request"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_2c473bdeaef6c2fecd7d78e87c"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_714600079e0173192af81a6daa"
        `);
        await queryRunner.query(`
            DROP TABLE "youth_offer"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_cb065c0b54f6d3cc4a768b78a4"
        `);
        await queryRunner.query(`
            DROP TABLE "youth_training_log"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_1c9112faebeb8f5b06cd756ddb"
        `);
        await queryRunner.query(`
            DROP TABLE "youth_player"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_b1d30a031cfa93b6ae70e704d4"
        `);
        await queryRunner.query(`
            DROP TABLE "team_academy"
        `);
        await queryRunner.query(`
            DROP TABLE "staff"
        `);
        await queryRunner.query(`
            DROP TYPE "public"."staff_level_enum"
        `);
        await queryRunner.query(`
            DROP TYPE "public"."staff_role_enum"
        `);
        await queryRunner.query(`
            DROP TABLE "youth_team"
        `);
        await queryRunner.query(`
            DROP TABLE "youth_league"
        `);
        await queryRunner.query(`
            DROP TABLE "injury"
        `);
        await queryRunner.query(`
            DROP TABLE "player_transaction"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_d348cf21d1d81c847330e2bb2b"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_1ee28f6a2af1006543dfc4eeb6"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_5793fa95902f1f45968808bfec"
        `);
        await queryRunner.query(`
            DROP TABLE "player_competition_stats"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."ux_transfer_watch_team_auction"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."ix_transfer_watch_team"
        `);
        await queryRunner.query(`
            DROP TABLE "transfer_watch"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."ix_tms_lookup"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."ix_tms_age"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."ix_tms_pot"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."ux_tms_tx"
        `);
        await queryRunner.query(`
            DROP TABLE "transfer_market_sale"
        `);
        await queryRunner.query(`
            DROP TABLE "transfer_transaction"
        `);
        await queryRunner.query(`
            DROP TYPE "public"."transfer_transaction_status_enum"
        `);
        await queryRunner.query(`
            DROP TYPE "public"."transfer_transaction_type_enum"
        `);
        await queryRunner.query(`
            DROP TABLE "auction"
        `);
        await queryRunner.query(`
            DROP TYPE "public"."auction_status_enum"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_12db266700b04da93a4e6518c3"
        `);
        await queryRunner.query(`
            DROP TABLE "transaction"
        `);
        await queryRunner.query(`
            DROP TYPE "public"."transaction_type_enum"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."UQ_finance_season_summary_team_season"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_finance_season_summary_season"
        `);
        await queryRunner.query(`
            DROP TABLE "finance_season_summary"
        `);
        await queryRunner.query(`
            DROP TABLE "finance"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_1b54e2eadd30429ea1a36f1403"
        `);
        await queryRunner.query(`
            DROP TABLE "league_standing"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_9b85c78f75d3bd19f070de4c0c"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_e29ba53053c72f2a3f43bf4f3e"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_f16c9317ffd8846f9588fe857b"
        `);
        await queryRunner.query(`
            DROP TABLE "archived_player_event"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_a8fb46ff844432508055652745"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_6ec9bff9b97adb25d7d0311635"
        `);
        await queryRunner.query(`
            DROP TABLE "player_event"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_a4c9155372ba2c981dd803cb8d"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_034b9ae81875aff1e8a18eb261"
        `);
        await queryRunner.query(`
            DROP TABLE "archived_transaction"
        `);
        await queryRunner.query(`
            DROP TYPE "public"."archived_transaction_type_enum"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_5ba01b3e0460cb815bf4c4b4f2"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_8d427b0ce934594bc33b1c978c"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_06b5a349543a943cc9230296cb"
        `);
        await queryRunner.query(`
            DROP TABLE "archived_player_competition_stats"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_455dc2714d39239ad78991aa75"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_e8098b474fe8a62454ac7f9230"
        `);
        await queryRunner.query(`
            DROP TABLE "archived_season_result"
        `);
        await queryRunner.query(`
            DROP TABLE "season_result"
        `);
        await queryRunner.query(`
            DROP TABLE "event_outcome_def"
        `);
        await queryRunner.query(`
            DROP TABLE "event_class_def"
        `);
        await queryRunner.query(`
            DROP TABLE "match_team_stats"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_fd5c4b0a7322bc10169808d9b0"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_c47a98eeac3a22c7b301938e44"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_07974a36c36e4415b764e95b97"
        `);
        await queryRunner.query(`
            DROP TABLE "match_event"
        `);
        await queryRunner.query(`
            DROP TABLE "player"
        `);
        await queryRunner.query(`
            DROP TABLE "match_tactics"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_4c3e8cb3e9049cc191f30bbf4a"
        `);
        await queryRunner.query(`
            DROP TABLE "tactics_preset"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_56c1948265cd25148fcf5d88d1"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_0ff90eb8a8a558b9e7d26e5e8b"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_f6b92d7af929d55558a67fd7bc"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_9d1fda8f8ec05f668f9f8d768f"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_0aadd299fcea6119b1165ab672"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_1f7c792df9daf90dd7f8e93dea"
        `);
        await queryRunner.query(`
            DROP TABLE "match"
        `);
        await queryRunner.query(`
            DROP TABLE "stadium"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_3764707740ebf6544f39f00977"
        `);
        await queryRunner.query(`
            DROP TABLE "weather"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_61d5f175df34e436f88cb7f285"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_team_financial_status"
        `);
        await queryRunner.query(`
            DROP TABLE "team"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_league_country_tier_division"
        `);
        await queryRunner.query(`
            DROP TABLE "league"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."UQ_user_email"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."UQ_user_username"
        `);
        await queryRunner.query(`
            DROP TABLE "user"
        `);
        await queryRunner.query(`
            DROP TABLE "session"
        `);
    }

}
