import { EntityManager } from "typeorm";
import {
  FanEntity,
  FinanceEntity,
  LeagueStandingEntity,
  PlayerEntity,
  StaffEntity,
  StadiumEntity,
  TeamEntity,
} from "../index";
import { getRandomNameByNationality } from "../constants/name-database";
import { currentGameDay } from "../utils/game-clock";
import { GAME_SETTINGS } from "../constants/game.constants";
import { calculatePlayerWageFromSkills } from "../constants/finance.constants";
import { SCOUT_POSITION_SKILL_IMPACT } from "../constants/scout-config";
import { rollSpecialty } from "./specialty-generator";
import {
  calculatePotentialAbility,
  derivePotentialLevel,
} from "./potential";
import { MORALE_NEUTRAL } from "./morale-calculator";
import { calculateRosterPower } from "./team-power-calculator";
import type { Uuid } from "../types/common.type";

// ============================================================
// Constants — single source of truth for "what a team looks
// like" across every entry point (bootstrap, onboarding,
// scheduler, dev seed).
// ============================================================

/**
 * Total squad size for every freshly generated team. 2 GK + 14
 * outfield. Lifted out of the previous bot-only (16) and
 * manager-only (18) split — the user explicitly wants a single
 * roster shape so a manager's first squad and the BOT they
 * eventually replace look identical in size and position layout.
 */
export const TEAM_SQUAD_SIZE = 16;
export const TEAM_GK_COUNT = 2;
export const TEAM_OUTFIELD_COUNT = 14;

/**
 * Position distribution for the 16-player squad. Two strikers
 * (CF×2) and four central mids (CM×4) keep the squad
 * tactically flexible — most 4-4-2 / 4-2-3-1 / 3-5-2 shapes
 * line up against this without scrambling the bench.
 */
export const TEAM_POSITION_DISTRIBUTION: Record<string, number> = {
  GK: 2,
  // Squad-distribution key: was 'CD' (legacy 1-slot centre-defender),
  // renamed to the 3-slot centre-back key. `attribute-calculator`'s
  // `SLOT_KEY_NORMALIZER` already folded `CD` to `CB`, so this is a
  // pure source-cleanup that drops a normalisation hop at runtime.
  CB: 2,
  LB: 1,
  RB: 1,
  CM: 4,
  // `DM` and `AM` are now the 3-slot centre keys (renamed from the
  // 1-slot names in commit 2). The squad weight (1 each) is the
  // squad share, not a per-slot weight — generator still picks one
  // player per slot from the available `positionArchetype` table.
  DM: 1,
  AM: 1,
  LW: 1,
  RW: 1,
  CF: 2,
};

/**
 * OVR range for any newly generated team — both bot and
 * manager. 25-40 OVR = "rookie to amateur" tier; deliberately
 * weak so player growth feels meaningful over the first few
 * seasons, and so the top-tier BOT pyramid isn't an immediate
 * buzzsaw for L4 managers climbing the ladder.
 *
 * Per-player target OVR is `randomInt(min, max)` and the skill
 * generator derives a skillBase from that, so the realized OVR
 * lands within ±2 of the target (controlled by the position
 * template's primary/secondary/tertiary boost pattern).
 */
export const DEFAULT_OVR_MIN = 25;
export const DEFAULT_OVR_MAX = 40;

/**
 * Hard ceiling on player-facing potential level (0-20 scale) for any freshly
 * generated starter squad player. Keeps 15-20 tier prospects exclusive to
 * scouting, youth academy, and the transfer market, preventing reroll farming.
 */
export const STARTER_POTENTIAL_LEVEL_CAP = 14;

/**
 * Guaranteed number of young cornerstone prospects (age 18-20, potential level
 * 13-14) in every standard 16-player starter squad, distributed across lines.
 */
export const STARTER_CORE_PROSPECT_COUNT = 3;

/**
 * Archetype tier for each slot in a starter squad.
 *
 * A standard 16-player squad is built with a deliberate age/potential pyramid:
 *   - 3 CORE_PROSPECT (18-20yo, pot 13-14, dev 48-58%) — guaranteed cornerstones
 *   - 3 PROSPECT      (18-20yo, pot 11-13, dev 50-60%) — fills the 6 coach slots
 *   - 6 PRIME         (22-25yo, pot 10-12, dev 68-80%) — serviceable starters
 *   - 4 VETERAN       (26-29yo, pot  9-11, dev 85-95%) — immediate impact, near cap
 */
export type StarterSquadRole =
  | "CORE_PROSPECT"
  | "PROSPECT"
  | "PRIME"
  | "VETERAN";

interface StarterRoleConfig {
  readonly ageRange: readonly [number, number];
  readonly potentialWeights: ReadonlyArray<readonly [number, number]>;
  readonly minPotentialLevel: number;
  readonly maxPotentialLevel: number;
  readonly devRatioRange: readonly [number, number];
  readonly minPrimaryHeadroom: number;
}

const STARTER_ROLE_CONFIG: Record<StarterSquadRole, StarterRoleConfig> = {
  CORE_PROSPECT: {
    ageRange: [18, 20],
    potentialWeights: [
      [13, 50],
      [14, 50],
    ],
    minPotentialLevel: 13,
    maxPotentialLevel: STARTER_POTENTIAL_LEVEL_CAP,
    devRatioRange: [0.48, 0.58],
    minPrimaryHeadroom: 3.5,
  },
  PROSPECT: {
    ageRange: [18, 20],
    potentialWeights: [
      [11, 30],
      [12, 45],
      [13, 25],
    ],
    minPotentialLevel: 11,
    maxPotentialLevel: STARTER_POTENTIAL_LEVEL_CAP,
    devRatioRange: [0.5, 0.6],
    minPrimaryHeadroom: 3.0,
  },
  PRIME: {
    ageRange: [22, 25],
    potentialWeights: [
      [10, 25],
      [11, 45],
      [12, 25],
      [13, 5],
    ],
    minPotentialLevel: 9,
    maxPotentialLevel: STARTER_POTENTIAL_LEVEL_CAP,
    devRatioRange: [0.68, 0.8],
    minPrimaryHeadroom: 0,
  },
  VETERAN: {
    ageRange: [26, 29],
    potentialWeights: [
      [9, 30],
      [10, 45],
      [11, 25],
    ],
    minPotentialLevel: 8,
    maxPotentialLevel: 12,
    devRatioRange: [0.85, 0.95],
    minPrimaryHeadroom: 0,
  },
};

