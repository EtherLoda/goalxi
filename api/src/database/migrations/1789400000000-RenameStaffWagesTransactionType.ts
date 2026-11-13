import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The database enum was created with `STAFF_WAGES`, while the
 * TypeScript enum and every UI/finance call site use
 * `STAFF_EXPENSES`. Postgres therefore rejected every staff expense
 * insert with:
 *
 *   invalid input value for enum transaction_type_enum: "STAFF_EXPENSES"
 *
 * `hire()` swallowed that error after creating the staff row, so the
 * signing fee was free. Weekly settlement rolls the whole payroll
 * transaction back on the same error.
 *
 * Rename the value in place instead of adding a new one: it keeps any
 * legacy `STAFF_WAGES` rows readable under the new name and avoids two
 * enum values that mean the same thing.
 */
export class RenameStaffWagesTransactionType1789400000000
  implements MigrationInterface
{
  name = 'RenameStaffWagesTransactionType1789400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TYPE "public"."transaction_type_enum" RENAME VALUE 'STAFF_WAGES' TO 'STAFF_EXPENSES'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TYPE "public"."transaction_type_enum" RENAME VALUE 'STAFF_EXPENSES' TO 'STAFF_WAGES'`,
    );
  }
}
