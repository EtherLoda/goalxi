# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

GoalXI is a football manager game with real-time match simulation, team management, transfer market, and league competitions. It's a monorepo with pnpm workspaces containing NestJS microservices and a Next.js frontend.

## Tech Stack

- **Backend**: NestJS 10/11 with TypeORM, PostgreSQL, Redis, BullMQ
- **Frontend**: Next.js 16.2.3 (App Router), React 19.2.4, TailwindCSS 4
- **Package Manager**: pnpm 9.12.3
- **Language**: TypeScript 5.6+

## Project Structure

```
GoalXI/
├── api/           # Main API service (port 3000)
├── engine/        # Match simulation engine
├── orchestrator/  # World clock + background job orchestrator
├── web/           # Next.js frontend (port 8000)
├── libs/database/ # Shared TypeORM entities
└── pnpm-workspace.yaml
```

## Development Commands

```bash
# Root - run all services in parallel
pnpm dev

# Build all packages
pnpm build
```

### API (api/)
```bash
cd api
pnpm start:dev          # Hot reload development
pnpm lint               # ESLint + Prettier
pnpm test               # Jest tests
pnpm test:cov           # With coverage
pnpm migration:up       # Run TypeORM migrations
pnpm seed:run           # Seed initial data
pnpm dev:seed           # Seed dev test data
```

### Engine (engine/)
```bash
cd engine
pnpm start:dev          # Hot reload development
pnpm lint               # ESLint + Prettier
pnpm test               # Jest tests
```

### Web (web/)
```bash
cd web
pnpm dev                # Next.js dev server on port 8000
pnpm build              # Production build
pnpm lint               # ESLint
pnpm test               # Playwright E2E tests
pnpm test:unit          # Jest unit tests
pnpm test:unit:cov      # Jest with coverage
```

**Never run `pnpm build` in `web/` while `pnpm dev` is running.** Both write to
`web/.next`, and the production build leaves the live dev server with an empty
route table: every URL — including `/en` — starts answering 404 from
`_not-found`, with no error in the terminal. Recovery: stop the dev server and
delete `web/.next`, or without restarting, `touch src/app/[locale]/page.tsx` and
wait for the recompile (the mtime bump makes dev rescan its route tree).

## Key Architecture Patterns

### Database Entities

All entities are in `libs/database/src/entities/` and extend `AbstractEntity` (id, createdAt, updatedAt). Import via `@goalxi/database`.

**Core entities**:
- `PlayerEntity` - Players with skills (physical, technical, mental, setPieces), potential, stamina, form
- `TeamEntity` - Teams with benchConfig for substitution management
- `MatchEntity` - Match status: scheduled → tactics_locked → in_progress → completed
- `MatchEventEntity` - Goals, cards, substitutions, VAR events

### Match Simulation Engine

The engine microservice runs match logic in `engine/src/engine/match.engine.ts`. Key concepts:
- **Position keys**: GK, CD/CDL/CDR, LB/RB/WBL/WBR, LW/RW/LM/RM, AM/CM/DM variants, CFL/CF/CFR
- **BenchConfig**: Maps bench positions to substitute player IDs
- **Event types**: goals, shots, corners, fouls, cards, substitutions, injuries, penalties, offside, free kicks
- **ConditionSystem**: Handles player stamina and fatigue during matches

### API-FE Communication

- **API base**: `http://127.0.0.1:3000/api/v1`
- **Frontend client**: `web/src/lib/api.ts` - Centralized fetch wrapper
- **Auth**: JWT stored in `localStorage.getItem('goalxi_token')`

**Key endpoints**:
- `PATCH /teams/:id/bench-config` - Update substitution configuration
- `POST /matches/:id/simulate` - Trigger match simulation
- `GET /matches/:id/events` - Live match events
- `POST /matches/:id/tactics` - Submit team tactics
- `GET /forum/categories` - List forum categories
- `GET /forum/categories/:slug/threads` - List threads in a category (supports `?sort=latest|hot`)
- `POST /forum/categories/:slug/threads` - Create thread (auth)
- `GET /forum/threads/:id` - Thread detail + first post body
- `POST /forum/threads/:id/posts` - Reply to thread (auth)
- `POST /forum/posts/:id/reactions` - Toggle like on post (auth)

### Forum Feature

Community forum lives at `api/src/api/forum/` and `web/src/app/forum/`. Entities in `libs/database/src/entities/forum/`:
- `ForumCategoryEntity` - Read-only seeded categories (announcements, general, tactics, transfer-market)
- `ForumThreadEntity` - Thread with title, body, replyCount, hotScore
- `ForumPostEntity` - Reply on a thread
- `ForumReactionEntity` - Like-only reactions (`type='like'`)