const STARTER_SKILL_POTENTIAL_MAX = 16;

/**
 * Age band (inclusive) for a freshly generated player. 18..30
 * covers raw rookies through prime-age pros — exactly the kind
 * of squad a bottom-tier club can realistically assemble on
 * day 1. Anything older is intentionally excluded so the new
 * manager has meaningful "youth → prime → veteran" growth
 * runway over the first few seasons.
 */
export const DEFAULT_PLAYER_AGE_MIN = 18;
export const DEFAULT_PLAYER_AGE_MAX = 30;

/**
 * Starting balances. BOT clubs are not financial subjects: the weekly
 * scheduler skips them, player wages are skipped, and they cannot list
 * players on the auction house. Their finance row exists only for the
 * `team.finance` relation/read compatibility, so its balance is zero.
 *
 * Managers get a 500k cushion — enough to cover 2-3 weeks of senior wages
 * plus stadium upkeep so the first matchday isn't a "sell someone to make
 * payroll" emergency, but tight enough that reckless spending bites.
 */
export const BOT_STARTING_BALANCE = 0;
export const MANAGER_STARTING_BALANCE = 500_000;

/**
 * Starting fan base. Bots seed 5k — enough to register on the
 * sponsor baseline but not so much that an L1 BOT looks like a
 * major club. Managers seed 10k so a freshly-claimed team's
 * first week of sponsorship and ticket revenue is non-zero
 * (the formulas scale off `totalFans` and a 0-fan start means
 * W1 income is 0 across the board).
 */
export const BOT_STARTING_FANS = 5_000;
export const MANAGER_STARTING_FANS = 10_000;

/**
 * Starting stadium capacity. 10k seats for both — a small but
 * serviceable stadium that lets the new club host a couple of
 * home fixtures without being immediately outgrown. The
 * stadium-construction system lets the owner expand it later.
 */
export const DEFAULT_STADIUM_CAPACITY = 10_000;

/**
 * Default club name used when the registration form is
 * submitted without a `teamName` (or with whitespace only).
 * Pure safety net for tests and headless scripted flows — the
 * frontend register form makes the field required, so this
 * string should never surface for a real manager.
 */
export const DEFAULT_TEAM_NAME = "New Club";

/**
 * Default nationality fallback when a team has no `nationality`
 * set (e.g. the BOT slot in L1 was generated without one).
 * Falls back to CN — matches the same fallback in
 * `ScoutsService` and `TeamService.create`.
 */
const DEFAULT_TEAM_NATIONALITY = "CN";

/**
 * Default bot level for newly created BOT teams. Mirrors the
 * previous bootstrap + scheduler default. Manager-owned teams
 * ignore this and write `5` so any future read doesn't see a
 * stale BOT-era value.
 */
const DEFAULT_BOT_LEVEL = 5;

/**
 * Default season number stamped onto a freshly inserted
 * `league_standing` row. Season 1 = the first season the
 * database ever ran. Bumped by the season-end scheduler
 * post-game.
 */
const DEFAULT_STANDING_SEASON = 1;

// ============================================================
// Public types
// ============================================================

/**
 * Params for `createTeam`. Designed to be the single canonical
 * "make a team" call. The behavioural differences between
 * bootstrap (fresh insert, isBot) and onboarding (existing
 * teamId, ownership flip) are expressed entirely as field
 * values, not separate code paths.
 */
export interface CreateTeamParams {
  /** League id the team belongs to. Required so we can stamp
   *  `leagueId` (insert) and create a `league_standing` row.
   *  We take the id rather than the full `LeagueEntity` so
   *  callers that already have the id in hand
   *  (`OnboardingAssigner` reads it off the picked team) don't
   *  need a second round-trip. */
  leagueId: number;
  /** Club name. Always written; for onboarding this is the
   *  user-supplied name (or `DEFAULT_TEAM_NAME`). */
  name: string;
  /** ISO 3166-1 alpha-2 country code. Falls back to
   *  `DEFAULT_TEAM_NATIONALITY` when missing. */
  nationality: string;
  /** ISO 3166-1 alpha-2 country code (defaults to `nationality` / `'CN'`). */
  country?: string;
  /** Province / region within the club's country (optional). */
  province?: string | null;
  /** Club bio / description supplied at registration (optional). */
  bio?: string | null;
  /** `true` for a BOT team, `false` for a manager-owned team.
   *  Drives: `isBot` flag, `botLevel`, starting balance,
   *  starting fans. */
  isBot: boolean;
  /** The owning user id. For BOT teams this is `null` — bot
   *  teams are not owned by anyone (the design pre-init had
   *  a fake `bot_manager` user as the owner, which we dropped
   *  because bot teams shouldn't have a user account behind
   *  them). For manager-owned teams (onboarding claim,
   *  scheduler spawn, `seed-main.ts`) this is the manager's
   *  user id. Nullable so the entity's `userId: string | null`
   *  contract is honoured. */
  userId: string | null;
  /**
   * When set, update the existing team row instead of
   * inserting. Used by onboarding so the `team.id` is
   * preserved (match_event, match, league_standing, … all
   * FK to `team.id` and a fresh UUID would orphan every
   * historical reference). The row's `id`, `leagueId`,
   * `shortCode`, jersey colors, and `deletedAt` are
   * intentionally not touched.
   */
  existingTeamId?: number;
  /** Bot strength (1-10). Only written when `isBot: true`.
   *  Defaults to `DEFAULT_BOT_LEVEL`. */
  botLevel?: number;
  /** OVR range override. Defaults to
   *  `DEFAULT_OVR_MIN`..`DEFAULT_OVR_MAX` (25-40). */
  ovrMin?: number;
  ovrMax?: number;
  /** Season number for the new `league_standing` row.
   *  Defaults to 1. */
  season?: number;
  /** Optional short code (5-char). If omitted, the entity
   *  default applies. The caller (e.g. `seed-main.ts`)
   *  generates one ahead of time when uniqueness matters. */
  shortCode?: string;
}

