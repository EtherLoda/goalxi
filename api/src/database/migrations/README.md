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

### 18. **AddAcademyMeta** (1789600000000)

RFC 0002 M3. Carries the academy's long-term state and the sell-on clause.

- `team_academy.rating_points` (int, default 300, CHECK 100..500) — the
  fractional part of the star rating, so two promotions (+0.4) are not lost
  to rounding. Backfilled as `rating * 100`.
- `team_academy.season_promotions` / `season_starter_apps` / `season_youth_wins`
  / `season_breaches` (int, default 0) — counters the season rollover folds
  into `rating_points` (max ±1 star per season) and then resets.
- `player.sell_on_team_id` (uuid, FK team ON DELETE SET NULL),
  `sell_on_pct` (smallint, CHECK 1..100), `sell_on_expires_season` (int) —
  the 15% / 3-season clause stamped when an academy product is promoted.
- `youth_promise` — one promise per player (partial unique index on
  `player_id WHERE status = 'open'`), resolved at season rollover.
- `academy_hall_of_fame` — one row per promoted academy product;
  `player_id` is nullable and `player_name` is copied because the player row
  can be deleted later.

Reversible: `down()` drops both tables, the three player columns and the five
`team_academy` columns.

### 19. **AddAcademySeasonLatch** (1789610000000)

RFC 0002 M3. `team_academy.last_rolled_season` (int, NOT NULL DEFAULT 0) makes
the season-rollover cron idempotent: an academy already rolled for the season
is skipped instead of taking a second rating step. Existing rows default to 0,
so the first rollover after deploy processes every academy once.

Reversible: `down()` drops the column.

### 20. **ResetAutoCreatedAcademies** (1789620000000)

RFC 0002 founding change. Opening `/academy` used to create an empty
`team_academy` row through `ensureAcademy`; the manager now presses **Open
the academy** (`POST /academy/found`) instead. Leftover shells — no youth
player, no coach, no training log, no hall-of-fame entry — would hide that
call to action, so they are deleted. Any academy that ever held a player is
left untouched.

Irreversible by design: the deleted rows carry no data, and `down()` is a
no-op.

### 21. **SplitYouthPlayers** (1789630000000)

Moves youth players out of `player` into their own `youth_player` table.
RFC 0001 had folded every youth row into `player` behind `is_youth = true`,
but the academy only ever needs name, nationality, position, the two skill
blocks, the fog state and `created_day`. Keeping them in `player` forced
every academy query to carry stamina / form / wage / contract / career
columns that must never be displayed for a youth, and left the row one
forgotten `WHERE is_youth = false` away from leaking into a senior list.

What `up()` does:

1. Creates `youth_player` — `id SERIAL` PK, `academy_id uuid NULL` (FK
   `team_academy` ON DELETE CASCADE; `NULL` means an unsigned intake
   candidate), `name varchar(80)`, `nationality varchar(2)`,
   `position varchar(8)`, `is_goalkeeper bool`, `current_skills jsonb`,
   `potential_skills jsonb`, `potential_ability int DEFAULT 50` (CHECK
   0..100), `core_specialty`, `core_specialty_tier`, `youth_fog jsonb`,
   `potential_revealed bool DEFAULT false`, `created_day int`, timestamps,
   and `IDX_youth_player_academy`.
2. Copies every `player` row with `is_youth = true`, **preserving `id`**, and
   then advances the sequence with
   `setval(pg_get_serial_sequence('youth_player','id'), GREATEST(max(id),1))`
   so a promoted youth keeps the same id in `player`.
3. Repoints the foreign keys of `youth_training_log` and `youth_offer` at
   `youth_player` (ON DELETE CASCADE).
4. Gives `youth_promise` a `player_name varchar(80)` snapshot, makes
   `player_id` nullable and repoints its FK at `youth_player` ON DELETE SET
   NULL — a promise must survive the promotion that fulfils it.
