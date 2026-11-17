# Database Migrations Summary

This document provides an overview of all database migrations in the GoalXI project.

## Migration History

### 1. **InitialSchema** (1764595173536)

- **File**: `1764595173536-InitialSchema.ts`
- **Purpose**: Creates the initial database schema
- **Tables Created**: Core tables for users, teams, leagues, matches, players, etc.

### 2. **AddPlayerPotentialSystem** (1764604874470)

- **File**: `1764604874470-AddPlayerPotentialSystem.ts`
- **Purpose**: Adds player potential ability system
- **Changes**:
  - Adds potential-related columns to player table
  - Enables tracking of player growth potential

### 3. **UpdatePlayerFormAndStamina** (1764647470138)

- **File**: `1764647470138-UpdatePlayerFormAndStamina.ts`
- **Purpose**: Updates player form and stamina tracking
- **Changes**:
  - Modifies form and stamina columns
  - Improves player condition tracking

### 4. **RefactorPlayerSkills** (1733148638000)

- **File**: `1733148638000-RefactorPlayerSkills.ts`
- **Purpose**: Refactors the player skills system
- **Changes**:
  - Restructures how player skills are stored
  - Improves skill data organization

### 5. **UpdatePlayerBirthdayType** (1733149600000)

- **File**: `1733149600000-UpdatePlayerBirthdayType.ts`
- **Purpose**: Updates player birthday field type
- **Changes**:
  - Changes birthday column data type
  - Ensures proper date handling

### 6. **CreateMatchTables** (1733230000000)

- **File**: `1733230000000-CreateMatchTables.ts`
- **Purpose**: Creates match-related tables
- **Changes**:
  - Adds tables for match events, stats, tactics
  - Enables match simulation system

### 8. **AllowMultipleTeamsPerUser** (1733241000000)

- **File**: `1733241000000-AllowMultipleTeamsPerUser.ts`
- **Purpose**: Allows users to have multiple teams
- **Changes**:
  - Modifies user-team relationship
  - Enables multi-team management

### 9. **AddDatabaseIndexes** (1764900000000)

- **File**: `1764900000000-AddDatabaseIndexes.ts` (if exists)
- **Purpose**: Adds database indexes for performance
- **Changes**:
  - Creates indexes on frequently queried columns
  - Improves query performance

### 10. **AddAuctionExpiresAt** (1734592800000) ✨ **NEW**

- **File**: `1734592800000-AddAuctionExpiresAt.ts`
- **Purpose**: Separates auction expiration time from closing time
- **Changes**:
  - Adds `expires_at` column (auction deadline with extensions)
  - Makes `ends_at` nullable (actual closing time)
  - Migrates existing auction data
  - Enables proper auction extension logic

### 11. **ExtendPlayerPositionLength** (1733000000000)

- **File**: `1733000000000-ExtendPlayerPositionLength.ts`
- **Purpose**: Widen `player.position` from `varchar(8)` to `varchar(16)`
  so the column can hold the bench-bucket identifiers (`BENCH_GK`,
  `BENCH_CB`, `BENCH_FB`, `BENCH_W`, `BENCH_CM`, `BENCH_FW` are 9
  characters each — the longest canonical key in
  `position-keys.constants.ts`).
- **Changes**:
  - `ALTER COLUMN position TYPE varchar(16)` — no data backfill
    needed; the column is nullable and the existing rows are
    mostly NULL (see the file header in
    `1733000000000-ExtendPlayerPositionLength.ts`).
- **Reversible**: `down()` narrows back to `varchar(8)`. Any
  rows written under the new length that exceed 8 chars (bench
  names) would be truncated on the way down, matching the
  pre-migration failure mode.
- **Note**: this entry was previously listed as "RemovePlayerPosition"
  (file `1733150000000-RemovePlayerPosition.ts`) in an earlier
  version of this README; that file was never created. The
  position column was *not* removed — it was kept and widened
  here. Future plans for column removal, if any, should land as
  a separate migration with its own data backfill.

### 12. **AddTeamAcademy** (1789500000000)

- **File**: `1789500000000-AddTeamAcademy.ts`
- **Purpose**: RFC 0002 — the academy as a property of a senior club.
- **Changes**:
  - Creates `team_academy` (unique `team_id`, `rating` 1-5, `capacity`
    default 16, `facility_level` 1-5, nullable `coach_staff_id` → `staff`,
    `founded_week`, `season_intake_bonus`).
  - Backfills **only** clubs with `team.user_id IS NOT NULL` (D2: BOT clubs
    never get an academy).