export interface CreatedTeam {
  team: TeamEntity;
  players: PlayerEntity[];
  staff: StaffEntity[];
}

// ============================================================
// Public entry point
// ============================================================

/**
 * The single canonical "make a team" function. Used by:
 *
 *   1. `TeamGenerator` in `bootstrap/team-generator.ts` to
 *      populate the 85+ BOT pyramid at game init.
 *   2. `OnboardingAssigner.claim` to convert a BOT into a
 *      manager-owned team (passes `existingTeamId`).
 *   3. `TeamGeneratorService.createTeam` in the scheduler
 *      (reserved for future use — currently no live caller).
 *   4. `seed-main.ts` for dev / test users.
 *
 * All callers pass the same shape; the only thing that varies
 * is `isBot` and (for onboarding) `existingTeamId`. Inside
 * this function:
 *
 *   - team row is upserted (insert or update, preserving
 *     `team.id` in the update case);
 *   - every manager-controlled child is wiped (soft-delete
 *     for players so `match_event` FKs stay valid; hard
 *     delete for the rest);
 *   - 16 players are generated (2 GK + 14 outfield, positions
 *     per `TEAM_POSITION_DISTRIBUTION`), each with a v2
 *     `coreSpecialty` / `coreSpecialtyTier` (5/15/30/50
 *     distribution, position-agnostic);
 *   - no default staff rows (the manager hires coaches);
 *   - finance / fan / stadium rows (starting values differ
 *     for BOT vs manager);
 *   - a `league_standing` row (season 1, position 0).
 *
 * All writes go through the supplied `EntityManager` so the
 * whole sequence rides inside the caller's transaction
 * (bootstrap calls this in a loop without an explicit
 * transaction; onboarding wraps it in a `dataSource.transaction`
 * to keep pick + claim + regenerate atomic).
 */
export async function createTeam(
  manager: EntityManager,
  params: CreateTeamParams,
): Promise<CreatedTeam> {
  const ovrMin = params.ovrMin ?? DEFAULT_OVR_MIN;
  const ovrMax = params.ovrMax ?? DEFAULT_OVR_MAX;

  // 1. Upsert team row.
  const team = await upsertTeam(manager, params);

  // 2. Wipe every manager-controlled child only when reclaiming an
  //    existing team (`existingTeamId`). A freshly inserted team has
  //    no prior child rows, so skipping the 14 scrub queries avoids
  //    ~19,000 redundant round-trips during a 1360-team full init.
  if (params.existingTeamId) {
    await scrubManagerSpecificData(manager, team.id);
  }

  // 3. Generate 16 players (2 GK + 14 outfield), with v2
  //    specialty and OVR in [ovrMin, ovrMax].
  const teamCountry = params.country ?? params.nationality ?? DEFAULT_TEAM_NATIONALITY;
  const players = await generateTeamSquad(manager, team.id, {
    nationality: teamCountry,
    ovrMin,
    ovrMax,
  });

  // 3b. Initialize team Power Rating from the starting squad and reset morale/perfDelta
  //     so every fresh club (BOT or newly-claimed human team) starts with its true rating.
  team.rosterPower = calculateRosterPower(players);
  team.perfDelta = 0;
  team.morale = MORALE_NEUTRAL;
  await manager.save(team);

  // 4. No default staff. Coaches (including the fitness coach) must
  //    be hired, so a fresh squad starts with no training bonuses.
  const staff: StaffEntity[] = [];

  // 5. Finance / fan / stadium (values differ for bot vs
  //    manager; encapsulated inside each helper).
  await generateTeamFinance(manager, team.id, params.isBot);
  await generateTeamFan(manager, team.id, params.isBot);
  const stadium = await generateTeamStadium(manager, team.id);

  // 5b. On a claim (`existingTeamId` is set), auto-rename
  //     the freshly-created stadium to `${teamName} Stadium`
  //     so the new manager lands on a personalised venue
  //     name on day 1. The bot path keeps the city-based
  //     name (`${city}体育中心`) the init generator
  //     already applied via the `enrichAllTeams` pass; the
  //     manager can rename later via
  //     `PATCH /teams/:teamId/stadium` (the rename API
  //     already exists, FE UI is the only missing piece).
  //     The name is set on the new stadium row only (the
  //     historical stadium — if any — was just scrubbed).
  if (params.existingTeamId) {
    stadium.name = `${team.name} Stadium`;
    await manager.save(stadium);
  }

  // 6. League standing — the bot path needs it for the
  //    season-1 schedule, the manager path needs it so the
  //    standings page doesn't 404 on day 1.
  await generateTeamStanding(
    manager,
    team.id,
    params.leagueId,
    params.season ?? DEFAULT_STANDING_SEASON,
  );

  return { team, players, staff };
}

// ============================================================
// Internal helpers (still exported individually so the
// OnboardingAssigner spec + any future surgical caller can
// reach them; `createTeam` is the recommended entry point).
// ============================================================

/**
 * Insert a new team row or update an existing one. The update
 * path is taken by onboarding: the BOT's `team.id` is
 * preserved (match_event / match / league_standing all FK to
 * it) while ownership flips to the new manager.
 *
 * `shortCode` is only written on insert (where the caller has
 * already generated a unique one) — on update it's left
 * alone, since renaming a club's URL shortCode would break
 * any saved `/team/XXXXX` links.
 */
async function resolveUniqueHumanTeamName(
  manager: EntityManager,
  rawName: string,
  excludeTeamId: number | null,
  shortCode: string,
): Promise<string> {
  const base = rawName.trim().slice(0, 24) || DEFAULT_TEAM_NAME;
  const rows = await manager.query(
    `SELECT 1 FROM "team" WHERE LOWER("name") = LOWER($1) AND "id" <> $2 AND "deleted_at" IS NULL LIMIT 1`,
    [base, excludeTeamId ?? -1],
  );
  if (!Array.isArray(rows) || rows.length === 0) {
    return base;
  }
  const suffix = ` ${shortCode}`;
  return `${base.slice(0, Math.max(1, 24 - suffix.length)).trimEnd()}${suffix}`;
}

