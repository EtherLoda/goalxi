import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateFriendshipTable1789800000000 implements MigrationInterface {
  name = 'CreateFriendshipTable1789800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "friendship" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "user_low_id" uuid NOT NULL,
        "user_high_id" uuid NOT NULL,
        "requester_id" uuid NOT NULL,
        "status" character varying(16) NOT NULL DEFAULT 'pending',
        "note" character varying(80),
        "responded_at" TIMESTAMP WITH TIME ZONE,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "PK_friendship_id" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_friendship_ordered" CHECK ("user_low_id" < "user_high_id"),
        CONSTRAINT "FK_friendship_user_low" FOREIGN KEY ("user_low_id")
          REFERENCES "user"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_friendship_user_high" FOREIGN KEY ("user_high_id")
          REFERENCES "user"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_friendship_requester" FOREIGN KEY ("requester_id")
          REFERENCES "user"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_friendship_pair"
      ON "friendship" ("user_low_id", "user_high_id")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_friendship_low_status"
      ON "friendship" ("user_low_id", "status")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_friendship_high_status"
      ON "friendship" ("user_high_id", "status")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_friendship_high_status"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_friendship_low_status"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_friendship_pair"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "friendship"`);
  }
}
