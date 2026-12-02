import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Rescale `player.stamina` (`0..5.99` → `0..8.99`) and `player.form`
 * (`1..5.99` → `1..8.99`) to the native 0–8.99 scale so `Math.floor(value)`
 * directly maps onto `SKILL_TIERS[0..8]` without any conversion layer.
 */
export class RescaleConditionToNinePointScale1789920000000
  implements MigrationInterface
{
  name = 'RescaleConditionToNinePointScale1789920000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE "player"
      SET
        "stamina" = LEAST(8.99, GREATEST(0, ROUND(("stamina" * 1.5)::numeric, 2))),
        "form" = LEAST(8.99, GREATEST(1.0, ROUND((1.0 + ("form" - 1.0) * (7.99 / 4.99))::numeric, 2)))
    `);

    await queryRunner.query(`
      ALTER TABLE "player"
      ALTER COLUMN "stamina" SET DEFAULT '4.5',
      ALTER COLUMN "form" SET DEFAULT '4.5'
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE "player"
      SET
        "stamina" = LEAST(5.99, GREATEST(0, ROUND(("stamina" / 1.5)::numeric, 2))),
        "form" = LEAST(5.99, GREATEST(1.0, ROUND((1.0 + ("form" - 1.0) * (4.99 / 7.99))::numeric, 2)))
    `);

    await queryRunner.query(`
      ALTER TABLE "player"
      ALTER COLUMN "stamina" SET DEFAULT '3',
      ALTER COLUMN "form" SET DEFAULT '3'
    `);
  }
}