**MVP scope**: No category creation (seeded only), no edits (delete + repost), no Markdown, no view count, no moderator system. See `C:\Users\Administrator\.claude\plans\robust-exploring-meerkat.md` for the deferred P1+ work.

### Youth Academy (ACTIVE — RFC 0002)

> **Status: active development, gated behind `youth.enabled`.**
>
> Youth was frozen from RFC 0001 until 2026-11-17.
> `docs/rfcs/0002-youth-academy-reactivation.md` supersedes the old FROZEN
> notice and records decisions D1-D22; the design lives in
> `docs/design/youth-academy-blueprint.md` (v0.6) and the build order in
> `docs/design/youth-academy-dev-plan.md`.
>
> **Build status (2026-11-18)**: **M0 + M1 + M2 + M3 landed**, plus the
> `1789630000000-SplitYouthPlayers` refactor that moved youths out of
> `player` (2026-11-18) and the scouting rework (`1789650000000`) — migrations
> `1789500000000`…`1789650000000`, the `team_academy` /
> `youth_player` / `youth_training_log` / `youth_offer` / `youth_fixture_request` /
> `youth_promise` / `academy_hall_of_fame` entities, the `YOUTH_ENABLED` flag,
> the match-scope guard spec, the pure-function layers (`youth-academy.ts`,
> `youth-fog.ts`, `youth-meta.ts`), the `youth-settlement` worker (5th job of
> `weekly-settlement`), the `/academy` API + 4 UI pages mirroring the senior side
> (squad / squad dossier / matches / staff; the dashboard was removed on
> 2026-11-18 and `/academy` redirects to `/academy/squad`, and scouting lives on
> the scout card of `/academy/staff`), fog channels (training
> hits / full matches / observation points), the single youth-coach slot, the
> season rating rollover, the sell-on clause, scout calls and the weekly report
> mail are in the tree. **Promises, the hall of fame and the debut-day stamp
> were removed on 2026-11-23** (migration `1789690000000`); a promotion now only
> sends a `YOUTH_PROMOTED` inbox notice.
> Academy rows are **not** created on first visit any more: `POST
> /academy/found` opens the academy and seeds eleven 15-16 year-old starters of
> ordinary ability, so `GET /academy` returns `academy: null` until the manager
> presses the button. The academy also has a renamable `team_academy.name`
> (`PATCH /academy/name`; blank falls back to the club name).
>
> **Youth players live in their own table** (`youth_player`, int id, FK to
> `team_academy`, only for players whose club actually has an academy).
> They are **not** `player` rows any more: a youth has no fitness, form, PWI
> inputs, wage, contract or career stats, and most of his skills are fogged, so
> keeping him in `player` forced every query to carry columns that must never
> display. Intake candidates are `youth_player` rows with `academy_id = null`
> until signed. Promotion copies the row into `player` (same id) and deletes
> the youth row; ageing out at 19 deletes it. The legacy `player.is_youth` /
> `reveal_level` / `revealed_skills` columns still exist (senior code reads
> them) but **no code creates youth rows there**; a query that filters
> `is_youth = true` on `player` will always be empty.
> Remaining work is balance, visual polish and the flag rollout.
>
> **Scope** (D2/D17): only **player-owned** teams have an academy. BOT teams
> never draw youth, never train, never field a youth side. There is **no youth
> league and no youth cup** — each academy plays at most one match per week
> (booked against another player, matched from a pool, or against a training
> partner side). No youth league exists, so there is no league column on
> `youth_player` at all.
>
> **Rules that shape the code**:
> - **Zero youth wage, zero release fee** (D12, revised 2026-11-17): a youth
>   costs nothing per week and can be released for free. Cost lives in the
>   academy (operation + the youth coach), not on the roster.
> - **3 training slots, 1 youth coach** (D13/D21): only the 3 designated
>   players train each week, and only one youth coach can be hired.
> - **Random training item by match position** (D14): the position the player
>   actually played picks the trained skill from a weight table; the manager
>   picks the player, not the drill.
> - **Full training needs 90 minutes** (D15): `exposure = min(1, minutes / 90)`.
> - **No positional plasticity** (D16): the senior game has no position
>   familiarity, so youth has none either.
> - **No world injection** (D17): BOT rosters never change, so the pipeline
>   cannot lean on BOT supply.
> - **Fog is split, not binary** (2026-11-18, revised): the current level and
>   the ceiling are revealed independently (`YouthSkillFog.current` /
>   `.potential`, both 0/1; a legacy `known` or a `revealedSkills` entry maps
>   onto both). Training and full matches reveal the *current* level only —
>   watching a boy train says nothing about his ceiling — a video review
>   reveals a ceiling, and `revealSkill` sets both (graduation). The UI draws
>   every skill of the position on the senior bar: current only → solid bar;
>   ceiling only → pale bar at 25% opacity; both → pale ceiling bar behind the
>   solid bar; neither → an empty track with `?/?`. Never hide a row and never
>   use dashes — the grid must read like the senior `PlayerSkillGrid`. There is no `skillInterval`, no ±4/±2 band and no
>   `overallRange`; `AcademySkillDto = { key, current, potential }` leaves the
>   un-revealed half `null`, and levels are floored (`Math.floor`, 6.54 reads
>   as 6). `AcademyPlayerDto` no longer ships `overall` or `readiness` either —
>   PWI is built from half-hidden skills, so the roster shows `awareness`
>   instead. A scout call reveals four numbers — two current levels and two
>   ceilings, `revealedSkillCount: 4` — and the candidate's innate specialty
>   only surfaces half the time (`youth_player.specialty_revealed`, rolled in
>   `buildCandidateOnce`, forced true on signing and on the founding squad).
>   The scout reports through `ScoutPitchDialog` (typewriter, reject/accept)
>   on `/academy/staff`.
> - **Three academy staff, one of each, outside the senior cap** (D13/D23):
>   youth coach (training multiplier), youth scout (calls/week = level) and
>   youth analyst (`YOUTH_ANALYST`, 2026-11-23): weekly observation points =
>   1 + analyst level, frozen per week in `team_academy.obs_max` so a mid-week
>   hire/fire neither tops up nor claws back. Enum value + `analyst_staff_id` +
>   `obs_max` ship in migration `1789670000000`.
> - **Roster 16-20, intake only at 15-16, promotion from 17y 0d, purge at 19**
>   (D18/D19, revised 2026-11-23). An unpromoted youth who turns 19 is deleted
>   by the weekly `youth-settlement` tick and the club gets a `YOUTH_RETIRED`
>   inbox notice ("… has left the academy and retired from football"), sent
>   after the transaction commits. `POST /academy/players/:id/promote` rejects
>   anyone under 17.
> - **No promotion gate** (D6) and **direct promotion to the senior squad**
>   (D7): `is_youth=false` + `reveal_level=0` in one step, plus a
>   `YOUTH_PROMOTED` inbox notice (the debut tag was removed 2026-11-23).
> - **No trial camp** (D20) and **no mentor/stall mechanics** (D10).
> - **Facilities are gone** (2026-11-18): `team_academy.facility_level`,
>   `FACILITY_LEVEL_MULTIPLIER` and the facility stat card were deleted by
>   migration `1789640000000-RemoveAcademyFacility`. The axis duplicated the
>   youth coach — both multiplied the same weekly TP (coach Lv5 = 1.20 vs
>   facility Lv5 = 1.15), so the two upgrade buttons did the same thing.
>   Training speed is the coach's job alone:
>   `quality = academy x personality x coach`. Do not reintroduce a
>   knowledge/web layer silently.
> - **The senior scout inbox is gone** (2026-11-18): the whole `/scouts/*` API,
>   the `ScoutsModule`, the weekly scout cron and the senior-scout seed in
>   onboarding were deleted. There is no senior draw any more.
> - **Youth arrive through scout calls, not a timer** (2026-11-18): the academy
>   hires a `StaffRole.YOUTH_SCOUT` (`team_academy.scout_staff_id`, Lv1-3) and
>   `POST /academy/scouting/call` brings one candidate per level per week
>   (`scout_call_week` / `scout_calls_used`, lazily reset like `obs_week`).
>   Signing one candidate sets `recruit_week`, which closes the budget for the
>   rest of the week. Candidates are `youth_player` rows with
>   `academy_id = null`; the weekly `youth-settlement` tick deletes them
>   (`purgeCandidates`), so a candidate never survives its week. The automatic
>   intake (`generateIntake`, `YOUTH_INTAKE_SIZE`, `YOUTH_DRAW_CAP`) is gone;
>   a bumper year now means every call guarantees potential level ≥ 15 (`INTAKE_BOOM_MIN_POTENTIAL_LEVEL`).
>   Both academy roles cap at `ACADEMY_STAFF_MAX_LEVEL = StaffLevel.LEVEL_3`
>   (`staffs.service.ts`) and do **not** count against `MAX_STAFF_PER_TEAM`.
>
> Historical note: the pre-RFC-0002 pipeline (youth leagues, the weekly
> progression worker, the promotion gate) is documented further down. Do not
> resurrect it — RFC 0002 replaces it with the academy design above.

