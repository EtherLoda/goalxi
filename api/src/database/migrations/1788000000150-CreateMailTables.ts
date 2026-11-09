import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Mail — independent Postgres mailbox for direct messages and system
 * notices.
 *
 * Five tables:
 *   - mail_thread              conversation header (DIRECT or SYSTEM)
 *   - mail_thread_participant  per-user unread/read/delete state
 *   - mail_message             plain-text message (system sender = NULL)
 *   - mail_message_reference   immutable @player / #match snapshots
 *   - mail_block               one-way block rows
 *
 * DIRECT threads are unique per user pair via the partial unique index
 * on `direct_key`. SYSTEM threads carry a per-recipient `dedupe_key` so
 * an admin retry cannot double-send.
 */
export class CreateMailTables1788000000150 implements MigrationInterface {
  name = 'CreateMailTables1788000000150';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "mail_thread" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "kind" character varying(16) NOT NULL,
        "subject" character varying(120) NOT NULL,
        "direct_key" character varying(80),
        "created_by_user_id" uuid,
        "sent_by_user_id" uuid,
        "dedupe_key" character varying(200),
        "last_message_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "last_message_preview" character varying(200) NOT NULL DEFAULT '',
        "message_count" integer NOT NULL DEFAULT 0,
        CONSTRAINT "PK_mail_thread_id" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_mail_thread_kind"
          CHECK ("kind" IN ('DIRECT', 'SYSTEM')),
        CONSTRAINT "FK_mail_thread_created_by_user_id"
          FOREIGN KEY ("created_by_user_id") REFERENCES "user"("id")
          ON DELETE SET NULL,
        CONSTRAINT "FK_mail_thread_sent_by_user_id"
          FOREIGN KEY ("sent_by_user_id") REFERENCES "user"("id")
          ON DELETE SET NULL
      )
    `);

    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_mail_thread_direct_key"
        ON "mail_thread" ("direct_key") WHERE "direct_key" IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_mail_thread_dedupe_key"
        ON "mail_thread" ("dedupe_key") WHERE "dedupe_key" IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_mail_thread_last_message_at"
        ON "mail_thread" ("last_message_at" DESC)`,
    );

    await queryRunner.query(`
      CREATE TABLE "mail_thread_participant" (
        "thread_id" uuid NOT NULL,
        "user_id" uuid NOT NULL,
        "last_read_at" TIMESTAMP WITH TIME ZONE,
        "unread_count" integer NOT NULL DEFAULT 0,
        "deleted_at" TIMESTAMP WITH TIME ZONE,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_mail_thread_participant"
          PRIMARY KEY ("thread_id", "user_id"),
        CONSTRAINT "CHK_mail_participant_unread_non_negative"
          CHECK ("unread_count" >= 0),
        CONSTRAINT "FK_mail_participant_thread_id"
          FOREIGN KEY ("thread_id") REFERENCES "mail_thread"("id")
          ON DELETE CASCADE,
        CONSTRAINT "FK_mail_participant_user_id"
          FOREIGN KEY ("user_id") REFERENCES "user"("id")
          ON DELETE CASCADE
      )
    `);

    await queryRunner.query(
      `CREATE INDEX "IDX_mail_participant_user"
        ON "mail_thread_participant" ("user_id", "deleted_at")`,
    );

    await queryRunner.query(`
      CREATE TABLE "mail_message" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "thread_id" uuid NOT NULL,
        "sender_id" uuid,
        "sender_role" character varying(16) NOT NULL,
        "body" text NOT NULL,
        "deleted_at" TIMESTAMP WITH TIME ZONE,
        CONSTRAINT "PK_mail_message_id" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_mail_message_sender_role"
          CHECK ("sender_role" IN ('USER', 'SYSTEM')),
        CONSTRAINT "FK_mail_message_thread_id"
          FOREIGN KEY ("thread_id") REFERENCES "mail_thread"("id")
          ON DELETE CASCADE,
        CONSTRAINT "FK_mail_message_sender_id"
          FOREIGN KEY ("sender_id") REFERENCES "user"("id")
          ON DELETE SET NULL
      )
    `);

    await queryRunner.query(
      `CREATE INDEX "IDX_mail_message_thread_created"
        ON "mail_message" ("thread_id", "created_at")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_mail_message_sender"
        ON "mail_message" ("sender_id")`,
    );

    await queryRunner.query(`
      CREATE TABLE "mail_message_reference" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "message_id" uuid NOT NULL,
        "ref_type" character varying(16) NOT NULL,
        "ref_id" character varying(64) NOT NULL,
        "label" character varying(160) NOT NULL,
        "ordinal" integer NOT NULL,
        CONSTRAINT "PK_mail_message_reference_id" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_mail_ref_type"
          CHECK ("ref_type" IN ('PLAYER', 'MATCH')),
        CONSTRAINT "FK_mail_ref_message_id"
          FOREIGN KEY ("message_id") REFERENCES "mail_message"("id")
          ON DELETE CASCADE
      )
    `);

    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_mail_ref_message_ordinal"
        ON "mail_message_reference" ("message_id", "ordinal")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_mail_ref_type_id"
        ON "mail_message_reference" ("ref_type", "ref_id")`,
    );

    await queryRunner.query(`
      CREATE TABLE "mail_block" (
        "blocker_id" uuid NOT NULL,
        "blocked_id" uuid NOT NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_mail_block"
          PRIMARY KEY ("blocker_id", "blocked_id"),
        CONSTRAINT "CHK_mail_block_not_self"
          CHECK ("blocker_id" <> "blocked_id"),
        CONSTRAINT "FK_mail_block_blocker_id"
          FOREIGN KEY ("blocker_id") REFERENCES "user"("id")
          ON DELETE CASCADE,
        CONSTRAINT "FK_mail_block_blocked_id"
          FOREIGN KEY ("blocked_id") REFERENCES "user"("id")
          ON DELETE CASCADE
      )
    `);

    await queryRunner.query(
      `CREATE INDEX "IDX_mail_block_blocked"
        ON "mail_block" ("blocked_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "mail_block"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "mail_message_reference"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "mail_message"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "mail_thread_participant"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "mail_thread"`);
  }
}