5. `DELETE FROM player WHERE is_youth = true`.
6. Adds the renamable `team_academy.name varchar(80)`.

`down()` is destructive: it re-inserts the youth rows into `player` with
`is_youth = true`, drops the three new `youth_promise` columns, points the
two logging tables back at `player`, and drops `youth_player`. Data written
to `youth_player` after `up()` survives the round trip only because `down()`
copies it back — do not run it as a casual rollback.

### 22. **RemoveAcademyFacility** (1789640000000)

Drops `team_academy.facility_level`. The column fed `FACILITY_LEVEL_MULTIPLIER`
(Lv1 0.95 … Lv5 1.15) into `computeYouthQuality`, directly beside the youth
coach (Lv5 = 1.20): two multipliers on the same weekly TP, so the two upgrade
buttons did the same thing. Training speed is now the coach's job alone —
`quality = academy rating x personality x coach` — and `computeYouthQuality`
lost its `facilityLevel` input and its `facility` breakdown entry. The column is
dropped entirely rather than retuned, so no code path can read it by accident.

No back-fill is needed: the only writer ever set the column to 1 at founding,
so a revert restores exactly the value the removed code wrote.

Reversible: `down()` re-adds `facility_level` (`int NOT NULL DEFAULT 1`) with
the `CHK_team_academy_facility_level` range check (1..5).

### 23. **AddAcademyScouting** (1789650000000)

Replaces the automatic weekly intake with scout calls (2026-11-18 IA
rework). The academy used to refresh its candidate pool on a timer
(`intake_week` / `draw_week` / `draws_this_week`), which meant the manager
never had to make a decision; now a hired scout brings candidates in and the
first signing closes the week.

What `up()` does:

1. `ALTER TYPE "public"."staff_role_enum" ADD VALUE IF NOT EXISTS
   'youth_scout'` — the new staff role. It is added with `IF NOT EXISTS`
   because Postgres cannot drop an enum value on the versions we support, so
   a re-run must not fail.
2. Adds `team_academy.scout_staff_id` (uuid, NULL, FK
   `FK_team_academy_scout_staff` → `staff.id` ON DELETE SET NULL), the single
   scout slot beside the existing `coach_staff_id`.
3. Adds `scout_call_week` / `scout_calls_used` (int NOT NULL DEFAULT 0) — the
   per-week call budget, reset lazily by comparing `scout_call_week` with the
   current week key, the same pattern as `obs_week`.
4. Adds `recruit_week` (int NOT NULL DEFAULT 0) — the week a candidate was
   signed. While it equals the current week the call budget is closed.
5. Drops `intake_week` / `draw_week` / `draws_this_week`; the automatic
   intake code path (`generateIntake`, `YOUTH_INTAKE_SIZE`, `YOUTH_INTAKE_MAX`,
   `YOUTH_DRAW_CAP`) was deleted with it.

`down()` re-adds the three intake columns and drops the four scouting ones,
but deliberately leaves the `youth_scout` enum value in place.

Follow-up in the data model: unsettled candidates are `youth_player` rows with
`academy_id IS NULL`; the weekly `youth-settlement` tick deletes them so a
candidate only lives for the week it was called in.


### 24. **AddSpecialtyReveal** (1789660000000)

A scout call now reports the candidate's skills as plain numbers, but his
innate specialty is only half-known: the scout might miss it. The flag lives
on the row so a page reload cannot reroll it.

What `up()` does:

1. Adds `youth_player.specialty_revealed` (boolean NOT NULL DEFAULT false).
2. Back-fills every existing row to `true` — those players were displayed
   unconditionally before the gate, so hiding them now would look like a
   regression.

The write path: `buildCandidateOnce` rolls `Math.random() < 0.5`, 
`signCandidate` and `seedStarterSquad` force it to `true` (`offerDto` only
emits `specialty` when the flag is set). `down()` drops the column, which
loses the roll but nothing else — the specialty code stays on
`core_specialty`.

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