**Superseded 2026-11-18**: RFC 0001 first consolidated youth into `player` (migration `1722000000000`), but the academy build reversed that for *youth* rows — see `1789630000000-SplitYouthPlayers` and `youth_player` above. `player.is_youth` and `youth_league_id` remain as dead columns for senior code; do not write youth rows there.

**Pyramid bootstrap** (`orchestrator/src/bootstrap/`):
- `LeagueGenerator.generatePyramid()` runs first → 85 senior leagues (L1 + 4 L2 + 16 L3 + 64 L4).
- `TeamGenerator.generateAllTeams()` populates each senior league.
- `ScheduleGenerator.generateSeason1Schedule()` (WAVE A2) generates **senior fixtures only**. Every match it creates carries `youthLeagueId = null`; no code path emits a youth match.

  The `youth-structure.generator.ts` that used to create the 1:1 `youth_league` / `youth_team` rows was never registered in `BootstrapModule`, so it never ran. It has since been deleted along with the rest of the inert runtime surface. That means no youth rows exist, and the youth fixtures it was documented as feeding were never generated in the first place.

**Youth coach model** — *removed in the YOUTH_COACH-removal batch, restored by RFC 0002 D5*: the `StaffRole.YOUTH_COACH` enum member, the
`applyYouthCoachCategoryTraining` helper, and the youth-coach branches in
`staffs.service.ts` were removed in the YOUTH_COACH-removal batch. The
Postgres enum value was dropped by migration `1724000000000`. The
The `youth-progression-settlement` worker itself has been removed: it
ticked every Thursday but had no `is_youth` rows to act on. The pure
functions it called remain in
`libs/database/src/services/youth-progression.ts`.
Re-introducing the role requires restoring the enum value, the training
helper, and the validation/assignment branches together; don't peel them
back apart. **State after M2 (2026-11-17)**: all three pieces are wired.
Migration `1789550000000-RestoreYouthCoachRole` re-added the enum value,
`coach-player-assignment.getTrainingCategoryForRole` returns `null` for the
role (the youth coach multiplies the whole academy, it is not assigned to
an individual), `staffs.service.hire`'s existing "role already filled" check
enforces one youth coach per club (D13), and `team_academy.coach_staff_id`
is set by `POST /academy/coach` / cleared by `DELETE /academy/coach`. The
settlement tick reads that coach's level into `computeYouthQuality`
(`coach = 1 + 0.04 × level`).