async function upsertTeam(
  manager: EntityManager,
  params: CreateTeamParams,
): Promise<TeamEntity> {
  if (params.existingTeamId) {
    const existing = await manager.findOne(TeamEntity, {
      where: { id: params.existingTeamId },
    });
    if (!existing) {
      throw new Error(
        `createTeam: existingTeamId=${params.existingTeamId} not found`,
      );
    }
    existing.userId = params.userId;
    const now = new Date();
    // A manager taking charge is the one event the league feed can date, and
    // this is the only place a team changes hands. Re-stamped on every claim
    // so a re-assignment reads as a fresh arrival.
    existing.managerSince = params.userId ? now : null;
    existing.isBot = params.isBot;
    existing.botLevel = params.isBot
      ? (params.botLevel ?? DEFAULT_BOT_LEVEL)
      : DEFAULT_BOT_LEVEL;
    const country = params.country ?? params.nationality ?? DEFAULT_TEAM_NATIONALITY;
    existing.name = params.isBot
      ? params.name.trim().slice(0, 24)
      : await resolveUniqueHumanTeamName(
          manager,
          params.name,
          existing.id,
          existing.shortCode,
        );
    existing.nationality = country;
    existing.country = country;
    if (params.province !== undefined) {
      existing.province = params.province;
    }
    if (params.bio !== undefined) {
      existing.bio = params.bio;
    } else if (!params.isBot) {
      // Clear any previous BOT or prior-owner bio when a new manager claims.
      existing.bio = null;
    }
    if (!params.isBot) {
      // Fresh manager clubs stamp the current founding year instead of
      // inheriting the BOT's historical year.
      existing.foundedYear = now.getFullYear();
    }
    return manager.save(existing);
  }

  const country = params.country ?? params.nationality ?? DEFAULT_TEAM_NATIONALITY;
  const resolvedName = params.isBot
    ? params.name.trim().slice(0, 24)
    : await resolveUniqueHumanTeamName(
        manager,
        params.name,
        null,
        params.shortCode,
      );
  const row = manager.create(TeamEntity, {
    name: resolvedName,
    leagueId: params.leagueId,
    userId: params.userId,
    isBot: params.isBot,
    botLevel: params.isBot
      ? (params.botLevel ?? DEFAULT_BOT_LEVEL)
      : DEFAULT_BOT_LEVEL,
    nationality: country,
    country,
    province: params.province ?? null,
    bio: params.bio ?? null,
    shortCode: params.shortCode,
    benchConfig: null,
    // Mirrors the update path above: a freshly created team with an owner is
    // a manager's first day, a BOT has nobody to announce.
    managerSince: params.userId ? new Date() : null,
    // `foundedYear` is registration-locked: stamp the current
    // year for every fresh team so a row never lands as null.
    // The PATCH surface refuses subsequent edits (see
    // `api/src/api/team/dto/update-team.req.dto.ts`). For the
    // update path above (the onboarding claim of an existing
    // BOT), we intentionally leave the existing `foundedYear`
    // alone — the BOT was "founded" at game init, the manager
    // is just the new owner.
    foundedYear: new Date().getFullYear(),
  });
  return manager.save(row);
}

/**
 * Wipe every "manager-controlled" row off a team. Called
 * from inside `createTeam` so a re-create (onboarding claim)
 * starts clean. Soft-delete for `player` and hard-delete for
 * the rest. The full rationale (FK to historical
 * `match_event`, OneToOne conflict on the seed insert) lives
 * in the original docstring further down — kept verbatim so
 * the migration backfill story stays traceable.
 */
export async function scrubManagerSpecificData(
  manager: EntityManager,
  teamId: number,
): Promise<void> {
  // 1. Soft-delete all live players — preserves FKs to
  //    historical match_event / player_event / player_competition_stats.
  await manager
    .createQueryBuilder()
    .update(PlayerEntity)
    .set({ deletedAt: () => "NOW()" })
    .where("team_id = :teamId", { teamId })
    .andWhere("deleted_at IS NULL")
    .execute();

  // 2. Hard-delete the manager-controlled rows. All keyed
  //    by `team_id`. Why raw `manager.query`: TypeORM 0.3.x
  //    has a known bug where `manager.delete(Entity, …)`
  //    dispatches through a broken DeleteQueryBuilder
  //    (typeorm/typeorm#9367). All queries are parameterized.
  await manager.query(`DELETE FROM staff WHERE team_id = $1`, [teamId]);
  await manager.query(`DELETE FROM match_tactics WHERE team_id = $1`, [teamId]);
  await manager.query(`DELETE FROM scout_candidate WHERE team_id = $1`, [
    teamId,
  ]);
  await manager.query(`DELETE FROM auction WHERE team_id = $1`, [teamId]);
  await manager.query(`DELETE FROM stadium_construction WHERE team_id = $1`, [
    teamId,
  ]);
  await manager.query(`DELETE FROM tactics_preset WHERE team_id = $1`, [
    teamId,
  ]);
  await manager.query(`DELETE FROM training_update WHERE team_id = $1`, [
    teamId,
  ]);
  await manager.query(`DELETE FROM training_roster_lock WHERE team_id = $1`, [
    teamId,
  ]);
  await manager.query(`DELETE FROM finance WHERE team_id = $1`, [teamId]);
  await manager.query(`DELETE FROM fan WHERE team_id = $1`, [teamId]);
  await manager.query(`DELETE FROM stadium WHERE team_id = $1`, [teamId]);

  // 3. The two inter-team transaction tables don't have a
  //    `team_id` column — they use `from_team_id` /
  //    `to_team_id`.
  await manager.query(
    `DELETE FROM player_transaction WHERE from_team_id = $1 OR to_team_id = $1`,
    [teamId],
  );
  await manager.query(
    `DELETE FROM transfer_transaction WHERE from_team_id = $1 OR to_team_id = $1`,
    [teamId],
  );
}

// ============================================================
// Squad generation
// ============================================================

/**
 * Options bag for `generateTeamSquad`. Splits the
 * previously-long parameter list into a single object so
 * adding new fields (e.g. a future `archetype` knob) doesn't
 * break the call site signature.
 */
