/**
 * Tripwire spec for migration 1789810000000-MigrateSpecialtyV3.
 *
 * Pure unit — no DB connection — confirms the migration covers all 4 tables
 * that store `core_specialty`, maps all 3 retired v2 codes (`SAVING_MASTER`,
 * `SWEEPER_KEEPER`, `CROSSER`), and defines a `down()` method.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

describe('1789810000000-MigrateSpecialtyV3 migration', () => {
  const source = readFileSync(
    join(__dirname, '1789810000000-MigrateSpecialtyV3.ts'),
    'utf8',
  );

  describe('up()', () => {
    it('migrates all 4 tables that store specialty codes', () => {
      expect(source).toMatch(/UPDATE "player"/);
      expect(source).toMatch(/UPDATE "youth_player"/);
      expect(source).toMatch(/UPDATE "scout_candidate"/);
      expect(source).toMatch(/UPDATE "transfer_market_sale"/);
    });

    it('maps SAVING_MASTER -> WALL and SWEEPER_KEEPER -> SPEEDSTER', () => {
      expect(source).toMatch(/SAVING_MASTER[\s\S]*?WALL/);
      expect(source).toMatch(/SWEEPER_KEEPER[\s\S]*?SPEEDSTER/);
    });

    it('splits CROSSER to SPEEDSTER when pace > passing, otherwise PLAYMAKER', () => {
      expect(source).toMatch(/CROSSER/);
      expect(source).toMatch(/pace[\s\S]*?>[\s\S]*?passing[\s\S]*?'SPEEDSTER'[\s\S]*?'PLAYMAKER'/);
    });
  });

  describe('down()', () => {
    it('defines a down() method for MigrationInterface compliance', () => {
      expect(source).toMatch(/public async down\(/);
    });
  });
});