**Promotion gate** — *abolished (RFC 0002 D6)*:
- `PROMOTION_REVEAL_THRESHOLD = 0.5` stays in
  `libs/database/src/constants/youth-keys.constants.ts` only as fog
  documentation; nothing reads it as a gate any more.
- `POST /academy/players/:id/promote` flips `is_youth=false` and
  `reveal_level=0` in one transaction (D7: direct promotion to the senior
  squad, no trial loan, no reveal requirement). The readiness score is
  advisory UI copy only.
- Keep `revealLevel` in sync with `revealedSkills.length` when the fog
  processor runs; the gate no longer depends on it.

**Release endpoint** — *restored by RFC 0002 (D12)*:
- `POST /academy/players/:id/release` removes a youth row at **zero cost**:
  youth wage and release fee are both 0, so there is no compensation, no
  refund and no negotiation to compute.
- The generic `DELETE /players/:id` remains admin-only for hard deletes.

**Down-migration gotcha** (WAVE B3):
- `1722000000000-UnifyYouthIntoPlayer.down()` originally selected `p."joined_at"` from the unified `player` table. That column was already dropped by migration `1721000000000` (ReplaceBirthdayWithCreatedDay), so a real rollback would 5xx. The down() now backfills `joined_at` with `p."created_at"`. There is a static-tripwire spec at `1722000000000-UnifyYouthIntoPlayer.spec.ts` that fails if the bad reference reappears.

**Foreign-key typing** (2026-11 academy build):
- `player.id` is an **incrementing INTEGER**
  (see PrimaryGeneratedColumn('increment', { type: 'int' }) in
  `libs/database/src/entities/player.entity.ts`), while `team.id` / `staff.id`
  are uuid. A new table that references `player` must declare its column as
  `integer`; typing it `uuid` compiles, unit-tests stay green, and then fails
  at `CREATE TABLE` with `foreign key constraint ... cannot be implemented`.
  This bit `youth_training_log` and `youth_offer` in M0 and was only caught by
  running the migration against a real Postgres.
- `libs/database` entities are **not** matched by the api boot-time glob
  (`__dirname + '/../**/*.entity{.ts,.js}'`), so a new one must be added to
  **both** `api/src/database/data-source.ts` and
  `api/src/database/typeorm-config.service.ts` `entities` arrays.