export interface GenerateSquadOptions {
  nationality: string | null;
  /** Per-player target OVR lower bound (inclusive). */
  ovrMin: number;
  /** Per-player target OVR upper bound (inclusive). */
  ovrMax: number;
  /**
   * Optional position distribution override. Defaults to
   * `TEAM_POSITION_DISTRIBUTION` (16 players, 2 GK + 14
   * outfield). When supplied, the squad size is derived from
   * the sum of values.
   */
  distribution?: Record<string, number>;
}

/**
 * Generate a starter squad for the given team. Always emits
 * `TEAM_SQUAD_SIZE` (16) players per the standard
 * distribution. Each player gets:
 *
 *   - a v2 `coreSpecialty` + `coreSpecialtyTier` from
 *     `rollSpecialty()` (5/15/30/50 distribution, position-
 *     agnostic);
 *   - skills sized so the realized OVR lands within ±2 of the
 *     per-player target OVR in [ovrMin, ovrMax];
 *   - a random name (pinned to the team's nationality 70% of
 *     the time, random otherwise — same mix as before);
 *   - a position-appropriate age roll biased toward 22-26
 *     prime-age.
 *
 * All inserts go through the supplied `EntityManager` so
 * squad creation rides inside `createTeam`'s caller's
 * transaction.
 */
export async function generateTeamSquad(
  manager: EntityManager,
  teamId: number,
  options: GenerateSquadOptions,
): Promise<PlayerEntity[]> {
  const teamNationality = options.nationality ?? DEFAULT_TEAM_NATIONALITY;
  const distribution = options.distribution ?? TEAM_POSITION_DISTRIBUTION;
  const positions = expandDistribution(distribution);

  const today = currentGameDay();
  const daysPerYear = GAME_SETTINGS.DAYS_PER_YEAR;
  const players: PlayerEntity[] = [];
  const takenNames = new Set<string>();
  const roles = assignStarterRoles(positions);

  for (let i = 0; i < positions.length; i++) {
    const position = positions[i];
    const role = roles[i];
    const roleCfg = STARTER_ROLE_CONFIG[role];
    const isGoalkeeper = position === "GK";

    const age = randomInt(roleCfg.ageRange[0], roleCfg.ageRange[1]);
    const daysAliveInYear = Math.floor(Math.random() * daysPerYear);
    const createdDay = today - age * daysPerYear - daysAliveInYear;

    const { currentSkills, potentialSkills } = generateStarterPlayerSkills(
      position,
      roleCfg,
      options.ovrMin,
      options.ovrMax,
    );
    const potentialAbility = calculatePotentialAbility(
      potentialSkills,
      isGoalkeeper,
    );

    // Currently China-only: every generated player inherits the club's
    // country (`CN`). Multi-country / foreign intake will branch here
    // once additional federations open.
    const playerCountry = teamNationality;
    let generatedName = getRandomNameByNationality(playerCountry);
    for (
      let attempt = 0;
      takenNames.has(generatedName.fullName) && attempt < 12;
      attempt++
    ) {
      generatedName = getRandomNameByNationality(playerCountry);
    }
    takenNames.add(generatedName.fullName);

    // v2 specialty — single roll decides both presence and
    // tier. v2.4+ is position-aware: GK rolls from the 2-code
    // GK pool, outfield rolls from the 10-code outfield pool.
    // The two pools are disjoint so a GK can never get an
    // outfield buff (or vice versa).
    const specialtyRoll = rollSpecialty(undefined, isGoalkeeper);
    const coreSpecialty = specialtyRoll?.code ?? null;
    const coreSpecialtyTier = specialtyRoll?.tier;
    const abilities = coreSpecialty ? [coreSpecialty] : undefined;

    const player = manager.create(PlayerEntity, {
      teamId,
      motherClubId: teamId,
      name: generatedName.fullName,
      latinName: generatedName.latinName,
      nationality: playerCountry,
      country: playerCountry,
      createdDay,
      joinedTeamDay: today,
      isGoalkeeper,
      isYouth: false,
      youthLeagueId: null,
      revealLevel: 0,
      revealedSkills: [],
      potentialRevealed: true,
      onTransfer: false,
      currentSkills: {
        ...currentSkills,
        abilities, // v1 legacy mirror on the JSONB
      } as unknown as PlayerEntity["currentSkills"],
      potentialSkills:
        potentialSkills as unknown as PlayerEntity["potentialSkills"],
      potentialAbility,
      // Cumulative XP ages with the player (L1=10, L5=70, L10=190).
      // Rookies (18-20) start around L1-L2; prime-age pros (22-26) L3-L7;
      // veterans (27-30) L6-L10.
      experience:
        Math.round(
          (10 +
            Math.random() * 20 +
            Math.max(0, age - 18) * (8 + Math.random() * 6)) *
            10,
        ) / 10,
      form: rollInitialCondition(),
      stamina: rollInitialCondition(),
      matchMinutes: 0,
      currentWage: calculatePlayerWageFromSkills(currentSkills, isGoalkeeper, {
        isMotherClub: true,
      }),
      // v2 — primary path.
      coreSpecialty,
      coreSpecialtyTier,
      // v1 legacy mirror at the top level too. Lets the
      // migration script (and any leftover v1 reader) still
      // find a single code in `abilities`. Drop after the
      // v1 path is fully retired.
      abilities,
    });
    players.push(await manager.save(player));
  }

  return players;
}

/**
 * Symmetric triangular distribution on `[2.50, 7.50]` with exact mean `5.00`
 * (2 decimal places) on the native `0–8.99` condition scale. Used for
 * freshly generated players' initial `form` and `stamina` so every starting
 * squad has natural highs and lows while staying strictly inside
 * `[FORM_MIN, FORM_MAX]` and `[STAMINA_MIN, STAMINA_MAX]`.
 */
export function rollInitialCondition(random: () => number = Math.random): number {
  const value = 2.5 + (random() + random()) * 2.5;
  return Math.round(value * 100) / 100;
}

