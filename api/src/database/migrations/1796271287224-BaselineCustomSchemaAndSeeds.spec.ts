import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Static tripwire for the numeric-ID baseline migrations.
 * Ensures non-entity DDL (generated columns, non-entity integer-FK tables,
 * partial indexes, and dictionary/forum seeds) stays intact.
 */
describe('Baseline numeric-ID migrations', () => {
  const schemaSql = readFileSync(
    join(__dirname, '1796271287223-BaselineSchema.ts'),
    'utf8',
  );
  const customSql = readFileSync(
    join(__dirname, '1796271287224-BaselineCustomSchemaAndSeeds.ts'),
    'utf8',
  );

  it('keeps match_event generated STORED columns', () => {
    expect(schemaSql).toMatch(
      /"primary_specialty_code" character varying\(32\) GENERATED ALWAYS AS .* STORED/,
    );
    expect(schemaSql).toMatch(
      /"primary_specialty_tier" character varying\(8\) GENERATED ALWAYS AS .* STORED/,
    );
    expect(schemaSql).toMatch(/"shot_outcome".*GENERATED ALWAYS AS.*STORED/);
    expect(schemaSql).toMatch(/"foul_outcome".*GENERATED ALWAYS AS.*STORED/);
    expect(schemaSql).toMatch(/"corner_outcome".*GENERATED ALWAYS AS.*STORED/);
    expect(schemaSql).toMatch(
      /"free_kick_outcome".*GENERATED ALWAYS AS.*STORED/,
    );
  });

  it('uses integer match_id/player_id on non-entity match tables', () => {
    expect(customSql).toMatch(
      /CREATE TABLE IF NOT EXISTS "player_match_rating"[\s\S]*?"match_id" integer NOT NULL[\s\S]*?"player_id" integer NOT NULL/,
    );
    expect(customSql).toMatch(
      /CREATE TABLE IF NOT EXISTS "match_snapshot_bundle"[\s\S]*?"match_id" integer NOT NULL/,
    );
    expect(customSql).toMatch(
      /CREATE TABLE IF NOT EXISTS "match_names"[\s\S]*?"match_id" integer NOT NULL/,
    );
  });

  it('retains GIN trigram, partial specialty/reveal/unsettled indexes and lz4 compression', () => {
    expect(customSql).toContain('CREATE EXTENSION IF NOT EXISTS "pg_trgm"');
    expect(customSql).toContain('idx_event_specialty_gin');
    expect(customSql).toContain('idx_match_event_pending_reveal');
    expect(customSql).toContain('idx_match_event_snapshot_pending');
    expect(customSql).toContain('IDX_match_unsettled');
    expect(customSql).toContain('SET COMPRESSION lz4');
  });

  it('seeds all 18 event classes, 29 event outcomes, and 4 integer forum categories', () => {
    expect(customSql).toContain("(18, 'TURNOVER'");
    expect(customSql).toContain("(29, 'INTERCEPT'");
    expect(customSql).toContain("(1, 'announcements'");
    expect(customSql).toContain("(4, 'transfer-market'");
  });
});