- **A `libs/database` change needs a re-emit *and* an api restart.** The api
  process loads `@goalxi/database` from `libs/database/dist`, and
  `pnpm start:dev` only watches `api/src`, so a running server keeps the old
  module: after adding an export in `libs/database/src` and re-running
  `npx tsc`, `tsc --noEmit` passes while the live API throws
  `(0 , _database.foo) is not a function` on the first call. Run `npx tsc` in
  `libs/database` (it writes `dist/`), then touch any `api/src` file so the
  watcher restarts — a restart is the only thing that reloads the module.
- A service can only inject a repository its **own** module registered in
  `TypeOrmModule.forFeature([...])` — no module here re-exports
  `TypeOrmModule`, so a repository is never visible across module boundaries.
  `api/src/dependency-wiring.guard.spec.ts` cross-checks every
  `@InjectRepository(X)` against the owning module's `forFeature` list. This
  is the failure that slipped through M3: `AcademyReportService` injected
  `UserEntity` while `AcademyModule` registered nine other entities, so the
  whole API refused to boot with `Nest can't resolve dependencies ...
  UserEntityRepository`.

**Tactical dimensions** (WAVE B4):
- `YouthTacticsEditor` (`web/src/components/youth/YouthTacticsEditor.tsx`) drives `tempo` / `pitchWidth` / `defensiveLine` from user-controlled state via the `TacticalDimensionRow` toggle-row component. Initialized from `initialTactics` when present; falls back to `balanced` / `balanced` / `mid`. i18n keys live under `youth.matches.editor.{tempo,pitchWidth,defensiveLine}` in `web/messages/{en,zh}.json`.

**Where to look** when changing anything in this subsystem:
- `libs/database/src/constants/youth-keys.constants.ts` — `PROMOTION_REVEAL_THRESHOLD`, `YOUTH_PROMOTION_*`.
- `libs/database/src/services/youth-progression.ts` — pure functions: `applyWeeklyGrowth`, `pickNextRevealSkills`. **No production caller any more**; kept so the subsystem can be restored without rewriting the maths.
- `api/src/api/academy/academy.service.ts` (`promote`) — the youth row becomes a senior `player` row here (same id, `potentialRevealed = true`, sell-on clause stamped), then the youth row is deleted. Candidates are `youth_player` rows with `academy_id = null`; signing sets the academy id.
- `libs/database/src/entities/youth-player.entity.ts` — the youth roster row: `academyId` (nullable only for intake candidates), `currentSkills` / `potentialSkills`, `potentialAbility`, `youthFog`, `potentialRevealed`, `createdDay`, no wage/stamina/form/career stats.
- `libs/database/src/entities/team-academy.entity.ts` — academy level (★1-5), renamable `name`, the single `youthCoachStaffId`, and the 3 slot ids; one row per player-owned team (D2). Facilities were removed in 2026-11-18 — do not add a second training multiplier.
- `libs/database/src/services/youth-academy.ts` — pure model: `youthAgeFactor`, `trainingWeightsForPosition`, `rollTrainingSkill`, `computeYouthTp` / `computeYouthTpCeiling` (the 0.95× cap), `simulateYouthMatch`, `youthReadiness`. No I/O.
- `libs/database/src/services/youth-fog.ts` — the fog model, **split since 2026-11-18**: every skill carries `current` and `potential` flags (each 0/1) plus `hits`. `normalizeYouthFog` maps a legacy `known` or a `revealedSkills` entry onto **both** sides; `applyTrainingFog` (3 hits) and `applyFullMatchFog` (every 3 full matches, mental pair) reveal the current side only; the video review in `observe` reveals a ceiling (`revealPotential`); `revealSkill` sets both (graduation). `fogCurrentKnown` / `fogPotentialKnown` test one side, `fogKnown` means either. `youth_fog` is the source of truth; `revealedSkills` / `revealLevel` are derived from it.
- `orchestrator/src/processors/youth.processor.ts` — `youth-settlement` Thursday tick: settles fixtures → reads each player's minutes → `exposure` → converts TP into skill points → writes `youth_training_log` → advances fog → retires unpromoted 19-year-olds (inbox notice after commit).
- Queue wiring (boot-critical): `youth-settlement` is registered **twice** — `SchedulerModule` (producer side, because `WeeklySettlementService` injects the queue) and `YouthModule` (consumer side, because the `@Processor` lives there). `BullModule.registerQueue` providers do not cross module boundaries, so dropping either half fails at boot with `Nest can't resolve dependencies ... BullQueue_youth-settlement`. `orchestrator/src/scheduler/scheduler-module-wiring.spec.ts` cross-checks every `@InjectQueue` against `registerQueue` so the pair cannot drift.
- `api/src/api/match/match-completion.service.ts` (`countAcademyStarts`) — every senior appearance by an `academy_product` player bumps his academy's `season_starter_apps`. (The debut-day stamp and its fan bump were removed 2026-11-23.)
- `libs/database/src/services/youth-meta.ts` — M3 pure model: `evaluateAcademyRating` (±1 star per season, points clamped 100-500), `rollIntakeBoom` / `intakeBoomSize`, `sellOnCut` / `sellOnExpirySeason`, `promisePercent`, `buildAcademyWeeklyReport`.
- `orchestrator/src/services/academy-season.service.ts` — season rollover cron (`@CronLocked`, Monday 10:00 UTC): recomputes the rating from `season_promotions` / `season_starter_apps` / `season_youth_wins` (promises and breaches removed 2026-11-23), resets the counters, rolls the bumper-intake flag. Idempotent through `last_rolled_season`.
- `api/src/api/academy/academy-report.service.ts` — Saturday weekly report mail (`academy-report:{teamId}:{season}-{week}` dedupe key); skips clubs with nothing to report and BOT clubs (no user).
- `orchestrator/src/processors/transfer.processor.ts` — settles the sell-on clause before the player changes hands (seller pays, clause club receives, two ledger rows) and backfills the hall-of-fame appearance/goal counters.
- `api/src/api/academy/` — `/academy/*` controller: overview + `found` + `rename`,
  roster, slots, fixtures, `scouting` (call / sign / discard), `staff` (coach +
  scout hire / fire), observe, promote (sends `YOUTH_PROMOTED`), release.