/**
 * Flatten a `{ position: count }` distribution into a list of
 * position strings. E.g. `{ GK: 2, CD: 2, CM: 4 }` becomes
 * `['GK','GK','CD','CD','CM','CM','CM','CM']`. The order
 * here is the only determinism guarantee the squad builder
 * makes — call sites that need a stable order (tests,
 * deterministic seeds) should keep the distribution object
 * key order stable, which JS does for string keys.
 */
function expandDistribution(distribution: Record<string, number>): string[] {
  const out: string[] = [];
  for (const [position, count] of Object.entries(distribution)) {
    for (let i = 0; i < count; i++) {
      out.push(position);
    }
  }
  return out;
}

/**
 * Pick a random ISO 3166-1 alpha-2 code. Used by squad
 * generation when we want nationality variance (30% of the
 * time, per the squad builder's bias). The set is small
 * enough to inline; matches the dev-seed nationality pool.
 */
function pickRandomNationality(): string {
  const pool = ["CN", "GB", "ES", "BR", "IT", "DE", "FR", "JP", "KR", "AR"];
  return pool[Math.floor(Math.random() * pool.length)];
}

/**
 * Assign an age/potential tier to every squad slot.
 *
 * Guarantees `STARTER_CORE_PROSPECT_COUNT` (3) young cornerstone prospects
 * spread across defence/GK, midfield, and attack when those lines exist,
 * followed by a balanced mix of regular prospects, prime starters, and
 * veterans (for a standard 16-player squad: 3 core + 3 prospect + 6 prime + 4 veteran).
 */
function assignStarterRoles(positions: string[]): StarterSquadRole[] {
  const n = positions.length;
  const roles = new Array<StarterSquadRole>(n);
  const assigned = new Set<number>();

  const DEFENCE_LINE = new Set(["GK", "CB", "CD", "LB", "RB"]);
  const MIDFIELD_LINE = new Set(["CM", "DM", "AM"]);
  const ATTACK_LINE = new Set(["LW", "RW", "CF", "ST"]);

  const targetCore = Math.min(STARTER_CORE_PROSPECT_COUNT, n);
  const lineGroups = [DEFENCE_LINE, MIDFIELD_LINE, ATTACK_LINE];

  // Pick up to one guaranteed cornerstone per line so all three aren't stacked
  // in the same position group.
  for (const line of lineGroups) {
    if (assigned.size >= targetCore) break;
    const candidates: number[] = [];
    for (let i = 0; i < n; i++) {
      if (!assigned.has(i) && line.has(positions[i])) {
        candidates.push(i);
      }
    }
    if (candidates.length > 0) {
      const pickIdx = candidates[Math.floor(Math.random() * candidates.length)];
      roles[pickIdx] = "CORE_PROSPECT";
      assigned.add(pickIdx);
    }
  }

  // Remaining unassigned indices, shuffled so veterans/primes/prospects land
  // at different positions across teams.
  const remaining: number[] = [];
  for (let i = 0; i < n; i++) {
    if (!assigned.has(i)) remaining.push(i);
  }
  for (let i = remaining.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [remaining[i], remaining[j]] = [remaining[j], remaining[i]];
  }

  // Fill any remaining core slots if a custom distribution lacked a line.
  while (assigned.size < targetCore && remaining.length > 0) {
    const idx = remaining.pop()!;
    roles[idx] = "CORE_PROSPECT";
    assigned.add(idx);
  }

  // Distribute remaining slots (~23% prospect, ~46% prime, ~31% veteran;
  // for 13 remaining slots this yields exactly 3 PROSPECT, 6 PRIME, 4 VETERAN).
  const remCount = remaining.length;
  const prospectCount = Math.round(remCount * (3 / 13));
  const veteranCount = Math.round(remCount * (4 / 13));
  const primeCount = Math.max(0, remCount - prospectCount - veteranCount);

  let cursor = 0;
  for (let k = 0; k < prospectCount && cursor < remCount; k++) {
    roles[remaining[cursor++]] = "PROSPECT";
  }
  for (let k = 0; k < primeCount && cursor < remCount; k++) {
    roles[remaining[cursor++]] = "PRIME";
  }
  while (cursor < remCount) {
    roles[remaining[cursor++]] = "VETERAN";
  }

  return roles;
}

/**
 * Potential-first starter skill generator:
 *   1. Draw a target potential level from the slot's role distribution
 *      (hard-capped at `STARTER_POTENTIAL_LEVEL_CAP = 14`).
 *   2. Seed per-skill potentials using the canonical `SCOUT_POSITION_SKILL_IMPACT`
 *      high/medium/low buckets with gaussian variance, then calibrate top-4
 *      potential so `derivePotentialLevel` lands inside `[minPotentialLevel, maxPotentialLevel]`.
 *   3. Derive current skills from `potential * devRatio(role)` so young players
 *      have 4-7 points of primary growth runway while veterans arrive near peak.
 */
