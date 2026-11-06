import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Turns `announcement` from a single-language staff notice into the
 * thing the dashboard renders: a bilingual, addressable, dismissible
 * post.
 *
 * ## What is added
 *
 * - `slug` — the archive links to `/announcements/{slug}`, so an
 *   announcement needs a stable URL. Backfilled for the existing row
 *   (the season-1 opener) with a readable slug; future inserts supply
 *   their own and the unique index keeps them honest.
 * - `summary` — the list card needs a teaser; falling back to the
 *   first paragraph of a Markdown body on the client is fragile.
 * - `title_en` / `summary_en` / `content_en` — English copy. Nullable
 *   by design: when it is missing the API serves the Chinese text
 *   rather than an empty card.
 * - `tone` — card accent (primary/tertiary/error).
 * - `is_pinned`, `published_at`, `expires_at` — pin an entry, schedule
 *   it, and let a maintenance window retire itself.
 * - `announcement_read` — one row per (manager, announcement) so the
 *   unread dot is per-user and survives a device switch.
 *
 * ## Backfill
 *
 * The one existing row is Chinese-only and already live, so it keeps its
 * copy, gets `published_at = created_at` (it was visible the whole time)
 * and a slug derived from its id — a stable URL matters more than a
 * pretty one for a post nobody is linking to yet.
 *
 * ## Idempotency
 *
 * `IF NOT EXISTS` everywhere, and the backfills are guarded by
 * `IS NULL`, so running this twice cannot overwrite authored values.
 */
export class AddAnnouncementI18nAndReads1788000000140
  implements MigrationInterface
{
  name = 'AddAnnouncementI18nAndReads1788000000140';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "announcement" ADD COLUMN IF NOT EXISTS "slug" VARCHAR(120) NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "announcement" ADD COLUMN IF NOT EXISTS "summary" VARCHAR(500) NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "announcement" ADD COLUMN IF NOT EXISTS "title_en" VARCHAR(255) NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "announcement" ADD COLUMN IF NOT EXISTS "summary_en" VARCHAR(500) NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "announcement" ADD COLUMN IF NOT EXISTS "content_en" TEXT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "announcement" ADD COLUMN IF NOT EXISTS "tone" VARCHAR(16) NOT NULL DEFAULT 'primary'`,
    );
    await queryRunner.query(
      `ALTER TABLE "announcement" ADD COLUMN IF NOT EXISTS "is_pinned" BOOLEAN NOT NULL DEFAULT false`,
    );
    await queryRunner.query(
      `ALTER TABLE "announcement" ADD COLUMN IF NOT EXISTS "published_at" TIMESTAMPTZ NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "announcement" ADD COLUMN IF NOT EXISTS "expires_at" TIMESTAMPTZ NULL`,
    );

    // The existing row predates publishing: it went live when it was created.
    await queryRunner.query(`
      UPDATE "announcement"
      SET "published_at" = "created_at"
      WHERE "published_at" IS NULL
    `);

    // Readable slug for the season-1 opener; anything else gets a
    // stable id-derived one so the unique index can be created.
    await queryRunner.query(`
      UPDATE "announcement"
      SET "slug" = 'season-1-kickoff'
      WHERE "slug" IS NULL
        AND "title" LIKE 'GoalXI 赛季 1%'
    `);
    await queryRunner.query(`
      UPDATE "announcement"
      SET "slug" = 'announcement-' || SUBSTRING("id"::text, 1, 8)
      WHERE "slug" IS NULL
    `);

    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_announcement_slug" ON "announcement" ("slug")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_announcement_feed" ON "announcement" ("is_active", "published_at" DESC)`,
    );

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "announcement_read" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "user_id" uuid NOT NULL,
        "announcement_id" uuid NOT NULL,
        "read_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_announcement_read_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_announcement_read_user_announcement" UNIQUE ("user_id", "announcement_id"),
        CONSTRAINT "FK_announcement_read_user" FOREIGN KEY ("user_id")
          REFERENCES "user"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_announcement_read_announcement" FOREIGN KEY ("announcement_id")
          REFERENCES "announcement"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_announcement_read_user" ON "announcement_read" ("user_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "announcement_read"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_announcement_feed"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_announcement_slug"`);
    await queryRunner.query(
      `ALTER TABLE "announcement" DROP COLUMN IF EXISTS "expires_at"`,
    );
    await queryRunner.query(
      `ALTER TABLE "announcement" DROP COLUMN IF EXISTS "published_at"`,
    );
    await queryRunner.query(
      `ALTER TABLE "announcement" DROP COLUMN IF EXISTS "is_pinned"`,
    );
    await queryRunner.query(
      `ALTER TABLE "announcement" DROP COLUMN IF EXISTS "tone"`,
    );
    await queryRunner.query(
      `ALTER TABLE "announcement" DROP COLUMN IF EXISTS "content_en"`,
    );
    await queryRunner.query(
      `ALTER TABLE "announcement" DROP COLUMN IF EXISTS "summary_en"`,
    );
    await queryRunner.query(
      `ALTER TABLE "announcement" DROP COLUMN IF EXISTS "title_en"`,
    );
    await queryRunner.query(
      `ALTER TABLE "announcement" DROP COLUMN IF EXISTS "summary"`,
    );
    await queryRunner.query(
      `ALTER TABLE "announcement" DROP COLUMN IF EXISTS "slug"`,
    );
  }
}