- `web/src/app/[locale]/academy/` — four routes mirroring the senior side:
  `squad/`, `squad/[id]/` (dossier), `matches/`, plus `staff/`; the dashboard is
  gone (2026-11-18) and `page.tsx` is a server-component redirect to `squad/`.
  Scouting lives on the staff page: the scout card's phone button calls the scout
  (`scouting/` is a redirect to `staff/`) and the new candidate opens in
  `ScoutPitchDialog`, the typewriter pitch with accept / reject. There is no
  candidate list — the dialog is the only surface, so a pending candidate is
  re-opened on load. Legacy
  `/academy/players/[id]` and `/academy/fixtures` are redirects too.
  `AcademyFound.tsx` holds the founding card every academy page renders before
  `POST /academy/found`.
  `web/src/components/academy/AcademyUi.tsx` holds the shared cards,
  `AcademyFog.tsx` the four-state fog skill grid (`FogSkillBar` /
  `FogSkillRow` / `FogLegend` / `AcademySkillGrid`, grouped like the senior
  `PlayerSkillGrid`) and `AcademyPlayerList.tsx` the squad rows. The layout
  skeleton is copied from `teams/squad` on purpose rather than shared.

**Historical pitfalls from the frozen era** — the maths and columns still
exist, but each item is resolved or moot under RFC 0002. Do not re-fix them.

- **The team-less youth hole is closed by construction.** RFC 0002 D2 says
  only player-owned teams have an academy, and signing always stamps
  `academy_id`, so a team-less youth row cannot exist. Intake candidates are
  the only rows with `academy_id = null`, and they are not roster members.
  If an attached row loses its academy, treat it as data corruption.
- **`matchMinutes` is no longer a youth growth input.** The academy exposure
  signal comes from the rows of `youth_training_log` for that week, not from
  the lifetime counter, so the bot-team reset asymmetry no longer affects
  growth. Leave the senior reset untouched.
- **`applyWeeklyGrowth` has no age curve and is not the academy model.** RFC
  0002 D9 uses `youthAgeFactor` (14→0.70 … 19→0.75) with a **0.95× cap**
  against the same-age senior TP. The legacy function stays in
  `libs/database/src/services/youth-progression.ts` for reference only.
- **Youth retirement does not exist; ageing out does.** Under D19 a player is
  purged from the academy at 19 (revised 2026-11-23, was 17), bounding tenure to 3-4 seasons, so the
  unbounded-growth class cannot occur.

### Onboarding pipeline (manager register → claim a BOT team)

Replaces the old `POST /teams/:id/apply` flow which was `@Public()` and took a `userId` in the body — a deliberate "any caller can gift a BOT to any user" hole. The new pipeline is auth-gated, asynchronous, and uses the JWT identity to decide ownership.

**State machine** (in `UserEntity.onboardingStatus`):

```
TEAMLESS ──(api enqueues job)──▶ PROCESSING ──(worker claims)──▶ ACTIVE
   ▲                                                                  │
   └──────────── (admin reset / team hard-deleted) ──────────────────┘
```

- `TEAMLESS` is the default for every freshly-registered user.
- `PROCESSING` is the "work in flight" signal the polling UI relies on; it is **not** a default state.
- `ACTIVE` means the user owns a non-BOT team row.

**Allocation policy** (`PHASE1_FILL_THRESHOLD = 0.5` in `libs/database/src/services/onboarding-assigner.ts`):