function generateStarterPlayerSkills(
  position: string,
  roleCfg: StarterRoleConfig,
  ovrMin: number,
  ovrMax: number,
): {
  currentSkills: PlayerEntity["currentSkills"];
  potentialSkills: PlayerEntity["potentialSkills"];
} {
  const isGoalkeeper = position === "GK";
  const normalizedPos = position === "CD" ? "CB" : position;
  const impact =
    SCOUT_POSITION_SKILL_IMPACT[normalizedPos] ??
    SCOUT_POSITION_SKILL_IMPACT.CM;

  const nonSetPieceKeys = isGoalkeeper
    ? [
        "pace",
        "strength",
        "reflexes",
        "handling",
        "aerial",
        "positioning",
        "composure",
      ]
    : [
        "pace",
        "strength",
        "finishing",
        "passing",
        "dribbling",
        "defending",
        "positioning",
        "composure",
      ];

  // Respect explicit high-OVR overrides from dev seed scripts (e.g. L1 test
  // bots passing 60..75), while keeping default starter squads (25..40) on the
  // exact calibrated curve capped at level 14.
  const defaultMid = (DEFAULT_OVR_MIN + DEFAULT_OVR_MAX) / 2;
  const requestedMid = (ovrMin + ovrMax) / 2;
  const ovrDeltaLevels =
    ovrMin > DEFAULT_OVR_MAX ? Math.round((requestedMid - defaultMid) / 5) : 0;

  const baseTargetLevel = pickWeightedLevel(roleCfg.potentialWeights);
  const maxAllowedLevel = Math.min(
    20,
    roleCfg.maxPotentialLevel + Math.max(0, ovrDeltaLevels),
  );
  const minAllowedLevel = Math.min(
    maxAllowedLevel,
    roleCfg.minPotentialLevel + Math.max(0, ovrDeltaLevels),
  );
  const skillCeiling = Math.min(
    20,
    STARTER_SKILL_POTENTIAL_MAX + Math.max(0, ovrDeltaLevels),
  );

  const highMean = Math.min(skillCeiling - 0.5, baseTargetLevel + 0.45 + Math.max(0, ovrDeltaLevels));
  const mediumMean = highMean * 0.85;
  const lowMean = highMean * 0.62;

  const potential: Record<string, number> = {};
  for (const k of nonSetPieceKeys) {
    let raw: number;
    if (impact.high.includes(k)) {
      raw = gaussianRandom(highMean, 1.0);
    } else if (impact.low.includes(k)) {
      raw = gaussianRandom(lowMean, 1.1);
    } else {
      raw = gaussianRandom(mediumMean, 1.1);
    }
    potential[k] = round2(clampSkill(raw, 2, skillCeiling));
  }

  // Calibrate top-4 non-set-piece potential skills into [minAllowedLevel, maxAllowedLevel].
  calibrateStarterPotential(
    potential,
    nonSetPieceKeys,
    minAllowedLevel,
    maxAllowedLevel,
    skillCeiling,
  );

  // Set pieces are independent: ~10% of outfield starters roll specialist
  // set-piece potential (13-16) so new clubs can field a real dead-ball taker,
  // while the rest stay modest.
  const isSpSpecialist = !isGoalkeeper && Math.random() < 0.1;
  const spFocus = isSpSpecialist ? Math.random() : -1;
  const spMean = isGoalkeeper ? 4.5 : 6.5;
  const spMax = isGoalkeeper ? 9 : 12;
  potential.freeKicks =
    isSpSpecialist && spFocus < 0.7
      ? round2(clampSkill(gaussianRandom(14.5, 1.2), 13, 16))
      : round2(clampSkill(gaussianRandom(spMean, 1.8), 1, spMax));
  potential.penalties =
    isSpSpecialist && spFocus >= 0.3
      ? round2(clampSkill(gaussianRandom(14.5, 1.2), 13, 16))
      : round2(clampSkill(gaussianRandom(spMean, 1.8), 1, spMax));

  // Derive current skills from potential × age-tier development ratio.
  const [devMin, devMax] = roleCfg.devRatioRange;
  const playerDevRatio = devMin + Math.random() * (devMax - devMin);
  const current: Record<string, number> = {};

  for (const k of nonSetPieceKeys) {
    const skillDev = playerDevRatio + (Math.random() * 0.12 - 0.06);
    let cur = clampSkill(potential[k] * skillDev, 1, potential[k]);

    // Ensure young prospects keep meaningful primary-skill runway.
    if (
      roleCfg.minPrimaryHeadroom > 0 &&
      impact.high.includes(k) &&
      potential[k] >= roleCfg.minPrimaryHeadroom + 2
    ) {
      cur = Math.min(cur, potential[k] - roleCfg.minPrimaryHeadroom);
    }
    current[k] = round2(clampSkill(cur, 1, potential[k]));
  }

  for (const k of ["freeKicks", "penalties"] as const) {
    const spDev = 0.45 + Math.random() * 0.3;
    current[k] = round2(clampSkill(potential[k] * spDev, 1, potential[k]));
  }

  const potentialSkills = buildStructuredSkills(potential, isGoalkeeper);
  const currentSkills = buildStructuredSkills(current, isGoalkeeper);

  // Belt-and-braces invariant check: guarantee cap on standard squads.
  if (ovrDeltaLevels === 0 && derivePotentialLevel(potentialSkills) > STARTER_POTENTIAL_LEVEL_CAP) {
    calibrateStarterPotential(
      potential,
      nonSetPieceKeys,
      minAllowedLevel,
      STARTER_POTENTIAL_LEVEL_CAP,
      skillCeiling,
    );
    for (const k of nonSetPieceKeys) {
      if (current[k] > potential[k]) current[k] = potential[k];
    }
    return {
      currentSkills: buildStructuredSkills(current, isGoalkeeper),
      potentialSkills: buildStructuredSkills(potential, isGoalkeeper),
    };
  }

  return { currentSkills, potentialSkills };
}

function calibrateStarterPotential(
  potential: Record<string, number>,
  keys: readonly string[],
  minLevel: number,
  maxLevel: number,
  skillCeiling: number,
): void {
  const top4Avg = () => {
    const sorted = keys.map((k) => potential[k]).sort((a, b) => b - a);
    const top = sorted.slice(0, 4);
    return top.reduce((s, v) => s + v, 0) / top.length;
  };

  for (let iter = 0; iter < 10; iter++) {
    const avg = top4Avg();
    const level = Math.floor(avg);
    if (level >= minLevel && level <= maxLevel) {
      return;
    }
    const desired =
      level > maxLevel
        ? maxLevel + 0.35 + Math.random() * 0.5
        : minLevel + 0.25 + Math.random() * 0.55;
    const scale = avg > 0 ? desired / avg : 1;
    for (const k of keys) {
      potential[k] = round2(clampSkill(potential[k] * scale, 1, skillCeiling));
    }
  }

  // Final micro-nudge fallback against rounding boundaries.
  for (let step = 0; step < 40; step++) {
    const avg = top4Avg();
    const level = Math.floor(avg);
    if (level >= minLevel && level <= maxLevel) return;
    const sortedKeys = [...keys].sort((a, b) => potential[b] - potential[a]);
    const delta = level > maxLevel ? -0.1 : 0.1;
    for (const k of sortedKeys.slice(0, 4)) {
      potential[k] = round2(clampSkill(potential[k] + delta, 1, skillCeiling));
    }
  }
}