- **Reversible**: `down()` drops the table (the cascade drops the index).

### 13. **AddYouthTrainingLog** (1789510000000)

- **File**: `1789510000000-AddYouthTrainingLog.ts`
- **Purpose**: RFC 0002 — per-player, per-week training audit trail.
- **Changes**:
  - Creates `youth_training_log` with `slot_index` (nullable = outside the
    three weekly slots, 0 TP), `skill_key`, `exposure_minutes`,
    `tp_granted` and the `breakdown` JSONB that records the multipliers in
    force at grant time.
  - Indexes `(player_id, season, week)` and `(team_id, season, week)`.
  - Deliberately **not** unique on `(player_id, season, week)`: the weekly
    tick may re-run and correct its own row.

### 14. **AddYouthOffer** (1789520000000)

- **File**: `1789520000000-AddYouthOffer.ts`
- **Purpose**: RFC 0002 — the intake inbox.
- **Changes**:
  - Creates `youth_offer` (`team_id`, unique `player_id`, `age_weeks`,
    `expires_at`, `status` in `open|signed|declined`).
  - Index `(team_id, status)` for the academy inbox query.

### 15. **MakeMatchLeagueNullable** (1789530000000)

- **File**: `1789530000000-MakeMatchLeagueNullable.ts`
- **Purpose**: RFC 0002 — a youth fixture has no league.
- **Changes**:
  - `ALTER COLUMN match.league_id DROP NOT NULL`. The FK to `league` is
    kept; only the constraint is dropped.
- **Reversible**: `down()` deletes rows with a NULL `league_id` (only youth
  fixtures can have one) and then restores NOT NULL.

### 16. **AddMatchYouthFlags** (1789540000000)

- **File**: `1789540000000-AddMatchYouthFlags.ts`
- **Purpose**: RFC 0002 — let every senior query exclude youth fixtures.
- **Changes**:
  - Adds `is_youth` (default false) and `youth_kind`
    (`academy` | `sparring`, NULL for senior rows) plus a CHECK that pairs
    them.
  - Index `(is_youth, season, week)`.
- **Note**: `api/src/senior-match-scope.guard.spec.ts` (M0-8) fails any match
  query that filters on neither `isYouth` nor `leagueId`.

### 17. **RestoreYouthCoachRole** (1789550000000)

- **File**: `1789550000000-RestoreYouthCoachRole.ts`
- **Purpose**: RFC 0002 (D5) — bring back `StaffRole.YOUTH_COACH`.
- **Changes**:
  - `ALTER TYPE staff_role_enum ADD VALUE IF NOT EXISTS 'youth_coach'`.
    Adds the label only; no rows are touched.
- **Reversible**: `down()` is intentionally a no-op — dropping the label
  would break any `team_academy.coach_staff_id` pointing at a youth coach.

## Running Migrations

### Apply Pending Migrations

```bash
cd api
pnpm run migration:up
```

### Revert Last Migration

```bash
cd api
pnpm run migration:down
```

### Show Migration Status

```bash
cd api
pnpm run migration:show
```

### Create New Migration

```bash
cd api
pnpm run migration:create src/database/migrations/YourMigrationName
```

### Generate Migration from Entity Changes

```bash
cd api
pnpm run migration:generate src/database/migrations/YourMigrationName
```

## Migration Best Practices

1. **Always test migrations** in development before applying to production
2. **Write reversible migrations** - implement both `up()` and `down()` methods
3. **Backup data** before running migrations on production
4. **Use transactions** for data integrity
5. **Document changes** in migration files with clear comments
6. **Version control** all migration files

## Current Database State

After all migrations have been applied, the database includes:

- ✅ User authentication and session management
- ✅ Team and league management
- ✅ Player system with skills, potential, and form
- ✅ Match simulation with events and statistics
- ✅ Tactics and formation system
- ✅ Transfer market with auction system
- ✅ Finance and transaction tracking
- ✅ Player history and transfer records

## Notes

- Migration timestamps are in Unix epoch format (milliseconds)
- Migrations are executed in chronological order
- The `migrations` table tracks which migrations have been applied
- TypeORM automatically manages migration state