1. **Phase 1** — among leagues with a player ratio below 50%, pick the one with the lowest ratio. Tie-break by tier ASC + tierDivision ASC. Within the chosen league, claim the **lowest-ELO** BOT, tie-break by createdAt ASC.
2. **Phase 2** — once every league is past 50%, fall back to round-robin: pick the league with the most remaining BOTs (most capacity), claim the lowest-ELO BOT inside it.
3. **No BOT is re-created** to backfill a claimed slot. The design is "BOTs retire as players arrive" — `league.maxTeams` is informational only and the live `team` count for a league will gradually shrink.

**Pipeline**:

| Step | Where | What |
|---|---|---|
| Register | `api/src/api/auth/auth.service.ts` → `register()` | Creates user, queues verification email, enqueues `assign-team` BullMQ job, returns immediately with `status: 'teamless'` |
| Poll | `GET /onboarding/state` (auth) | Returns `{ status, hasTeam, team }` — frontend polls this on every navigation |
| Retry | `POST /onboarding/claim` (auth) | Manually re-enqueues the job if user is stuck in PROCESSING |
| Worker | `orchestrator/src/processors/onboarding.processor.ts` | Consumes the job, calls `OnboardingAssigner.claim` (transactional claim + status flip). The old scout-seed step was removed with the `/scouts/*` API. |

**Where to look** when changing anything in this subsystem:

- `libs/database/src/services/onboarding-assigner.ts` — pure assigner (`claim`, `markProcessing`, error types). Shared by API read-side and orchestrator write-side.
- `libs/database/src/services/senior-scout-generator.ts` — pure scout seed (`generateSeniorScoutCandidate`, `seedSeniorScoutCandidate`). **No caller any more** (the `/scouts/*` API and onboarding seed were removed 2026-11-18); kept only so the table helper is not lost.
- `api/src/api/onboarding/onboarding.service.ts` — read-side (`getOnboardingState`) and enqueue helper (`enqueueAssignTeam`).
- `api/src/api/onboarding/onboarding.controller.ts` — `GET /onboarding/state` + `POST /onboarding/claim`.
- `api/src/api/auth/auth.service.ts` (`register`) — single source of the "register → enqueue" handoff.
- `api/src/constants/job.constant.ts` — `QueueName.ONBOARDING = 'onboarding-assignment'` and `QueuePrefix.ONBOARDING = 'onboarding'`.
- `orchestrator/src/processors/onboarding.processor.ts` — worker; classifies errors (`OnboardingNoBotAvailableError` → `UnrecoverableError`, `OnboardingClaimRaceError` → retry).
- `orchestrator/src/onboarding.module.ts` — wires the queue to the processor.
- `web/src/app/[locale]/onboarding/select/page.tsx` — the loading screen the user sits on while the worker runs.
- `web/src/contexts/AuthContext.tsx` — reads `/onboarding/state` on every navigation; if `hasTeam=false`, bounces the user to `/onboarding/select`.

**Idempotency**:

- The assigner is idempotent: if the user already owns a non-BOT team, `claim` returns the existing team with `reused: true` and does NOT touch any row. This is what makes the manual retry endpoint safe.
- The BullMQ jobId is `assign-team:${userId}`. A re-enqueue while a job is already in flight is a no-op (see `OnboardingService.enqueueAssignTeam`'s `getJob` dedup check).
- The user's `markProcessing` UPDATE is filtered to `onboardingStatus != 'active'`, so a worker that picks up a job for an already-ACTIVE user (e.g. a job from a manual retry) does NOT bounce them back to PROCESSING.

**Concurrency**:

- The whole claim runs inside a `dataSource.transaction` and the BOT pick uses `pessimistic_write`. Two concurrent registrations cannot both pass the `isBot=true` check; the second waits for the first to commit, then sees `userId !== null` and throws `OnboardingClaimRaceError`, which BullMQ retries with `attempts: 3, backoff: { type: 'exponential', delay: 1500 }`.

## Player-facing help: no engine internals

When building any **player-facing** content (the in-app help assistant, FAQ entries, tutorial copy, support responses, marketing copy), **never reveal engine internals** like position-weight coefficients, PWI formula details, injury-penalty coefficients, or specialty multipliers. Players only need to know "which skills are key/important" — not the specific weights.

**Drop from player-facing copy**:
- Per-position weight numbers (e.g. `pace: 16, dribbling: 12` from the LW weight matrix)
- The full PWI formula `(weightedSum / 30) ^ 2.2 × 100 × potentialFactor × formFactor`
- The GK save formula `reflexes×4 + handling×2.5 + ...`
- Lane-weight percentages (`64% on the left lane`)
- Exact skill thresholds (`≥ 14`, `≥ 12`)
- Specialty tier multipliers (`+15-25%`, `+8-15%`, `+3-8%`)
- Injury-penalty coefficients (`0.95`, `0`)
- Specific overall-number ranges for tiers (`5-6 档 overall`)

**Keep in player-facing copy**:
- Skill / potential tier label names (the 0–20 `SKILL_TIERS` labels, e.g. 顶尖 / Apex) — potential uses the same scale since 2026-11-23; the old LOW / REGULAR / HIGH_PRO / ELITE / LEGEND badges are gone
- Relative qualitative comparisons ("WBL 比 LB 进攻属性高很多")
- Priority labels (极重要 / 重要 / 次要 / 辅助)
- Position names + role descriptions
- Formation codes (`4-3-3`, `3-5-2` — player-facing knowledge)
- Practical gameplay tips (qualitative)
- Game pacing (e.g. "1-2 game days for the first bid")
- **Game-mechanics numbers** that a player can observe by playing — match-type EXP multipliers (`5x` national team, `1x` league, `0.1x` friendly, `0` tournament), level cap (`max 20`), the 5-tier color band labels, etc. The line: if reading engine source is required to know it, it's an internal; if the player can verify it by playing, it's a game fact and can be exposed.

**What is NOT a game-mechanics number** (still off-limits even if asked):
- PWI formula internals (e.g. the `2.2` exponent, the `1.0-2.5×` potentialFactor range)
- Position-weight coefficients (e.g. `LW left/attack = pace:16, dribbling:12`)
- Lane-weight percentages (e.g. `64% on the left lane`)
- Injury-penalty coefficients (`0.95` minor, `0` severe)
- Specialty tier multipliers (`+15-25%` GOLD, etc.)
- Any explicit weighted-sum formula or sigmoid curve in player-facing copy

**Where it applies**:
- `web/src/data/help/*.json` — the help KB (zh + en per module)
- Any future in-app help assistant
- Forum announcements, support replies, marketing copy

**Anchor**: `web/src/data/help/faq.zh.json` + `faq.en.json` — v3 player module (21 entries). v1 leaked the full engine weight matrix, v2 added the `noInternalNumbers: true` schema flag, v3 added the `noSilentOmission: true` flag (see next section). Loader can lint both flags at runtime.

## Player-facing help: no silent omission

When writing any **comparison** or **priority** entry in the help KB, **cover all relevant skills completely** — never silently drop a skill. If a skill is "low impact" for the position, say so explicitly; don't just skip it.

Concretely:
- **Outfield positions** must list all **10** outfield skills (pace, strength, finishing, passing, dribbling, defending, positioning, composure, freeKicks, penalties) — each one either at a tier or in the "almost no impact" bucket with a one-line reason
- **GK** must list all **9** GK skills (reflexes, handling, aerial, pace, strength, positioning, composure, freeKicks, penalties) — same rule
- A comparison entry that covers only "the ones that differ" and skips the rest is **broken** even if the differences are correct — players reading it can't tell whether the missing skills are "equal" or "irrelevant"
- For the "almost no impact" tier, the one-line reason is mandatory (e.g. "W doesn't need positioning" vs "freeKicks are position-independent" — both are "low" but for different reasons)

The KB schema carries a top-level `noSilentOmission: true` flag so the loader / runtime can lint that every comparison/priority entry explicitly accounts for all 10/9 skills.

## Code Style

- TypeScript strict mode
- ESLint + Prettier for formatting
- Jest for testing
- Conventional commits (commitlint configured)

### Game opening / pre-open (2026-11-23)

- `pnpm init:run --init-date=YYYY-MM-DD` takes the **opening Monday** (season 1
  week 1, 00:00 UTC = 08:00 Beijing) and rejects any other weekday. It may be
  in the future. `computeSeasonWeekOneMonday` now returns a Monday init date
  unchanged (it used to push +7, which put fixture week 1 one week after the
  clock's week 1).
- Before the opening, `currentSeasonWeek` clamps to S1 W1 (never week 0 or
  negative) and `isBeforeGameStart(now, gameStart)` is true. Every weekly
  settlement cron returns early while it holds (weekly settlement, construction
  catch-up, roster lock, finance, senior decline, season transitions, league
  awards, academy rollover, academy report). Match / cup crons need no guard —
  nothing is due before the opening. The auction cron is deliberately NOT
  guarded so pre-open transfers settle.
- Pre-open features: sign-up and claiming, squads and league groups, tactics,
  academy founding (and scouting/observation, keyed to S1 W1), transfers.
- `GET /game/current` adds `started` + `startsAt`; the header shows a countdown
  in the user's timezone and reloads the page at the opening.