function buildStructuredSkills(
  flat: Record<string, number>,
  isGoalkeeper: boolean,
): PlayerEntity["currentSkills"] {
  const technical = isGoalkeeper
    ? {
        reflexes: flat.reflexes,
        handling: flat.handling,
        aerial: flat.aerial,
      }
    : {
        finishing: flat.finishing,
        passing: flat.passing,
        dribbling: flat.dribbling,
        defending: flat.defending,
      };
  return {
    physical: { pace: flat.pace, strength: flat.strength },
    technical,
    mental: { positioning: flat.positioning, composure: flat.composure },
    setPieces: { freeKicks: flat.freeKicks, penalties: flat.penalties },
  } as unknown as PlayerEntity["currentSkills"];
}

function pickWeightedLevel(
  weights: ReadonlyArray<readonly [number, number]>,
): number {
  const total = weights.reduce((s, [, w]) => s + w, 0);
  let r = Math.random() * total;
  for (const [level, w] of weights) {
    r -= w;
    if (r < 0) return level;
  }
  return weights[weights.length - 1][0];
}

function gaussianRandom(mean: number, stdDev: number): number {
  let u = 0;
  let v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  const z = Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
  return mean + z * stdDev;
}

function clampSkill(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

// ============================================================
// Staff / Finance / Fan / Stadium / Standing
// ============================================================

/**
 * Create a fresh `finance` row. The starting balance differs
 * for BOT vs manager (see the `BOT_STARTING_BALANCE` /
 * `MANAGER_STARTING_BALANCE` constants). The pre-scrub
 * inherited row is wiped inside `createTeam` so the
 * OneToOne-style unique-per-team relationship doesn't
 * conflict on insert.
 */
export async function generateTeamFinance(
  manager: EntityManager,
  teamId: number,
  isBot: boolean,
): Promise<FinanceEntity> {
  const row = manager.create(FinanceEntity, {
    teamId,
    balance: isBot ? BOT_STARTING_BALANCE : MANAGER_STARTING_BALANCE,
  });
  return manager.save(row);
}

/**
 * Create a fresh `fan` row. Starting fans and emotion differ
 * slightly for BOT vs manager — bots get a smaller-but-not-
 * zero baseline; managers get 10k + neutral 50/100 emotion.
 */
export async function generateTeamFan(
  manager: EntityManager,
  teamId: number,
  isBot: boolean,
): Promise<FanEntity> {
  const row = manager.create(FanEntity, {
    teamId,
    totalFans: isBot ? BOT_STARTING_FANS : MANAGER_STARTING_FANS,
    fanEmotion: 50,
    recentForm: "",
    seasonExpectation: 1,
    seasonsInTier: 1,
  });
  return manager.save(row);
}

/**
 * Create a fresh `stadium` row. Capacity is fixed at 10k for
 * both bot and manager. `isBuilt = true` so the team can
 * host home matches on day 1 — a half-built stadium would
 * block the first home fixture and force a construction
 * timer nobody signed up for.
 *
 * After the create, re-link every historical `match.stadium_id`
 * for the team to the new stadium. The pre-fix flow was:
 *
 *   1. `scrubManagerSpecificData` deletes the OLD
 *      stadium row (call site in `createTeam`).
 *   2. The `match.stadium_id → stadium.id` FK is
 *      `ON DELETE SET NULL` (per migration
 *      `1721000000001-AddMatchStadiumId`), so step 1
 *      silently set every historical match's
 *      `stadium_id` to NULL.
 *   3. `generateTeamStadium` inserts the NEW stadium
 *      row with a different UUID, but no path
 *      re-stamped the historical matches. Result:
 *      30 historical matches for the claimed team
 *      all rendered "TBD" in the FE's venue
 *      column, and the `MatchService.findAll` /
 *      `findOne` `mapToResDto` returned
 *      `venue: null`.
 *
 * The re-link below fixes that: a single `UPDATE
 * match` brings every previously-NULL historical
 * row for the team to the new stadium id. The
 * `WHERE stadium_id IS NULL` predicate keeps the
 * query safe to re-run (idempotent: re-running the
 * claim on the same team won't double-apply).
 */
export async function generateTeamStadium(
  manager: EntityManager,
  teamId: number,
): Promise<StadiumEntity> {
  const row = manager.create(StadiumEntity, {
    teamId,
    capacity: DEFAULT_STADIUM_CAPACITY,
    isBuilt: true,
  });
  const saved = await manager.save(row);
  // Re-stamp the team's historical matches so
  // `match.stadium_id` points at the new stadium.
  // See the docstring above for why this is
  // needed; in short, the FK is `ON DELETE SET NULL`
  // and the scrub's `DELETE FROM stadium` would
  // otherwise leave every historical match with
  // a NULL venue.
  await manager.query(
    `UPDATE "match"
        SET "stadium_id" = $1
      WHERE "home_team_id" = $2
        AND "stadium_id" IS NULL`,
    [saved.id, teamId],
  );
  return saved;
}

/**
 * Create a fresh `league_standing` row (season 1, position 0,
 * zeroes across the board). Required so the standings page
 * doesn't 404 on day 1 and so the season-end scheduler has a
 * row to update. Idempotent: skipped if a row already exists
 * for (league, team, season).
 */
export async function generateTeamStanding(
  manager: EntityManager,
  teamId: number,
  leagueId: number,
  season: number = DEFAULT_STANDING_SEASON,
): Promise<LeagueStandingEntity | null> {
  const existing = await manager.findOne(LeagueStandingEntity, {
    where: { teamId, leagueId, season },
  });
  if (existing) return null;

  const row = manager.create(LeagueStandingEntity, {
    teamId,
    leagueId,
    season,
    position: 0,
    played: 0,
    points: 0,
    wins: 0,
    draws: 0,
    losses: 0,
    goalsFor: 0,
    goalsAgainst: 0,
    goalDifference: 0,
    recentForm: "",
  });
  return manager.save(row);
}

// ============================================================
// Internal helpers (math / names)
// ============================================================

/**
 * Inclusive random integer in [min, max]. Replaces the
 * `Math.floor(Math.random() * (max - min + 1)) + min`
 * snippet that was scattered through the bot + scheduler
 * generators.
 */
function randomInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}
