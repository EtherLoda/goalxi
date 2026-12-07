const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:3000/api/v1";

// ---------- Youth academy DTOs (RFC 0002) ----------

export interface AcademySkill {
  key: string;
  /** Current level; null while this half is still fogged. */
  current: number | null;
  /** Ceiling; null while this half is still fogged. */
  potential: number | null;
}

export interface AcademySkillReveal {
  skill: string;
  side: "current" | "potential";
}

export interface AcademyPlayer {
  id: number;
  name: string;
  latinName?: string | null;
  age: number;
  /** Days past the last birthday (0..76), so the list can print 15y 23d. */
  ageDays: number;
  /** Canonical game-day when the youth joined the academy. */
  joinedTeamDay?: number | null;
  /** UTC midnight ISO date corresponding to `joinedTeamDay`. */
  joinedAt?: string | null;
  /** Whole game-days elapsed since `joinedTeamDay`. */
  daysAtClub?: number | null;
  position: string | null;
  isGoalkeeper: boolean;
  /** Innate specialty; null when he has none or it is still fogged. */
  specialty: { code: string; tier: string | null } | null;
  /** Current injury, or null when fit. */
  injury: { state: "minor" | "severe"; type: "muscle" | "ligament" | "joint" | "head" | "other"; weeks: number } | null;
  /** 0-20 potential level; null until the ceiling has been scouted (M2 fog). */
  potentialLevel: number | null;
  potentialKnown: boolean;
  slotIndex: number | null;
  awareness: number;
  skills: AcademySkill[];
  /** Skills newly revealed in the academy's latest settled training week. */
  recentReveals?: AcademySkillReveal[];
  lastTraining: {
    season: number;
    week: number;
    skillKey: string | null;
    tp: number;
  } | null;
}

export interface AcademyTrainingRow {
  season: number;
  week: number;
  skillKey: string | null;
  tp: number;
  exposureMinutes: number;
  breakdown: Record<string, unknown> | null;
}

export interface AcademyPlayerDetail extends AcademyPlayer {
  season: number;
  week: number;
  history: AcademyTrainingRow[];
}

/** One slotted row of a settled training week (`GET /academy/training`). */
export interface AcademyTrainingSlotRow {
  playerId: number;
  /** Null once the player has left the academy (promoted / released). */
  playerName: string | null;
  position: string | null;
  slotIndex: number;
  skillKey: string | null;
  exposureMinutes: number;
  tp: number;
  capped: boolean;
  skillFrom: number | null;
  skillTo: number | null;
  reason: string | null;
}

export type YouthTrainingFocus = "physical" | "attacking" | "defending" | "goalkeeper";

export interface AcademyTrainingRevealItem {
  skill: string;
  side: "current" | "potential";
  level: number | null;
}

export interface AcademyTrainingUpdateEntry {
  playerId: number;
  playerName: string | null;
  latinName: string | null;
  position: string | null;
  inSlot: boolean;
  slotIndex: number | null;
  skillKey: string | null;
  exposureMinutes: number;
  leveledUp: boolean;
  trainedCurrentLevel: number | null;
  trainedPotentialLevel: number | null;
  reveals: AcademyTrainingRevealItem[];
}

export interface AcademyLatestTrainingUpdate {
  season: number;
  week: number;
  entries: AcademyTrainingUpdateEntry[];
}

export interface AcademyTrainingState {
  season: number;
  week: number;
  slotCount: number;
  slots: number[];
  trainingFocus: YouthTrainingFocus;
  coach: AcademyStaff | null;
  latestUpdate: AcademyLatestTrainingUpdate | null;
  history: { season: number; week: number; rows: AcademyTrainingSlotRow[] }[];
}

/** `GET /academy/public/:id` — another club's academy, names only. */
export interface AcademyPublicView {
  academy: {
    id: number;
    name: string;
    rating: number;
    capacity: number;
    foundedWeek: number;
    foundedAt?: string | null;
    season: { promotions: number; wins: number };
  } | null;
  team?: { id: number; name: string; logoUrl: string | null } | null;
  roster?: { id: number; name: string; latinName?: string | null; age: number; ageDays: number; position: string | null }[];
  upcoming?: AcademyUpcomingMatch | null;
  recent?: AcademyFixtureResult[];
}

export interface AcademyFixtureRequest {
  id: number;
  season: number;
  week: number;
  kind: "invite" | "pool";
  status: "open" | "accepted" | "declined" | "matched";
  fromTeamId: number;
  toTeamId: number | null;
  matchId?: number | null;
  fromTeam?: { id: number; name: string } | null;
  toTeam?: { id: number; name: string } | null;
}

export interface AcademyOverview {
  academy: {
    id: number;
    name: string;
    rating: number;
    capacity: number;
    coach: AcademyStaff | null;
    /** The one scout on the academy payroll, if any. */
    scout: AcademyStaff | null;
    /** The one analyst (D23); null means the base 1 observation point. */
    analyst: AcademyStaff | null;
    /** Shared observation budget left this week (M2 §6.1). */
    observationPoints: number;
    /** This week's cap: 1 + analyst level (D23). */
    observationMax: number;
    /** Rating points 0..600; ★1 0, ★2 50, ★3 150, ★4 300, ★5 500. */
    ratingPoints: number;
    /** This star's threshold and the next star's (null at ★5). */
    ratingFloor: number;
    ratingNext: number | null;
    /** Bumper intake year: +2-3 elite candidates in this season's intake. */
    intakeBoom: boolean;
    /** This season's counters, for display (the rating moves weekly). */
    season: {
      promotions: number;
      starterApps: number;
      wins: number;
    };
    slots: number[];
    foundedWeek: number;
    foundedAt?: string | null;
  } | null;
  season: number;
  week: number;
  counts: {
    total: number;
    ready: number;
    caution: number;
    blocked: number;
    trainedThisWeek: number;
  };
  thisWeek: {
    played: boolean;
    request: AcademyFixtureRequest | null;
    incoming: AcademyFixtureRequest[];
  };
  /** True in the season's last week — the only week rename/close are allowed. */
  lastWeek: boolean;
}

export interface AcademyFixtureResult {
  id: number;
  season: number;
  week: number;
  kind: "academy" | "sparring" | null;
  scheduledAt?: string | null;
  isHome?: boolean;
  homeTeamId?: number;
  awayTeamId?: number;
  homeTeam?: { id: number; name: string } | null;
  awayTeam?: { id: number; name: string } | null;
  rawHomeScore?: number | null;
  rawAwayScore?: number | null;
  opponent: { id: number | string; name: string } | null;
  homeScore: number;
  awayScore: number;
}

export interface AcademyUpcomingMatch {
  id: number;
  season: number;
  week: number;
  type?: string;
  isYouth?: boolean;
  kind: "academy" | "sparring" | null;
  status: string;
  scheduledAt: string | null;
  tacticsLocked: boolean;
  isHome: boolean;
  homeTeamId?: number;
  awayTeamId?: number;
  homeTeam?: { id: number; name: string } | null;
  awayTeam?: { id: number; name: string } | null;
  opponent: { id: number; name: string } | null;
  homeScore: number | null;
  awayScore: number | null;
}

export interface AcademyFixturesState {
  season: number;
  week: number;
  nextKickoffAt?: string;
  poolCutoffAt?: string;
  upcoming?: AcademyUpcomingMatch | null;
  request: AcademyFixtureRequest | null;
  incoming: AcademyFixtureRequest[];
  recent: AcademyFixtureResult[];
}

export interface YouthMatchRosterPlayer {
  id: number;
  name: string;
  latinName: string | null;
  position: string | null;
  isGoalkeeper: boolean;
  age: number;
  ageDays: number;
  teamId: number;
  teamName: string;
  isSparring: boolean;
  isReleased?: boolean;
  specialty: { code: string; tier: string | null } | null;
}

export interface AcademyOffer {
  id: number;
  playerId: number;
  name: string;
  latinName?: string | null;
  age: number;
  /** Exact age in days, used by the scout pitch copy. */
  ageDays: number;
  position: string | null;
  isGoalkeeper: boolean;
  specialty: { code: string; tier: string | null } | null;
  /** 0-20 potential level; null while fogged. */
  potentialLevel: number | null;
  awareness: number;
  skills: AcademySkill[];
  expiresAt: string;
}

export interface AcademyStaff {
  id: number;
  role: string;
  name: string;
  level: number;
  salary: number;
  isActive: boolean;
  contractExpiry: string;
  portraitKey: string | null;
}

export interface AcademyStaffState {
  coach: AcademyStaff | null;
  scout: AcademyStaff | null;
  analyst: AcademyStaff | null;
  /** Observation points next week with the current analyst. */
  observationNextWeek: number;
  analystMaxLevel: number;
  payroll: number;
  callsTotal: number;
  coachMaxLevel: number;
  scoutMaxLevel: number;
  seniorStaffCount: number;
  maxSeniorStaff: number;
}

export interface AcademyObservationReveal {
  skill: {
    key: string;
    side: "current" | "potential";
    value: number;
  } | null;
  potentialLevel: number | null;
}

export interface AcademyObservationResult extends AcademyPlayerDetail {
  observationPoints: number;
  observationMax: number;
  revealed?: AcademyObservationReveal;
}

/** Weekly scouting board: the scout's call budget, live candidates, and
 *  whether the signing window is already shut for this week. */
export interface AcademyScoutingState {
  season: number;
  week: number;
  scout: AcademyStaff | null;
  coach: AcademyStaff | null;
  callsTotal: number;
  callsUsed: number;
  callsLeft: number;
  recruitedThisWeek: boolean;
  boom: boolean;
  candidates: AcademyOffer[];
}

interface LoginResponse {
  userId: string;
  accessToken: string;
  refreshToken: string;
  tokenExpires: number;
}

interface RegisterResponse {
  userId: string;
  /** Onboarding state at the moment the register call returned. The
   *  freshly-created user is almost always `teamless`; the claim
   *  worker is running asynchronously and the frontend polls
   *  `/onboarding/state` until it flips to `active`. */
  status: "teamless" | "processing" | "active";
  /** Always `null` in the register response — the claim is async.
   *  Surfaced in the DTO so the register response shape matches
   *  the post-claim `/onboarding/state` shape, simplifying the
   *  frontend reducer. */
  team: OnboardingTeamSummary | null;
}

interface OnboardingTeamSummary {
  id: number;
  name: string;
  shortCode: string;
  leagueId: number | null;
  isBot: boolean;
  eloRating: number;
  botLevel: number;
  /** The club's ground — the id `/stadium/:id` is addressed by. */
  stadiumId: number | null;
  /** Crest art, already uploaded to object storage. */
  logoUrl?: string | null;
  moraleLevel?: number;
  powerRating?: number;
}

interface OnboardingState {
  status: "teamless" | "processing" | "active" | "bankrupt";
  hasTeam: boolean;
  /**
   * Set while a bankrupt manager is serving their cooldown. Null for
   * every other onboarding state.
   */
  bankruptcyUntil: string | null;
  /**
   * The team the user owns. The orchestrator worker stamps the
   * user-supplied club name from the register form directly
   * onto the new team row — there is no separate
   * "needsName" / "rename your club" step anymore. Once
   * `hasTeam` flips to true the `/onboarding/select` page
   * routes the user straight to `/dashboard`.
   */
  team: OnboardingTeamSummary | null;
}

interface User {
  id: string;
  username: string;
  email: string | null;
  nickname: string;
  bio: string | null;
  avatar: string;
  supporterLevel: number;
  /**
   * Locale the user registered from. The web `AuthContext` reads
   * this from `/users/me` and routes the user to
   * `/${preferredLanguage}/dashboard` on every login — so a
   * user who registered under `/zh` lands on `/zh/dashboard`
   * forever, even if they happen to hit the login page from
   * `/en`. Server defaults to `'en'`; client treats anything
   * outside `routing.locales` as `'en'`.
   */
  preferredLanguage?: string;
  /**
   * IANA timezone (e.g. `'Asia/Shanghai'`). The web client reads
   * this from `/users/me` and feeds it to every
   * `Intl.DateTimeFormat({ timeZone })` call via
   * `web/src/lib/format-datetime.ts`. Server defaults to
   * `'UTC'`; the `SiteTimezoneForm` auto-detects the browser
   * value on first visit and writes it back via
   * `PATCH /users/me`.
   */
  timezone: string;
  /** Persisted senior squad sort preference (e.g. `'shirtNumber:asc'`). */
  squadSort?: string | null;
}

/**
 * Payload accepted by `PATCH /users/me`. All fields are optional —
 * the server only writes the ones present. Fields outside this
 * shape (e.g. `role`, `supporterLevel`, `password`) are silently
 * ignored at the DTO layer; see `UpdateMyProfileReqDto`.
 */
interface UpdateMyProfilePayload {
  nickname?: string;
  bio?: string | null;
  avatar?: string | null;
  preferredLanguage?: "en" | "zh";
  timezone?: string;
  squadSort?: string | null;
}

interface Team {
  id: number;
  name: string;
  leagueId: number | null;
  isBot: boolean;
  jerseyColorPrimary: string;
  jerseyColorSecondary: string;
  jerseyColorTertiary?: string;
  foundedYear?: number | null;
  managerSince?: string | null;
  country?: string;
  province?: string | null;
  bio?: string | null;
  logoUrl?: string;
  nationality?: string;
  staminaTrainingIntensity?: number;
  trainingIntensityLastChangedAt?: string | null;
  benchConfig?: BenchConfig | null;
  /** Owner id. Present on GET /teams/:id; the manager of a club is public. */
  userId?: string | null;
  /**
   * The club's ground, so nav links can address `/stadium/:id` directly.
   * Only the onboarding payload carries it (the team row has no such column —
   * it is read from `stadium.team_id`), so it is optional everywhere else.
   */
  stadiumId?: number | null;
  /** Visible integer morale tier (0–10); backend never exposes raw float morale. */
  moraleLevel?: number;
  /** Rounded dynamic team power rating. */
  powerRating?: number;
}

/**
 * Public club summary — the club page's contract.
 *
 * Note what is NOT here: `benchConfig`, `staminaTrainingIntensity`,
 * `eloRating`, `userId`. The API assembles this shape field by field
 * precisely so those columns cannot ride along.
 */
export type VisitSubjectType = "team" | "league" | "user";

/** One row of the 最近访客 panel. Public by design: name, picture, when. */
export interface VisitVisitor {
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  lastVisitAt: string;
}

export interface VisitList {
  /** Distinct visitors since 00:00 UTC today. */
  todayCount: number;
  visitors: VisitVisitor[];
}

export interface TeamSummaryTrophy {
  id: string;
  kind: "league" | "cup";
  season: number;
  title: string;
  tier: number | null;
  placement: "champion" | "runner_up";
}

export interface TeamSummarySeasonHistory {
  season: number;
  leagueId: number;
  leagueName: string;
  leagueTier: number;
  finalPosition: number;
  points: number;
  wins: number;
  draws: number;
  losses: number;
  goalsFor: number;
  goalsAgainst: number;
  promoted: boolean;
  relegated: boolean;
  recordedAt?: string | null;
}

export interface TeamSummary {
  id: number;
  name: string;
  shortCode: string;
  country: string;
  province: string | null;
  foundedYear: number | null;
  managerSince?: string | null;
  bio?: string | null;
  isBot?: boolean;
  logoUrl: string;
  jerseyColorPrimary: string;
  jerseyColorSecondary: string;
  jerseyColorTertiary: string;
  league: {
    id: number;
    name: string;
    country?: string;
    tier: number;
    tierDivision: number;
  } | null;
  manager: {
    id: number;
    name: string | null;
    avatarUrl: string | null;
  } | null;
  stadium: { id?: number; name: string; capacity: number } | null;
  fans: { totalFans: number } | null;
  moraleLevel?: number;
  powerRating?: number;
  standing: {
    season: number;
    position: number;
    played: number;
    wins: number;
    draws: number;
    losses: number;
    goalsFor: number;
    goalsAgainst: number;
    goalDifference: number;
    points: number;
  } | null;
  recentMatches: Array<{
    id: number;
    opponentId: number;
    opponentName: string;
    isHome: boolean;
    goalsFor: number;
    goalsAgainst: number;
    result: "W" | "D" | "L";
    scheduledAt: string;
    type?: string;
  }>;
  trophies?: TeamSummaryTrophy[];
  seasonHistory?: TeamSummarySeasonHistory[];
}

interface Fan {
  id: number;
  teamId: number;
  totalFans: number;
  /** Signed weekly supporter delta from the latest Thursday settlement (e.g. +23 / -15). */
  lastWeeklyChange?: number;
  fanEmotion: number; // 0-100
  recentForm: string; // last 5 results, e.g. "WWDLL"
}

interface StadiumSummary {
  /** The stadium's own id — the address the FE links to (`/stadium/:id`). */
  id: number;
  teamId: number;
  name: string;
  capacity: number;
  isBuilt: boolean;
  currentSeasonAvgAttendance: number | null;
  /** 最近一场主场比赛的上座率(0-1),用于场馆页大数字展示 */
  lastHomeFillRate: number | null;
  /** 所在联赛级别(1 = 顶级);球队无联赛时为 null */
  tier: number | null;
  /** 单座实际票价(含联赛级别系数),比赛结算用的就是这个数 */
  ticketPrice: number;
  forecast: { date: string; weather: string | null }[];
  /** 按历史上座率推算的每场收入(无历史时为 0) */
  estMatchdayRevenue: number;
  /** 满座时的每场收入上限 */
  maxMatchdayRevenue: number;
  /** 每周球场维护费 = 座位数 × 每座维护单价 */
  weeklyMaintenance: number;
  /** 每座每周的维护单价 */
  maintenancePerSeat: number;
  seatAdjustCost: number;
  seatDemolishRefund: number;
  /** 球场等级(1-5)。不产生收入,只决定容量上限 */
  level: number;
  maxLevel: number;
  /** 当前等级允许的最大座位数;扩建不能超过这个数 */
  capacityCap: number;
  /** 升一级后的容量上限(已满级时为 null) */
  nextLevelCapacityCap: number | null;
  upgradeCost: number | null;
  upgradeWeeks: number | null;
}

interface RecentHomeMatch {
  id: number;
  scheduledAt: string;
  /** Both sides: the card draws `home 1 : 3 away`, not just the visitor. */
  homeTeamId: number;
  homeTeamName: string;
  homeTeamLogoUrl: string | null;
  awayTeamId: number;
  awayTeamName: string;
  awayTeamLogoUrl: string | null;
  /** @deprecated Same as `awayTeamName`; kept for the older payload shape. */
  opponentName: string;
  homeScore: number | null;
  awayScore: number | null;
  attendance: number | null;
  /** Gate receipts for that fixture; null when the match predates ticket settlement. */
  ticketRevenue: number | null;
  capacity: number;
  fillRate: number | null;
  result: "W" | "D" | "L" | null;
  /** Competition the fixture belongs to: `type` is the MatchType value. */
  competition: { type: string; name: string | null };
  /** Weather the match was played in. */
  weather: string | null;
}

/**
 * §5 Stadium — Time-based construction queue.
 * Returned by `GET /teams/:teamId/stadium/constructions`. The Stadium page
 * renders one card per row with a progress bar derived from
 * `remainingWeeks / totalWeeks`.
 */
interface StadiumConstruction {
  id: number;
  teamId: number;
  kind: "EXPAND" | "DEMOLISH";
  deltaSeats: number;
  startingCapacity: number;
  endingCapacity: number;
  totalWeeks: number;
  remainingWeeks: number;
  cost: number;
  refund: number;
  status: "IN_PROGRESS" | "COMPLETED" | "CANCELLED";
  seasonStarted: number;
  weekStarted: number;
  seasonCompleted: number | null;
  weekCompleted: number | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface BenchConfig {
  goalkeeper: number | null;
  centerBack: number | null;
  fullback: number | null;
  winger: number | null;
  centralMidfield: number | null;
  forward: number | null;
}

// ============================================================================
// Tactics types (mirror backend SubmitTacticsReqDto / TacticsResDto / presets)
// ============================================================================

// Tempo（比赛节奏）已整体删除，见 web/src/components/tactics/types.ts。
type PitchWidthValue = "narrow" | "balanced" | "wide";
type DefensiveLineValue = "low" | "mid" | "high";
export type MatchAttitudeValue = "relaxed" | "normal" | "all_out";
export type FanExpectationValue =
  | "heavy_favorites"
  | "clear_favorites"
  | "slight_favorites"
  | "evenly_matched"
  | "slight_underdogs"
  | "clear_underdogs"
  | "heavy_underdogs";

interface TacticsSubstitution {
  minute: number;
  out: number;
  in: number;
  condition?: string;
}

interface TacticsMove {
  minute: number;
  player: number;
  position: string;
  condition?: string;
}

interface TacticsTacticChange {
  minute: number;
  defensiveLine?: DefensiveLineValue;
  pitchWidth?: PitchWidthValue;
  condition?: string;
}

interface TacticsInstructions {
  moves?: TacticsMove[];
  tacticChanges?: TacticsTacticChange[];
}

interface SubmitTacticsPayload {
  teamId: number;
  formation: string;
  lineup: Record<string, number>;
  pitchWidth: PitchWidthValue;
  defensiveLine: DefensiveLineValue;
  matchAttitude?: MatchAttitudeValue;
  /**
   * Always sent. `null` clears a previously stored tactic — omitting the
   * key would mean "keep whatever is stored", which is not what the editor
   * wants after the player picks 不选战术.
   */
  teamTactic: TeamTacticCodeValue | null;
  freeKickTakerId?: number | null;
  penaltyTakerId?: number | null;
  substitutions: TacticsSubstitution[];
  instructions: TacticsInstructions;
  presetId: number | null;
}

interface Tactics {
  id: string;
  matchId: number;
  teamId: number;
  formation: string;
  lineup: Record<string, number>;
  pitchWidth: PitchWidthValue;
  defensiveLine: DefensiveLineValue;
  matchAttitude?: MatchAttitudeValue;
  /** `null` = no team tactic (the engine stays neutral), not "unset". */
  teamTactic: TeamTacticCodeValue | null;
  freeKickTakerId?: number | null;
  penaltyTakerId?: number | null;
  substitutions: TacticsSubstitution[] | null;
  instructions: TacticsInstructions | null;
  submittedAt: string;
  presetId: number | null;
}

interface TacticsResponse {
  homeTactics: Tactics | null;
  awayTactics: Tactics | null;
}

interface Preset {
  id: number;
  teamId: number;
  name: string;
  isDefault: boolean;
  isYouth?: boolean;
  formation: string;
  lineup: Record<string, number>;
  /** `null` = the preset also stores "no team tactic". */
  teamTactic: TeamTacticCodeValue | null;
  freeKickTakerId?: number | null;
  penaltyTakerId?: number | null;
  substitutions: TacticsSubstitution[] | null;
  instructions: TacticsInstructions | null;
  createdAt: string;
  updatedAt: string;
}

interface CreatePresetPayload {
  name: string;
  formation: string;
  lineup: Record<string, number>;
  isDefault: boolean;
  isYouth?: boolean;
  teamTactic?: TeamTacticCodeValue | null;
  freeKickTakerId?: number | null;
  penaltyTakerId?: number | null;
  substitutions: TacticsSubstitution[] | null;
  instructions: TacticsInstructions | null;
}

interface League {
  id: number;
  name: string;
  country?: string;
  tier: number;
  tierDivision: number;
  /** Per-league capacity and cut-offs; the standings need them to draw zones. */
  maxTeams?: number;
  promotionSlots?: number;
  playoffSlots?: number;
  relegationSlots?: number;
}

/** One step in the league pyramid navigation strip. */
export interface LeagueNeighbour {
  id: number;
  name: string;
  country?: string;
  tier: number;
  tierDivision: number;
}

/** Where a league sits in the pyramid, plus its four neighbours. */
export interface LeagueContext {
  league: LeagueNeighbour;
  /** Deepest tier number, so the header can print "level 4 of 4". */
  tierCount: number;
  /** How many leagues share this tier, so the header can print "49 of 64". */
  divisionsInTier: number;
  prev: LeagueNeighbour | null;
  next: LeagueNeighbour | null;
  up: LeagueNeighbour | null;
  down: LeagueNeighbour | null;
}

/**
 * The promotion / relegation cut-offs a league actually uses.
 *
 * These are per-league columns, not constants. The standings used to hard-code
 * "position 1 promotes, 2 is a playoff, 9-12 play out, 13+ go down", which is
 * wrong for any league whose slot counts differ from the defaults — and it
 * marked position 2 green although the engine only promotes the champion.
 */
export interface LeagueSlots {
  maxTeams: number;
  promotionSlots: number;
  playoffSlots: number;
  relegationSlots: number;
}

/**
 * One club's squad condition inside a league.
 *
 * `position` is the standings rank, not a row index — the board is sorted by
 * the same key as the standings table so the two always agree about who is
 * above whom.
 */
export interface LeagueTeamStatus {
  teamId: number;
  teamName: string;
  position: number;
  /** Red cards shown this season (not the live suspension count). */
  redCards: number;
  /** Squad members carrying an injury right now. */
  injured: number;
  /** Squad members currently offered on the market. */
  listed: number;
  /** Players who joined via a completed transfer inside the window. */
  joined: number;
  /** Players who left via a completed transfer inside the window. */
  left: number;
}

/** The condition board plus the two facts needed to read it honestly. */
export interface LeagueTeamStatusBoard {
  items: LeagueTeamStatus[];
  /** Season the card/injury counts were taken from. */
  season: number;
  /** How many days back `joined` / `left` reach. */
  transferWindowDays: number;
}

/**
 * One row of a league leaderboard: the player, the club they played for when
 * the season was played, and the single number the board is ranked by.
 *
 * `position` is the formation slot the player was recruited for and is null
 * for most bots, so the UI must not rely on it being present.
 */
export interface LeagueBoardEntry {
  playerId: number;
  name: string;
  position: string | null;
  teamId: number | null;
  teamName: string | null;
  value: number;
  appearances: number;
  isReleased?: boolean;
}

/** Same row shape, but the value is a booking tally split by colour. */
export interface LeagueCardEntry extends Omit<LeagueBoardEntry, "value"> {
  yellow: number;
  red: number;
}

/**
 * One club's season, as far as the pitch is concerned.
 *
 * `shots` / `fouls` are per match. `possession` and `conversion` are ratios in
 * 0..1 and are null when the denominator is zero — showing 0% would read as
 * "tried and failed" rather than "no data".
 *
 * There is no pass accuracy here: the engine does not count passes.
 */
export interface LeagueTeamStatsRow {
  teamId: number;
  name: string;
  played: number;
  goalsFor: number;
  goalsAgainst: number;
  possession: number | null;
  shots: number | null;
  shotsOnTarget: number | null;
  conversion: number | null;
  fouls: number | null;
  /** Season totals summed from the players' season rows, not per match. */
  assists: number;
  tackles: number;
  yellow: number;
  red: number;
}

export interface LeagueRecordMatch {
  matchId: number;
  homeTeamName: string;
  awayTeamName: string;
  homeScore: number;
  awayScore: number;
}

export interface LeagueAttendanceRecord extends LeagueRecordMatch {
  attendance: number;
}

export interface LeagueGoalRecord {
  matchId: number;
  playerName: string;
  minute: number;
  second: number;
}

export interface LeagueStatsRecords {
  biggestWin: LeagueRecordMatch | null;
  mostGoals: LeagueRecordMatch | null;
  fastestGoal: LeagueGoalRecord | null;
  latestGoal: LeagueGoalRecord | null;
  topAttendance: LeagueAttendanceRecord | null;
}

export interface LeagueStats {
  /** Season the numbers belong to — the one the game clock is in by default. */
  season: number;
  /** Every season that has fixtures, newest first, plus the current one. */
  seasons: number[];
  leaderboards: {
    goals: LeagueBoardEntry[];
    assists: LeagueBoardEntry[];
    saves: LeagueBoardEntry[];
    tackles: LeagueBoardEntry[];
  };
  teams: LeagueTeamStatsRow[];
  records: LeagueStatsRecords;
  discipline: { yellow: number; red: number; injuries: number };
}

/** The four boards a season can be read through. */
export type LeagueBoardMetric =
  | "goals"
  | "assists"
  | "saves"
  | "tackles"
  | "cards";

/**
 * One board in full — what "see all" on the data page opens.
 *
 * The server decides which array carries the rows: `entries` for
 * goals/assists/saves, `cardEntries` for discipline. `total` is the size of
 * the list the caller is not seeing when `limit` is smaller.
 */
export interface LeagueMatchTeamRef {
  id: number;
  name: string;
}

export interface LeagueMatchSummary {
  id: number;
  leagueId: number;
  season: number;
  week: number;
  round: number | null;
  status: MatchStatus;
  type: string;
  scheduledAt: string;
  homeScore: number | null;
  awayScore: number | null;
  currentMinute?: number | null;
  homeTeam: LeagueMatchTeamRef;
  awayTeam: LeagueMatchTeamRef;
}

export interface LeagueSeasonProgress {
  season: number;
  week: number;
  current: number;
  total: number;
  completed: number;
}

export interface LeagueOverview {
  league: League;
  context: LeagueContext;
  standings: Standing[];
  progress: LeagueSeasonProgress;
  lastMatchweek: number | null;
  nextMatchweek: number | null;
  lastRound: number | null;
  nextRound: number | null;
  lastMatchday: LeagueMatchSummary[];
  nextMatchday: LeagueMatchSummary[];
  hasLiveMatch: boolean;
}

export interface LeagueFixtures {
  league: League;
  season: number;
  hasLiveMatch: boolean;
  matches: LeagueMatchSummary[];
}

export interface LeagueBoard {
  season: number;
  seasons: number[];
  metric: LeagueBoardMetric;
  entries: LeagueBoardEntry[];
  cardEntries: LeagueCardEntry[];
  total: number;
}

interface PlayerSkills {
  physical: Record<string, number>;
  technical: Record<string, number>;
  mental: Record<string, number>;
  setPieces: Record<string, number>;
}

interface Player {
  id: number;
  teamId: number | null;
  motherClubId?: number | null;
  motherClubName?: string | null;
  previousClubId?: number | null;
  previousClubName?: string | null;
  previousClubDays?: number | null;
  isMotherClub?: boolean;
  /** Canonical game-day when the player joined his current club (from academy entry for youth graduates). */
  joinedTeamDay?: number | null;
  /** Whole game-days elapsed since `joinedTeamDay`; null for free agents. */
  daysAtClub?: number | null;
  name: string;
  /** Romanized / Pinyin name for non-Latin players (e.g. "Zhang Weihao"). */
  latinName?: string | null;
  nationality?: string;
  country?: string;
  /** [RFC 0001] Replaced by `createdDay`. Kept optional for backward compat. */
  birthday?: string;
  /** [RFC 0001] Absolute game-day on which the player was created. */
  createdDay?: number;
  age: number;
  ageDays: number;
  isYouth: boolean;
  isGoalkeeper: boolean;
  overall: number;
  pwi: number;
  pwiDisplay: string;
  position?: string | null;
  /** Manager-assigned shirt number (1-99); null until assigned. */
  shirtNumber?: number | null;
  teamName?: string;
  onTransfer: boolean;
  currentSkills: PlayerSkills;
  potentialSkills: PlayerSkills;
  potentialAbility: number;
  /** 0-20 potential level on the skill scale; null while fogged. */
  potentialLevel: number | null;
  /** [RFC 0001] Optional; legacy field from when youth had a separate
   *  `isPromoted` boolean. After unification this is always false; the
   *  player is "youth" iff `isYouth === true`. */
  isPromoted?: boolean;
  /** [RFC 0001] Youth academy reveal state. `[]` for senior players. */
  revealLevel?: number;
  revealedSkills?: string[];
  potentialRevealed?: boolean;
  joinedAt?: string | null;
  abilities?: string[];
  experience: number;
  form: number;
  stamina: number;
  currentWage: number;
  /** Legacy v1 single-specialty (deprecated; use coreSpecialty). */
  specialty?: string;
  /** v3 core specialty code. NULL = no specialty (60% of players). */
  coreSpecialty?: string | null;
  /** v3 tier (DIAMOND / GOLD / SILVER); meaningless if coreSpecialty is NULL but always set. */
  coreSpecialtyTier?: "DIAMOND" | "GOLD" | "SILVER";
  // Injury surface — populated by the Medical module.
  currentInjuryValue?: number;
  injuryType?: "muscle" | "ligament" | "joint" | "head" | "other" | null;
  injuryState?: "minor" | "severe" | null;
  injuredAt?: string | null;
  /** Doctor-adjusted estimate from the API, when available. */
  estimatedRecoveryDays?: number;
  /** Current-season yellow cards across competitions. */
  yellowCards?: number;
  /** Current-season red cards across competitions. */
  redCards?: number;
  /** Active yellow cards accumulated toward the 3-yellow suspension threshold (0-2). */
  activeYellowCards?: number;
  /** Remaining official matches the player is suspended for (0 = eligible). */
  suspendedMatches?: number;
}

export interface PlayerInjuryStatus {
  playerId: number;
  playerName: string;
  isInjured: boolean;
  currentInjuryValue: number;
  injuryType?: string;
  injuryState?: "minor" | "severe" | null;
  injuredAt?: string;
  /** Single deterministic estimate in days. */
  estimatedRecoveryDays?: number;
}

export interface InjuryHistoryEntry {
  id: number;
  injuryType: string;
  severity: number;
  estimatedDays: number;
  occurredAt: string;
  recoveredAt?: string;
  isRecovered: boolean;
  matchId?: number | null;
  opponentName?: string | null;
}

export interface TeamDoctor {
  id: number;
  name: string;
  level: number;
  recoveryBonus: number;
  contractExpiry: string;
  nationality?: string;
}

interface PlayerListResponse {
  items: Player[];
  meta: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}

interface PlayerEvent {
  id: string;
  playerId: number;
  season: number;
  date: string;
  eventType: string;
  icon?: string;
  titleKey?: string;
  matchId?: number;
  titleData?: Record<string, any>;
  details?: any;
}

export interface PlayerMatchLogEntry {
  matchId: number;
  season: number;
  round: number | null;
  scheduledAt: string;
  /** `league` | `cup` | `friendly` | `playoff` | ... */
  matchType: string;
  isHome: boolean;
  /** Both club names, so a row can render "home vs away". */
  homeTeamName: string;
  awayTeamName: string;
  /** Goals per side, null while the match has not been played. */
  homeScore: number | null;
  awayScore: number | null;
  opponentName: string;
  opponentShortCode: string | null;
  teamScore: number | null;
  opponentScore: number | null;
  result: "win" | "draw" | "loss" | "pending";
  /** Recorded events the player has in this match. */
  eventCount: number;
  /** Mean engine power rating (0-20+) for the match; null if unknown. */
  rating?: number | null;
}

export interface PlayerMatchLog {
  items: PlayerMatchLogEntry[];
  /** Every season the player has a recorded match in, newest first. */
  seasons: number[];
}

/**
 * One row per (league, season) the player has competition stats for.
 * `leagueId` / `leagueName` are nullable because cup / youth matches
 * have null leagueId (see migration 1736000000000). The FE labels
 * null-league rows as "Cup" / "Youth" depending on the project's
 * competition structure.
 */
export interface PlayerSeasonStatsEntry {
  leagueId: number | null;
  leagueName: string | null;
  // Explicit league/cup/youth/other discriminator. The
  // API returns it explicitly so the FE never has to
  // infer the bucket from the null-state of `leagueId`.
  // See migration 1737000000000 in api/src/database
  // /migrations and `CompetitionType` in `@goalxi/database`.
  competitionType: "LEAGUE" | "CUP" | "YOUTH" | "OTHER";
  season: number;
  teamId: number;
  teamName: string;
  goals: number;
  assists: number;
  tackles: number;
  yellowCards: number;
  redCards: number;
  appearances: number;
  starts: number;
  substituteAppearances: number;
}

export interface PlayerCareerStats {
  goals: number;
  assists: number;
  tackles: number;
  yellowCards: number;
  redCards: number;
  appearances: number;
  starts: number;
  substituteAppearances: number;
  /** Count of distinct (league, season) rows - a player who played in
   * two leagues in the same season counts as 2. */
  seasonsPlayed: number;
}

export interface PlayerSeasonStats {
  playerId: number;
  playerName: string;
  seasons: PlayerSeasonStatsEntry[];
  career: PlayerCareerStats;
}

interface MatchTeam {
  id: number;
  name: string;
  logo: string | null;
  moraleLevel?: number;
  powerRating?: number;
}

/**
 * Match status enum mirrored from `@goalxi/database`'s `MatchStatus`.
 * Kept in the web layer (rather than imported from the database package)
 * because the web bundle should not pull in server-side entity types.
 *
 * IMPORTANT: keep this in lockstep with `libs/database/src/entities/match.entity.ts`.
 * A drift here is a silent runtime bug — `match.status === MATCH_STATUS.COMPLETED`
 * would always be false and the report page would render the pre-match
 * card instead of the post-match chrome (the B10 hazard from the live /
 * report page review). The TypeScript type below means TS will flag any
 * `match.status === 'complete'` typo on the spot, but it can't catch a
 * drift between this file and the database enum — keep them in sync by
 * hand.
 */
export const MATCH_STATUS = {
  SCHEDULED: "scheduled",
  TACTICS_LOCKED: "tactics_locked",
  IN_PROGRESS: "in_progress",
  COMPLETED: "completed",
  CANCELLED: "cancelled",
} as const;

export type MatchStatus = (typeof MATCH_STATUS)[keyof typeof MATCH_STATUS];

interface Match {
  id: number;
  homeTeamId: number;
  awayTeamId: number;
  homeTeam: MatchTeam;
  awayTeam: MatchTeam;
  homeScore: number | null;
  awayScore: number | null;
  status: MatchStatus;
  scheduledAt: string;
  round?: number;
  /**
   * Live clock for an `in_progress` match, in in-game minutes. The list
   * endpoint computes it from the wall-clock anchors, so the dashboard card
   * can print a real minute instead of falling back to the round number.
   * Absent for scheduled/completed rows.
   */
  currentMinute?: number | null;
  /**
   * League display name, returned by `GET /matches/:id` (null for cup ties
   * and for matches whose league row was deleted). Used by the match info
   * card so a league fixture doesn't fall back to the generic "League" label.
   */
  leagueName?: string | null;
  leagueId: number;
  season: number;
  week: number;
  venue: string | null;
  /** [RFC 0001] Whether the match tactics are locked. */
  tacticsLocked?: boolean;
  /** Whether the home team has submitted tactics for this match (populated by list endpoint). */
  homeTacticsSet?: boolean;
  /** Whether the away team has submitted tactics for this match (populated by list endpoint). */
  awayTacticsSet?: boolean;
  /** [RFC 0001] Discriminator: league | cup | playoff | tournament | friendly | etc. */
  type?: string;
  /** True when tied matches proceed to extra time and penalty shootout. */
  requiresWinner?: boolean;
  /** True for RFC 0002 youth academy matches. */
  isYouth?: boolean;
  youthKind?: "academy" | "sparring" | null;
  /** [RFC 0001] Youth league id when type === youth_league. */
  youthLeagueId?: number | null;
  /**
   * Cup context, populated by `GET /matches/:id` only when
   * `type === 'cup'`. `null` for league matches and for list
   * responses. The FE uses this to render the "View bracket"
   * link on the cup match detail page.
   */
  cupId?: number | null;
  cupRound?: number | null;
  /**
   * Forfeit flags — set when the match never simulated (e.g. one team
   * showed up below the min-player threshold). Simulator emits no
   * SNAPSHOT events for forfeit matches, so the match page must check
   * these flags to avoid rendering submitted lineups as if they had
   * actually played.
   */
  homeForfeit?: boolean;
  awayForfeit?: boolean;
  /**
   * Match-day weather. Populated by the match scheduler at tactics-lock
   * time (so it may exist even for `scheduled` matches that haven't
   * simulated yet), and is the source of truth for the right-column
   * info card on the match page.
   */
  weather?: WeatherType | null;
  /** Venue capacity, used for the attendance fill percentage. */
  capacity?: number | null;
  /**
   * The venue stadium's own id — what its page is addressed by. Read from the
   * stadium row, so a neutral-venue final links to the host club's ground
   * rather than to either finalist.
   */
  stadiumId?: number | null;
  /** Gate receipts for this match (home fixtures only). */
  ticketRevenue?: number | null;
  /** Match-day attendance (home crowd). Only meaningful for completed
   *  matches; `null` for scheduled / in_progress fixtures. */
  attendance?: number | null;
  /** 7-tier pre-match fan expectation for competitive senior fixtures. */
  homeFanExpectation?: FanExpectationValue | null;
  awayFanExpectation?: FanExpectationValue | null;
}

interface MatchEvent {
  id: string;
  matchId: number;
  /**
   * Engine simulation tick. Per-half: 1H ticks 1..45, 2H ticks
   * 46..90 (with the 2H kickoff landing at `46` by engine
   * convention regardless of how much 1H stoppage was played).
   * Kept on the wire for back-compat with the existing 5-min
   * snapshot cadence and the legacy `formatMatchMinute` /
   * i18n `45'+1'""` formatter — see `clockSeconds` below for the
   * in-game clock that the timeline should prefer when present.
   */
  minute: number;
  /** Second within the engine `minute` (0 for snapshots and the
   *  current 5-min cadence; future mid-minute work will randomize
   *  this for goals / fouls). */
  second: number;
  /**
   * In-game clock at the moment the event was emitted, in seconds
   * (0 = 0'0", 2700 = 45'0", 5400 = 90'0", 6300 = 105'0",
   * 7200 = 120'0"). Populated by the simulator since the
   * `clockSeconds-2026` deploy; older rows have it `undefined`
   * and the timeline helpers fall back to `minute * 60 + second`.
   *
   * Why it exists: the engine's `minute` is per-half, so a 2H
   * kickoff lands at engine `minute: 46` but the in-game clock
   * is 45'0" (clockSeconds 2700). Same for the 1H whistle at
   * engine `minute: 45 + N1` (in-game 45+N1'0"). With
   * `clockSeconds`, the FE can group boundary events at the
   * same in-game instant (e.g. 1H whistle + 2H kickoff when
   * N1=0) and disambiguate by `type` / `period`.
   */
  clockSeconds?: number;
  type: string;
  typeName: string;
  teamId?: number;
  /**
   * Numeric player id (matches the `int` column on `match_event.player_id`).
   * The previous `string` typing lied to consumers; the engine's
   * `MatchEventEntity.playerId` is `number`, so any client code that treats
   * it as a string (e.g. `.slice()`) will throw the moment a real
   * substitution / goal lands. Use `String(playerId)` before string ops.
   */
  playerId?: number;
  /**
   * The second player an event is about, when the engine names one: the
   * assisting player on a goal, the interceptor on a `turnover`
   * (`engine/src/engine/match.engine.ts` sets it to the player who won
   * the ball). Absent for events that concern one player only — cards,
   * injuries, saves, kickoff.
   *
   * The serializer also resolves it into the readable `data.assistName`,
   * but ids are the only stable key: names are not unique and are
   * re-rendered per locale in commentary.
   */
  relatedPlayerId?: number;
  data?: any;
  description?: string;
  eventType?: string;
  eventData?: any;
  isHome?: boolean;
  /**
   * RFC 0003 — Specialty Attribution. Per-event list of which
   * player specialties actually moved a multiplier on this event.
   * Missing or `[]` for the ~90% of events that have no specialty
   * effect. The engine guarantees at most one entry has
   * `isPrimary: true` (D8) and that primary entries come first
   * (index 0) so the FE can just read `events[0]` for the headline
   * attribution.
   *
   * The `multiplier` field is the tier-scaled final value
   * (e.g. 1.143 for Gold 1.10). **Player-facing code must never
   * display this decimal directly** (D9) — use the
   * `formatSpecialtyBonus` helper from
   * `@/lib/specialty-bonus` to render "+14% 效果" instead.
   */
  specialtyContributions?: SpecialtyContribution[];
  /**
   * RFC 0002 — Two-Axis Event Coding. The new
   * (eventClassId, outcomeId, outcomeCode) tuple. Optional
   * because rows from before Phase 2 only have the legacy
   * `typeName` string. Readers MUST fall back to `typeName`
   * when these are null/undefined.
   *
   * - `eventClassId`: SMALLINT into `event_class_def` (1-17 used)
   * - `outcomeId`:    SMALLINT into `event_outcome_def` (1-28 used);
   *                   null when the class has no outcome (KICKOFF,
   *                   OWN_GOAL, etc.) or when the engine didn't
   *                   determine one
   * - `outcomeCode`:  stable string ('GOAL', 'SAVE', 'YELLOW', ...);
   *                   null when `outcomeId` is null
   */
  eventClassId?: number | null;
  outcomeId?: number | null;
  outcomeCode?: string | null;
}

/**
 * Mirrors `SpecialtyContribution` in
 * `libs/database/src/types/match-event-data.ts`. Kept in sync
 * manually because `web/` doesn't import from `@goalxi/database`
 * for types — it goes through the wire format.
 */
export type SpecialtyContributionKind =
  | "signature"
  | "combo"
  | "counter"
  | "override"
  | "negative";

export interface SpecialtyContribution {
  playerId: number;
  specialtyCode: string;
  tier: "DIAMOND" | "GOLD" | "SILVER";
  effectKey: string;
  multiplier: number;
  role: string;
  isPrimary: boolean;
  kind?: SpecialtyContributionKind;
  scenarioCode?: string;
  isNegative?: boolean;
  decisive?: boolean;
  partnerPlayerId?: number;
}

interface MatchTeamStats {
  id: string;
  matchId: number;
  teamId: number;
  possession: number | null;
  shots: number;
  shotsOnTarget: number;
  corners: number;
  fouls: number;
  yellowCards: number;
  redCards: number;
  /**
   * Possession as a 0-100 percentage (e.g. "46.67"). Backend serialises
   * this as a string to preserve the 2-decimal precision — keep the
   * type permissive (`string | number`) so the page doesn't crash on
   * historical rows where the value may already be a number.
   */
  possessionPercentage?: string | number;
  freeKicks?: number;
  penalties?: number;
  penaltyGoals?: number;
  laneStrengthAverages?: {
    left: { attack: number; defense: number; possession: number };
    center: { attack: number; defense: number; possession: number };
    right: { attack: number; defense: number; possession: number };
  };
}

/**
 * Event-derived counters. `xG` and `passAccuracy` used to live here; the
 * engine records neither (no shot-quality data, no pass counting), so both
 * were hardcoded zeros and have been dropped from the API.
 */
interface ComputedStats {
  goals: number;
  saves: number;
  tackles: number;
  interceptions: number;
  clearances: number;
}

interface MatchStatsRes {
  matchId: number;
  homeTeamStats: MatchTeamStats;
  awayTeamStats: MatchTeamStats;
  homeComputed: ComputedStats;
  awayComputed: ComputedStats;
}

interface MatchEventsResponse {
  matchId: number;
  currentMinute: number;
  totalMinutes: number;
  isComplete: boolean;
  events: MatchEvent[];
  currentScore: { home: number; away: number };
  stats: { home: MatchTeamStats; away: MatchTeamStats } | null;
}

interface MatchListResponse {
  data: Match[];
  meta: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}

interface RecentMatch {
  /** The match row id, so the form chips can open the report. */
  matchId: number;
  result: "W" | "D" | "L";
  homeScore: number;
  awayScore: number;
  opponentName: string;
  isHome: boolean;
  scheduledAt: string;
}

interface Standing {
  position: number;
  teamId: number;
  teamName: string;
  leagueId: number;
  season: number;
  played: number;
  points: number;
  wins: number;
  draws: number;
  losses: number;
  goalsFor: number;
  goalsAgainst: number;
  goalDifference: number;
  recentMatches?: RecentMatch[];
}

function getToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem("goalxi_token");
}

function setToken(token: string): void {
  if (typeof window === "undefined") return;
  localStorage.setItem("goalxi_token", token);
}

function removeToken(): void {
  if (typeof window === "undefined") return;
  localStorage.removeItem("goalxi_token");
}

/**
 * Error thrown by every API helper in this file.
 *
 * Callers that only read `message` keep working (`ApiError extends Error`);
 * callers that care about *why* can branch on `status`:
 *   429 -> back off, honour `retryAfterSeconds`
 *   503 -> service degraded, keep showing stale data
 *   0   -> network failure or client-side timeout (no response at all)
 */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/** Client-side ceiling. The API's own statement timeout is 10s, so this is
 *  long enough for a slow-but-alive backend and short enough that a stalled
 *  request does not hang a page forever. */
const REQUEST_TIMEOUT_MS = 15_000;
/** Only these methods are safe to replay: no server-side state changes. */
const RETRYABLE_METHODS = new Set(["GET", "HEAD"]);
/** "Momentarily unavailable", not "your request is wrong". */
const RETRYABLE_STATUS = new Set([502, 503, 504]);
const RETRY_DELAY_MS = 250;

function parseRetryAfter(value: string | null): number | undefined {
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds;
  const date = Date.parse(value);
  if (Number.isFinite(date)) {
    return Math.max(0, Math.ceil((date - Date.now()) / 1000));
  }
  return undefined;
}

async function toApiError(response: Response): Promise<ApiError> {
  const retryAfterSeconds = parseRetryAfter(
    response.headers.get("Retry-After"),
  );
  const contentType = response.headers.get("content-type") ?? "";
  let message = "";

  if (contentType.includes("application/json")) {
    const data = await response.json().catch(() => null);
    const raw = data?.message;
    message = Array.isArray(raw)
      ? raw.join("; ")
      : typeof raw === "string"
        ? raw
        : "";
  } else {
    // Cloudflare's 429/503 pages are HTML. Calling .json() on them throws a
    // SyntaxError that masks the real status, so drain the body instead.
    await response.text().catch(() => undefined);
  }

  if (!message) {
    if (response.status === 429) {
      message = "Too many requests. Please slow down and try again shortly.";
    } else if (response.status === 503) {
      message = "Service is temporarily unavailable. Please retry shortly.";
    } else {
      message = response.statusText || `Error ${response.status}`;
    }
  }

  return new ApiError(message, response.status, retryAfterSeconds);
}

async function request<T>(
  endpoint: string,
  options: RequestInit = {},
): Promise<T> {
  const token = getToken();
  const headers: HeadersInit = {
    "Content-Type": "application/json",
    ...options.headers,
  };

  if (token) {
    (headers as Record<string, string>)["Authorization"] = `Bearer ${token}`;
  }

  const method = (options.method ?? "GET").toUpperCase();
  // A caller-supplied signal means "I control cancellation" — never replay.
  // Safe to replay idempotent requests; a caller-aborted request is
  // rethrown before the retry check below.
  const canRetry = RETRYABLE_METHODS.has(method);

  for (let attempt = 0; ; attempt++) {
    let response: Response;

    try {
      response = await fetch(`${API_BASE_URL}${endpoint}`, {
        ...options,
        headers,
        // Always enforce the client timeout, even when the caller passes its
        // own signal for cancellation.
        signal: options.signal
          ? AbortSignal.any([options.signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)])
          : AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      // Caller cancelled (e.g. effect cleanup / navigation): propagate the
      // AbortError untouched so callers can ignore it. Never report it as a
      // timeout.
      if (options.signal?.aborted) {
        throw error;
      }
      // No response at all: DNS failure, connection reset, or our timeout.
      if (canRetry && attempt === 0) {
        await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
        continue;
      }
      const timedOut =
        error instanceof DOMException && error.name === "TimeoutError";
      throw new ApiError(
        timedOut
          ? "The request timed out. Check your connection and try again."
          : "Network error. Check your connection and try again.",
        0,
      );
    }

    if (response.ok) {
      const text = await response.text();
      if (!text) return null as T;
      return JSON.parse(text) as T;
    }

    if (canRetry && attempt === 0 && RETRYABLE_STATUS.has(response.status)) {
      // Drain before retrying so the connection can be reused.
      await response.text().catch(() => undefined);
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
      continue;
    }

    throw await toApiError(response);
  }
}

// ============================================================================
// Team tactics (GET /game/team-tactics)
// ============================================================================

/**
 * The five team tactics, mirroring `TeamTacticCode` in
 * `libs/database/src/constants/team-tactics.constants.ts`.
 *
 * Declared here rather than imported: `web` has no `@goalxi/database`
 * dependency, and adding one would pull TypeORM entities into the client
 * bundle. Only these five strings can drift; the requirement table and the
 * slot → family map are served by the API precisely so they cannot.
 *
 * `null` (not `undefined`) is "no tactic" — a real choice, not a missing
 * value, which is why the editor always sends it explicitly.
 */
export type TeamTacticCodeValue =
  | "possession"
  | "high_press"
  | "counter"
  | "central"
  | "wings";

export const TEAM_TACTIC_CODES: readonly TeamTacticCodeValue[] = [
  "possession",
  "high_press",
  "counter",
  "central",
  "wings",
];

/** Same union as `PositionFamily` in `@goalxi/database`. */
export type PositionFamilyCode =
  | "GK"
  | "CB"
  | "FB"
  | "DM"
  | "CM"
  | "AM"
  | "W"
  | "CF";

/**
 * One clause of a tactic's requirement: `count` slots must belong to any of
 * `families`. A slot can satisfy at most one clause of the same tactic.
 */
export interface TeamTacticRequirement {
  families: PositionFamilyCode[];
  count: number;
}

export interface TeamTacticDefinition {
  code: string;
  requirements: TeamTacticRequirement[];
}

export interface TeamTacticsResponse {
  tactics: TeamTacticDefinition[];
  /** Slot key (canonical or legacy) → family. */
  families: Record<string, PositionFamilyCode>;
  /** Display order for the tally; excludes `GK`. */
  familyOrder: PositionFamilyCode[];
}

/**
 * Public projection of another user — what `/managers/[id]` is allowed
 * to render. Deliberately narrower than `User`: the API serves a
 * white-listed DTO, so `email` / `timezone` / `role` never cross the
 * wire and must not be added here.
 */
export interface ManagerPublic {
  id: string;
  username: string;
  /** `nickname` when set, otherwise `username` — resolved server-side. */
  displayName: string;
  avatar: string | null;
  bio: string | null;
  supporterLevel: number;
  joinedAt: string;
  /** Shared BOT-manager account; its profile cannot receive mail. */
  isBot: boolean;
}

// ============================================================================
// Mail (private messages + system notices)
// ============================================================================

export type MailThreadKind = "DIRECT" | "SYSTEM";
export type MailSeverity = "info" | "warning" | "critical";
export type MailThreadFilter = "all" | "unread" | "direct" | "system";
export type MailReferenceType = "PLAYER" | "MATCH";
export type MailSenderRole = "USER" | "SYSTEM";
export type MailPermissionReason =
  | "self"
  | "recipient_not_found"
  | "recipient_is_bot"
  | "blocked"
  | null;

export interface MailUser {
  id: string;
  username: string;
  displayName: string;
  avatar: string | null;
  deleted: boolean;
}

export interface MailParticipant extends MailUser {
  unreadCount: number;
}

export interface MailReference {
  type: MailReferenceType;
  /** Player id (numeric string) or match id (numeric string). */
  id: string;
  label: string;
  ordinal: number;
}

export interface MailMessage {
  id: string;
  threadId: number;
  senderId: string | null;
  senderRole: MailSenderRole;
  sender: MailUser | null;
  body: string;
  references: MailReference[];
  createdAt: string;
}

export interface MailThreadSummary {
  id: number;
  kind: MailThreadKind;
  severity: MailSeverity;
  subject: string;
  preview: string;
  messageCount: number;
  lastMessageAt: string;
  createdAt: string;
  unreadCount: number;
  canReply: boolean;
  otherParticipant: MailParticipant | null;
}

export interface MailThreadListMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  unreadCount: number;
}

export interface MailThreadListResponse {
  items: MailThreadSummary[];
  meta: MailThreadListMeta;
}

export interface MailThreadDetailResponse {
  thread: MailThreadSummary;
  /** Oldest → newest inside the page. */
  messages: MailMessage[];
  hasMore: boolean;
  nextBefore: string | null;
}

export interface MailCreateThreadResponse {
  threadId: number;
  messageId: string;
  /** false when an existing 1:1 thread was reused. */
  created: boolean;
}

export interface MailSendMessageResponse {
  message: MailMessage;
  thread: MailThreadSummary;
}

export interface MailUnreadCountResponse {
  count: number;
}

export interface MailMarkReadResponse {
  threadId: number;
  unreadCount: number;
}

export interface MailMarkAllReadResponse {
  updated: number;
}

export interface MailBlockResponse {
  blocked: boolean;
}

export interface MailBlocksResponse {
  items: MailUser[];
}

export interface MailPermissionResponse {
  canSend: boolean;
  reason: MailPermissionReason;
}

export interface RegisterPayload {
  username: string;
  password: string;
  email?: string;
  teamName: string;
  country?: string;
  province?: string;
  bio?: string;
  preferredLanguage?: string;
}

export interface AvailabilityResponse {
  usernameAvailable: boolean;
  emailAvailable: boolean;
  teamNameAvailable: boolean;
}

export const api = {
  auth: {
    login: async (account: string, password: string): Promise<LoginResponse> => {
      const data = await request<LoginResponse>("/auth/email/login", {
        method: "POST",
        body: JSON.stringify({ account, password }),
      });
      setToken(data.accessToken);
      return data;
    },

    checkAvailability: async (params: {
      username?: string;
      email?: string;
      teamName?: string;
    }): Promise<AvailabilityResponse> => {
      const qs = new URLSearchParams();
      if (params.username?.trim()) qs.set("username", params.username.trim());
      if (params.email?.trim()) qs.set("email", params.email.trim());
      if (params.teamName?.trim()) qs.set("teamName", params.teamName.trim());
      return request<AvailabilityResponse>(
        `/auth/check-availability?${qs.toString()}`,
      );
    },

    register: async (payload: RegisterPayload): Promise<RegisterResponse> => {
      return request<RegisterResponse>("/auth/email/register", {
        method: "POST",
        body: JSON.stringify(payload),
      });
    },

    logout: async (): Promise<void> => {
      try {
        await request("/auth/logout", { method: "POST" });
      } finally {
        removeToken();
      }
    },

    refresh: async (refreshToken: string): Promise<LoginResponse> => {
      const data = await request<LoginResponse>("/auth/refresh", {
        method: "POST",
        body: JSON.stringify({ refreshToken }),
      });
      setToken(data.accessToken);
      return data;
    },
  },

  /**
   * Onboarding endpoints. The register flow kicks off the team
   * claim asynchronously (see `AuthService.register`), so after
   * `auth.register` returns the frontend should poll `getState()`
   * until `status === 'active'` and `hasTeam === true`, then
   * route the user to `/dashboard`.
   *
   * `claim()` is a manual retry — useful if the user has been
   * stuck in PROCESSING for too long (e.g. the orchestrator worker
   * was down during register).
   */
  onboarding: {
    getState: async (): Promise<OnboardingState> => {
      return request<OnboardingState>("/onboarding/state");
    },
    claim: async (): Promise<{ enqueued: true }> => {
      return request<{ enqueued: true }>("/onboarding/claim", {
        method: "POST",
      });
    },
  },

  users: {
    me: async (): Promise<User> => {
      return request<User>("/users/me");
    },
    /**
     * Owner-only profile update. The server resolves the user id
     * from the JWT, so callers never send a target id and cannot
     * impersonate someone else. Returns the freshly-written
     * `User` so callers can swap it into `AuthContext` without a
     * second round-trip.
     */
    updateMe: async (data: UpdateMyProfilePayload): Promise<User> => {
      return request<User>("/users/me", {
        method: "PATCH",
        body: JSON.stringify(data),
      });
    },
    /**
     * Rotate the current user's password. Other-device sessions
     * are killed server-side; the current session stays alive
     * (see `UserService.changePassword`). Returns `void` because
     * the caller usually follows up with a navigation, not a
     * refetch.
     */
    changePassword: async (data: {
      currentPassword: string;
      newPassword: string;
    }): Promise<void> => {
      await request<void>("/users/me/change-password", {
        method: "POST",
        body: JSON.stringify(data),
      });
    },
    /**
     * Uploads an avatar and returns the updated user.
     *
     * Like `teams.uploadLogo` this bypasses `request()`: that helper pins
     * `Content-Type: application/json`, which would drop the multipart boundary
     * and make the server see a malformed body. The browser has already cropped
     * and encoded the picture to 256×256 WebP, so nothing is resized here.
     */
    uploadAvatar: async (file: File): Promise<User> => {
      const token = getToken();
      const body = new FormData();
      body.append("file", file);

      const response = await fetch(`${API_BASE_URL}/users/me/avatar`, {
        method: "POST",
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        body,
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => null);
        const message =
          errorData?.message ||
          response.statusText ||
          `Error ${response.status}`;
        throw new Error(Array.isArray(message) ? message.join(", ") : message);
      }

      return (await response.json()) as User;
    },
  },

  teams: {
    getById: async (id: number | string): Promise<Team> => {
      return request<Team>(`/teams/${id}`);
    },
    getSummary: async (id: number | string): Promise<TeamSummary> => {
      return request<TeamSummary>(`/teams/${id}/summary`);
    },
    getByUser: async (
      userId: string,
      options?: { signal?: AbortSignal },
    ): Promise<Team> => {
      return request<Team>(
        `/teams/user/${userId}`,
        options ? { signal: options.signal } : undefined,
      );
    },
    update: async (
      id: number | string,
      data: Partial<
        Pick<
          Team,
          | "name"
          | "logoUrl"
          | "jerseyColorPrimary"
          | "jerseyColorSecondary"
          | "jerseyColorTertiary"
          | "bio"
          | "staminaTrainingIntensity"
        >
      >,
    ): Promise<Team> => {
      return request<Team>(`/teams/${id}`, {
        method: "PATCH",
        body: JSON.stringify(data),
      });
    },
    /**
     * Update the team owned by the current user. Resolves the
     * teamId server-side from the JWT so the caller doesn't
     * need to know it. Used by the post-onboarding "name your
     * club" step and the team settings page.
     *
     * `nationality`, `city`, and `foundedYear` are deliberately
     * not in the type — they're set at registration and locked.
     */
    updateMine: async (
      data: Partial<
        Pick<
          Team,
          | "name"
          | "logoUrl"
          | "jerseyColorPrimary"
          | "jerseyColorSecondary"
          | "jerseyColorTertiary"
          | "bio"
          | "staminaTrainingIntensity"
        >
      >,
    ): Promise<Team> => {
      return request<Team>(`/teams/me`, {
        method: "PATCH",
        body: JSON.stringify(data),
      });
    },
    updateBenchConfig: async (
      id: number | string,
      benchConfig: NonNullable<Team["benchConfig"]>,
    ): Promise<Team> => {
      // benchConfig uses number player ids to match the int player.id column.
      return request<Team>(`/teams/${id}/bench-config`, {
        method: "PATCH",
        body: JSON.stringify({ benchConfig }),
      });
    },
    /**
     * Upload a crest for the caller's own team.
     *
     * Deliberately not routed through `request()`: that helper always sets
     * `Content-Type: application/json`, which would drop the multipart
     * boundary and make the server see a malformed body. The API answers with
     * the updated team, including the `logoUrl` it just stored.
     */
    uploadLogo: async (file: File): Promise<Team> => {
      const token = getToken();
      const body = new FormData();
      body.append("file", file);

      const response = await fetch(`${API_BASE_URL}/teams/me/logo`, {
        method: "POST",
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        body,
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => null);
        const message =
          errorData?.message ||
          response.statusText ||
          `Error ${response.status}`;
        throw new Error(Array.isArray(message) ? message.join(", ") : message);
      }

      return (await response.json()) as Team;
    },
  },

  fans: {
    /**
     * Per-team fan record. `null` if the team has no fan row yet
     * (a freshly seeded team may not have a fan record until a match
     * completes). Matches the backend FanEntity shape.
     */
    getByTeam: async (teamId: number | string): Promise<Fan | null> => {
      return request<Fan | null>(`/teams/${teamId}/fans`);
    },
  },

  stadium: {
    getSummary: async (teamId: number | string): Promise<StadiumSummary | null> => {
      return request<StadiumSummary | null>(`/teams/${teamId}/stadium/summary`);
    },
    /**
     * Summary addressed by the ground itself, not by the club playing there.
     * Same payload as `getSummary`, so callers can swap one for the other.
     */
    getSummaryById: async (
      stadiumId: number | string,
    ): Promise<StadiumSummary | null> => {
      return request<StadiumSummary | null>(`/stadiums/${stadiumId}`);
    },
    getRecentHomeMatches: async (
      teamId: number | string,
      limit = 6,
    ): Promise<RecentHomeMatch[]> => {
      return request<RecentHomeMatch[]>(
        `/teams/${teamId}/stadium/recent-matches?limit=${limit}`,
      );
    },
    rename: async (teamId: number | string, name: string): Promise<unknown> => {
      return request(`/teams/${teamId}/stadium`, {
        method: "PATCH",
        body: JSON.stringify({ name }),
      });
    },

    /**
     * §5 Stadium — Time-based construction queue.
     * Capacity only ever changes through this queue: the instant
     * build / demolish / seats endpoints have been removed, because they
     * charged the same 50 per seat but skipped the waiting time.
     */
    startConstruction: async (
      teamId: number | string,
      params: { kind: "expand" | "demolish"; delta: number },
    ): Promise<{
      construction: StadiumConstruction;
      weeks: number;
      cost: number;
    }> => {
      return request(`/teams/${teamId}/stadium/constructions`, {
        method: "POST",
        body: JSON.stringify({
          kind: params.kind === "expand" ? "EXPAND" : "DEMOLISH",
          delta: params.delta,
        }),
      });
    },

    /**
     * Queue a stadium level upgrade.
     *
     * Adds no seats — the level raises the capacity ceiling, so this is the
     * only way past the current 20,000-seat step. Cost is debited at queue
     * time, same as an expansion.
     */
    upgradeStadium: async (
      teamId: number | string,
    ): Promise<{
      construction: StadiumConstruction;
      weeks: number;
      cost: number;
    }> => {
      return request(`/teams/${teamId}/stadium/upgrade`, {
        method: "POST",
        body: JSON.stringify({}),
      });
    },

    /**
     * List active + recently completed construction projects for a team.
     * Drives the "Active projects" card on the Stadium page.
     */
    listConstructions: async (
      teamId: number | string,
    ): Promise<StadiumConstruction[]> => {
      return request<StadiumConstruction[]>(
        `/teams/${teamId}/stadium/constructions`,
      );
    },
  },

  players: {
    /**
     * [RFC 0001] Unified listing with optional filters. The page uses
     * `{ isYouth: true }` to get the academy roster. With no filters,
     * returns the team's senior squad (or all players when teamId
     * is omitted at the api level).
     */
    list: async (params?: {
      teamId?: number | string;
      isYouth?: boolean;
      detailed?: boolean;
    }): Promise<{ items: Player[]; meta: any }> => {
      const search = new URLSearchParams();
      if (params?.teamId) search.set("teamId", String(params.teamId));
      if (params?.isYouth !== undefined)
        search.set("isYouth", String(params.isYouth));
      if (params?.detailed !== undefined)
        search.set("detailed", String(params.detailed));
      search.set("limit", "100");
      const response = await request<any>(`/players?${search.toString()}`);
      if (Array.isArray(response)) {
        return { items: response, meta: {} };
      }
      return {
        items: response.data || response.items || [],
        meta: response.pagination || response.meta || {},
      };
    },
    getById: async (id: number): Promise<Player> => {
      return request<Player>(`/players/${id}`);
    },
    /**
     * Owner-only: set or clear the free-text position label and/or shirt
     * number. Only the keys you pass change; null clears.
     */
    updateLabels: async (
      id: number,
      labels: { position?: string | null; shirtNumber?: number | null },
    ): Promise<{ id: number; position: string | null; shirtNumber: number | null }> => {
      return request<{ id: number; position: string | null; shirtNumber: number | null }>(
        `/players/${id}/labels`,
        { method: "PATCH", body: JSON.stringify(labels) },
      );
    },
    release: async (id: number): Promise<{ id: number; released: boolean }> => {
      return request<{ id: number; released: boolean }>(
        `/players/${id}/release`,
        { method: "POST" },
      );
    },
    getByTeam: async (
      teamId: number | string,
      detailed?: boolean,
    ): Promise<{ items: Player[]; meta: any }> => {
      const params = new URLSearchParams({ teamId: String(teamId) });
      if (detailed !== undefined) params.set("detailed", String(detailed));
      const response = await request<any>(
        `/players?${params.toString()}&limit=100`,
      );
      // Handle both paginated {data, pagination} and direct array responses
      if (Array.isArray(response)) {
        return { items: response, meta: {} };
      }
      return {
        items: response.data || response.items || [],
        meta: response.pagination || response.meta || {},
      };
    },
    getTransfers: async (playerId: number): Promise<PlayerTransfer[]> =>
      request<PlayerTransfer[]>(`/players/${playerId}/transfers`),
    getEvents: async (
      playerId: number,
      season?: number,
    ): Promise<PlayerEvent[]> => {
      const params = new URLSearchParams();
      if (season !== undefined) params.append("season", String(season));
      const qs = params.toString();
      return request<PlayerEvent[]>(
        `/player-events/player/${playerId}${qs ? `?${qs}` : ""}`,
      );
    },
    /**
     * Career totals + per-(league, season) breakdown for one player.
     * Returns a 404 if the player doesn't exist. Cup / youth rows
     * surface with leagueId=null (see PlayerSeasonStatsEntry doc).
     */
    getSeasonStats: async (playerId: number): Promise<PlayerSeasonStats> => {
      return request<PlayerSeasonStats>(`/stats/player/${playerId}/seasons`);
    },
    /**
     * The player's match log, newest first.
     *
     * Derived on the API side from recorded match events, so a match only
     * appears when the player did something recordable in it. `seasons` is
     * every season the player has a recorded match in — it powers the
     * season filter on the match-log page.
     */
    getMatches: async (
      playerId: number,
      params?: { limit?: number; season?: number },
    ): Promise<PlayerMatchLog> => {
      const search = new URLSearchParams();
      if (params?.limit !== undefined)
        search.set("limit", String(params.limit));
      if (params?.season !== undefined)
        search.set("season", String(params.season));
      const qs = search.toString();
      return request<PlayerMatchLog>(
        `/stats/player/${playerId}/matches${qs ? `?${qs}` : ""}`,
      );
    },
  },

  managers: {
    /**
     * Public manager profile. Unlike `users.me` this is readable
     * logged out and never returns private account fields.
     */
    getById: async (id: string): Promise<ManagerPublic> => {
      return request<ManagerPublic>(`/managers/${id}`);
    },
  },

  visits: {
    /** Who looked at this club/league/manager recently (Redis, 3-day window). */
    list: async (
      subjectType: VisitSubjectType,
      subjectId: string,
      limit = 8,
    ): Promise<VisitList> => {
      return request<VisitList>(
        `/visits?subjectType=${subjectType}&subjectId=${subjectId}&limit=${limit}`,
      );
    },
    /** Fire-and-forget page-view ping. The API answers 204 whatever happens. */
    record: async (
      subjectType: VisitSubjectType,
      subjectId: string,
    ): Promise<void> => {
      await request<void>(`/visits`, {
        method: `POST`,
        body: JSON.stringify({ subjectType, subjectId }),
      });
    },
  },

  leagues: {
    getById: async (id: number | string): Promise<League> => {
      return request<League>(`/leagues/${id}`);
    },
    getOverview: async (
      leagueId: number | string,
      params?: { season?: number },
    ): Promise<LeagueOverview> => {
      const qs =
        params?.season != null
          ? `?${new URLSearchParams({ season: String(params.season) })}`
          : "";
      return request<LeagueOverview>(`/leagues/${leagueId}/overview${qs}`);
    },
    getFixtures: async (
      leagueId: number | string,
      params?: { season?: number },
    ): Promise<LeagueFixtures> => {
      const qs =
        params?.season != null
          ? `?${new URLSearchParams({ season: String(params.season) })}`
          : "";
      return request<LeagueFixtures>(`/leagues/${leagueId}/fixtures${qs}`);
    },
    /**
     * Where this league sits in the pyramid, plus the four neighbours the
     * header's navigation strip links to. Computed server-side because the
     * up/down links depend on `parent_league_id`, which no list endpoint
     * exposes.
     */
    getContext: async (leagueId: number | string): Promise<LeagueContext> => {
      return request<LeagueContext>(`/leagues/${leagueId}/context`);
    },
    /**
     * Squad condition for every club in the league.
     *
     * Omit `season` to get whatever season is current — the server picks the
     * latest one that actually has standings, so a league that has aged past
     * season 1 does not open on an empty board.
     */
    getTeamStatus: async (
      leagueId: number | string,
      params?: { season?: number },
    ): Promise<LeagueTeamStatusBoard> => {
      const qs =
        params?.season != null
          ? `?${new URLSearchParams({ season: String(params.season) })}`
          : "";
      return request<LeagueTeamStatusBoard>(
        `/leagues/${leagueId}/team-status${qs}`,
      );
    },
    getStandings: async (
      leagueId: number | string,
      params?: { season?: number },
    ): Promise<Standing[]> => {
      const qs =
        params?.season != null
          ? `?${new URLSearchParams({ season: String(params.season) })}`
          : "";
      return request<Standing[]>(`/leagues/${leagueId}/standings${qs}`);
    },
    /**
     * List of seasons (past + current) for which a league has at
     * least one standing row. Returns seasons sorted descending so
     * the FE can default-select the most recent. Backs the
     * `LeagueHistory` season filter.
     */
    getPastSeasons: async (leagueId: number | string): Promise<{ season: number }[]> => {
      return request<{ season: number }[]>(`/leagues/${leagueId}/seasons`);
    },
    /**
     * Season leaderboards, per-club totals and the league's record book.
     *
     * Omit `season` to get the season the game clock is in. The server derives
     * it from the world clock rather than from this league's own tables, so a
     * freshly promoted division still opens on the right season.
     */
    getStats: async (
      leagueId: number | string,
      params?: { season?: number },
    ): Promise<LeagueStats> => {
      const qs =
        params?.season != null
          ? `?${new URLSearchParams({ season: String(params.season) })}`
          : "";
      return request<LeagueStats>(`/leagues/${leagueId}/stats${qs}`);
    },

    /**
     * One board, whole. The summary page ships the top ten; this is what the
     * "see all" link asks for, with `total` so the page can say how many names
     * it is showing out of how many.
     */
    getStatsBoard: async (
      leagueId: number | string,
      metric: LeagueBoardMetric,
      params?: { season?: number; limit?: number },
    ): Promise<LeagueBoard> => {
      const search = new URLSearchParams();
      if (params?.season != null) search.set("season", String(params.season));
      if (params?.limit != null) search.set("limit", String(params.limit));
      const qs = search.toString() ? `?${search.toString()}` : "";
      return request<LeagueBoard>(
        `/leagues/${leagueId}/stats/board/${metric}${qs}`,
      );
    },
  },

  injuries: {
    getTeamInjured: async (teamId: number | string): Promise<PlayerInjuryStatus[]> => {
      return request<PlayerInjuryStatus[]>(
        `/injuries/team/${teamId}/injured-players`,
      );
    },
    getPlayerHistory: async (
      playerId: number,
    ): Promise<InjuryHistoryEntry[]> => {
      return request<InjuryHistoryEntry[]>(
        `/injuries/player/${playerId}/history`,
      );
    },
    getTeamHistory: async (
      teamId: number | string,
      options?: { limit?: number; days?: number },
    ): Promise<InjuryHistoryEntry[]> => {
      const params = new URLSearchParams();
      if (options?.limit) params.append("limit", String(options.limit));
      if (options?.days) params.append("days", String(options.days));
      const qs = params.toString();
      return request<InjuryHistoryEntry[]>(
        `/injuries/team/${teamId}/history${qs ? `?${qs}` : ""}`,
      );
    },
  },

  matches: {
    getById: async (matchId: number | string): Promise<Match> => {
      return request<Match>(`/matches/${matchId}`);
    },
    getByTeam: async (
      teamId: number | string,
      filters?: {
        status?: MatchStatus;
        week?: number;
        season?: number;
        leagueId?: number | string;
        type?: string;
        isYouth?: boolean;
      },
    ): Promise<MatchListResponse> => {
      const params = new URLSearchParams({ teamId: String(teamId) });
      if (filters?.status) params.append("status", filters.status);
      if (filters?.week) params.append("week", String(filters.week));
      if (filters?.season) params.append("season", String(filters.season));
      if (filters?.leagueId) params.append("leagueId", String(filters.leagueId));
      if (filters?.type) params.append("type", filters.type);
      if (filters?.isYouth !== undefined) {
        params.append("isYouth", String(filters.isYouth));
      }
      return request<MatchListResponse>(`/matches?${params.toString()}`);
    },
    getByLeague: async (
      leagueId: number | string,
      filters?: {
        status?: MatchStatus;
        week?: number;
        round?: number;
        season?: number;
        type?: string;
      },
    ): Promise<MatchListResponse> => {
      const params = new URLSearchParams({ leagueId: String(leagueId) });
      if (filters?.status) params.append("status", filters.status);
      if (filters?.week) params.append("week", String(filters.week));
      if (filters?.round !== undefined)
        params.append("round", String(filters.round));
      if (filters?.season) params.append("season", String(filters.season));
      if (filters?.type) params.append("type", filters.type);
      params.append("limit", "500");
      return request<MatchListResponse>(`/matches?${params.toString()}`);
    },
    getEvents: async (matchId: number | string): Promise<MatchEventsResponse> => {
      return request<MatchEventsResponse>(`/matches/${matchId}/events`);
    },
    getYouthRoster: async (
      matchId: number | string,
    ): Promise<{ home: YouthMatchRosterPlayer[]; away: YouthMatchRosterPlayer[] }> => {
      return request<{ home: YouthMatchRosterPlayer[]; away: YouthMatchRosterPlayer[] }>(
        `/matches/${matchId}/youth-roster`,
      );
    },
    getStats: async (matchId: number | string): Promise<MatchStatsRes> => {
      return request<MatchStatsRes>(`/stats/matches/${matchId}`);
    },
    getTactics: async (matchId: number | string): Promise<TacticsResponse> => {
      return request<TacticsResponse>(`/matches/${matchId}/tactics`);
    },
    submitTactics: async (
      matchId: number | string,
      payload: SubmitTacticsPayload,
    ): Promise<Tactics> => {
      return request<Tactics>(`/matches/${matchId}/tactics`, {
        method: "POST",
        body: JSON.stringify(payload),
      });
    },
  },

  presets: {
    list: async (
      teamId: number | string,
      options?: { isYouth?: boolean },
    ): Promise<Preset[]> => {
      const qs = options?.isYouth ? "?isYouth=true" : "";
      return request<Preset[]>(`/matches/teams/${teamId}/presets${qs}`);
    },
    get: async (teamId: number | string, presetId: number | string): Promise<Preset> => {
      return request<Preset>(`/matches/teams/${teamId}/presets/${presetId}`);
    },
    create: async (
      teamId: number | string,
      payload: CreatePresetPayload,
    ): Promise<Preset> => {
      return request<Preset>(`/matches/teams/${teamId}/presets`, {
        method: "POST",
        body: JSON.stringify(payload),
      });
    },
    // PATCH-shaped update: the API DTO is a PartialType of the create payload,
    // so flipping a single flag (e.g. `isDefault`) is a valid body.
    update: async (
      teamId: number | string,
      presetId: number | string,
      payload: Partial<CreatePresetPayload>,
    ): Promise<Preset> => {
      return request<Preset>(`/matches/teams/${teamId}/presets/${presetId}`, {
        method: "PUT",
        body: JSON.stringify(payload),
      });
    },
    remove: async (teamId: number | string, presetId: number | string): Promise<void> => {
      await request<void>(`/matches/teams/${teamId}/presets/${presetId}`, {
        method: "DELETE",
      });
    },
  },

  transfers: {
    marketTags: async (options?: { signal?: AbortSignal }): Promise<TransferMarketTag[]> =>
      request<TransferMarketTag[]>(
        "/transfer/market-tags",
        options ? { signal: options.signal } : undefined,
      ),
    marketIndex: async (options?: { signal?: AbortSignal }): Promise<TransferMarketIndex> =>
      request<TransferMarketIndex>(
        "/transfer/market-index",
        options ? { signal: options.signal } : undefined,
      ),
    compare: async (
      query: { auctionId: number | string } | { playerId: number },
      options?: { signal?: AbortSignal },
    ): Promise<TransferCompare> => {
      const qs =
        "auctionId" in query
          ? `auctionId=${encodeURIComponent(query.auctionId)}`
          : `playerId=${query.playerId}`;
      return request<TransferCompare>(
        `/transfer/compare?${qs}`,
        options ? { signal: options.signal } : undefined,
      );
    },
    getAuctions: async (options?: {
      signal?: AbortSignal;
    }): Promise<TransferAuction[]> => {
      return request<TransferAuction[]>(
        "/transfer/auction",
        options ? { signal: options.signal } : undefined,
      );
    },
    createAuction: async (
      playerId: number,
      startPrice: number,
      buyoutPrice: number,
      durationHours?: number,
    ): Promise<TransferAuction> => {
      const body: Record<string, unknown> = {
        playerId,
        startPrice,
        buyoutPrice,
      };
      if (durationHours !== undefined) {
        body.durationHours = durationHours;
      }
      return request<TransferAuction>("/transfer/auction", {
        method: "POST",
        body: JSON.stringify(body),
      });
    },
    placeBid: async (
      auctionId: number | string,
      amount: number,
    ): Promise<PlaceBidResponse> => {
      return request<PlaceBidResponse>(`/transfer/auction/${auctionId}/bid`, {
        method: "POST",
        body: JSON.stringify({ amount }),
      });
    },
    buyout: async (auctionId: number | string): Promise<BuyoutResponse> => {
      return request<BuyoutResponse>(`/transfer/auction/${auctionId}/buyout`, {
        method: "POST",
      });
    },
    /** One-call shortlist (2026-11-24). */
    getShortlist: async (): Promise<TransferShortlist> =>
      request<TransferShortlist>("/transfer/shortlist"),
    /** Interest list (意向), server-side. */
    watch: {
      list: async (): Promise<TransferWatchItem[]> =>
        request<TransferWatchItem[]>("/transfer/watch"),
      add: async (auctionId: number | string): Promise<TransferWatchItem> =>
        request<TransferWatchItem>(`/transfer/watch/${auctionId}`, { method: "POST" }),
      remove: async (auctionId: number | string): Promise<void> => {
        await request<void>(`/transfer/watch/${auctionId}`, { method: "DELETE" });
      },
      clearEnded: async (): Promise<{ removed: number }> =>
        request<{ removed: number }>("/transfer/watch/ended", { method: "DELETE" }),
    },
    getMyBids: async (): Promise<MyBid[]> => {
      return request<MyBid[]>("/transfer/auction/my-bids");
    },
    getMyListings: async (): Promise<TransferAuction[]> => {
      return request<TransferAuction[]>("/transfer/auction/my-listings");
    },
    getMyPurchases: async (params?: {
      date?: string;
      season?: number;
      page?: number;
      limit?: number;
    }): Promise<{
      items: TransferTransaction[];
      meta: { total: number; page: number; limit: number; totalPages: number };
    }> => {
      const searchParams = new URLSearchParams();
      if (params?.date) searchParams.set("date", params.date);
      if (params?.season) searchParams.set("season", String(params.season));
      if (params?.page) searchParams.set("page", String(params.page));
      if (params?.limit) searchParams.set("limit", String(params.limit));
      const qs = searchParams.toString();
      return request<{
        items: TransferTransaction[];
        meta: {
          total: number;
          page: number;
          limit: number;
          totalPages: number;
        };
      }>(`/transfer/transactions/purchases${qs ? `?${qs}` : ""}`);
    },
    getMySales: async (params?: {
      date?: string;
      season?: number;
      page?: number;
      limit?: number;
    }): Promise<{
      items: TransferTransaction[];
      meta: { total: number; page: number; limit: number; totalPages: number };
    }> => {
      const searchParams = new URLSearchParams();
      if (params?.date) searchParams.set("date", params.date);
      if (params?.season) searchParams.set("season", String(params.season));
      if (params?.page) searchParams.set("page", String(params.page));
      if (params?.limit) searchParams.set("limit", String(params.limit));
      const qs = searchParams.toString();
      return request<{
        items: TransferTransaction[];
        meta: {
          total: number;
          page: number;
          limit: number;
          totalPages: number;
        };
      }>(`/transfer/transactions/sales${qs ? `?${qs}` : ""}`);
    },
  },

  game: {
    /**
     * `seasonLengthWeeks` is the whole season-year INCLUDING the playoff
     * week; `regularSeasonWeeks` is how many weeks the league actually
     * has fixtures for. Anything rendering "week N of M" wants the latter.
     *
     * Both come from the server so no component hardcodes the season
     * shape — two of them used to carry a literal `16`.
     */
    getCurrent: async (): Promise<{
      season: number;
      week: number;
      seasonLengthWeeks: number;
      regularSeasonWeeks: number;
      /** False before the opening Monday (Pre-Season). */
      started: boolean;
      /** Explicit phase: `pre_season` before S1W1 Monday, `live` once started. */
      phase: "pre_season" | "live";
      /** Server opening date (UTC midnight ISO), or null on legacy DBs. */
      openedAt: string | null;
      /** Season 1 Week 1 opening instant (Monday 00:00 UTC), ISO. */
      startsAt: string;
    }> => {
      return request<{
        season: number;
        week: number;
        seasonLengthWeeks: number;
        regularSeasonWeeks: number;
        started: boolean;
        phase: "pre_season" | "live";
        openedAt: string | null;
        startsAt: string;
      }>("/game/current");
    },

    /**
     * The team-tactic requirement table plus the slot → family map.
     *
     * Served rather than declared in the web bundle: `web` does not depend
     * on `@goalxi/database`, and a hand-copied table would drift from the
     * server-side gate the moment a slot or a requirement changes.
     */
    getTeamTactics: async (): Promise<TeamTacticsResponse> => {
      return request<TeamTacticsResponse>("/game/team-tactics");
    },
  },

  finance: {
    getBalance: async (): Promise<{
      balance: number;
      lockedCash: number;
      financialStatus: "healthy" | "warning" | "critical" | "bankrupt";
      floorWeeks: number;
    }> => {
      return request<{
        balance: number;
        lockedCash: number;
        financialStatus: "healthy" | "warning" | "critical" | "bankrupt";
        floorWeeks: number;
      }>("/finance/balance");
    },
    getTransactions: async (params?: {
      season?: number;
      type?: string;
    }): Promise<FinanceTransaction[]> => {
      const searchParams = new URLSearchParams();
      if (params?.season) searchParams.set("season", String(params.season));
      if (params?.type) searchParams.set("type", params.type);
      const query = searchParams.toString()
        ? `?${searchParams.toString()}`
        : "";
      return request<FinanceTransaction[]>(`/finance/transactions${query}`);
    },
    getSeasonSummaries: async (): Promise<FinanceSeasonSummary[]> => {
      return request<FinanceSeasonSummary[]>("/finance/seasons");
    },
  },

  staff: {
    getAll: async (): Promise<Staff[]> => {
      return request<Staff[]>("/staffs");
    },
    hire: async (
      role: string,
      level: number,
      trainedSkill?: string,
    ): Promise<Staff> => {
      return request<Staff>("/staffs/hire", {
        method: "POST",
        body: JSON.stringify({ role, level, trainedSkill }),
      });
    },
    fire: async (staffId: number | string): Promise<{ success: boolean }> => {
      return request<{ success: boolean }>(`/staffs/${staffId}/fire`, {
        method: "POST",
      });
    },
    getCostSummary: async (): Promise<StaffCostSummary> => {
      return request<StaffCostSummary>("/staffs/cost-summary");
    },
    setAutoRenew: async (
      staffId: number | string,
      autoRenew: boolean,
    ): Promise<Staff> => {
      return request<Staff>(`/staffs/${staffId}/auto-renew`, {
        method: "POST",
        body: JSON.stringify({ autoRenew }),
      });
    },
    /**
     * Get the active team doctor for any team. Used by the Medical Room
     * to show the recovery bonus (1 + level × 0.1).
     */
    getDoctor: async (teamId: number | string): Promise<TeamDoctor | null> => {
      return request<TeamDoctor | null>(`/staffs/team/${teamId}/doctor`);
    },
    assignPlayer: async (
      coachId: number | string,
      playerId: number,
    ): Promise<CoachAssignment> => {
      return request<CoachAssignment>(`/staffs/${coachId}/assign`, {
        method: "POST",
        body: JSON.stringify({ playerId }),
      });
    },
    unassignPlayer: async (
      coachId: number | string,
      playerId: number,
    ): Promise<{ success: boolean }> => {
      return request<{ success: boolean }>(`/staffs/${coachId}/unassign`, {
        method: "POST",
        body: JSON.stringify({ playerId }),
      });
    },
    getAssignments: async (coachId: number | string): Promise<CoachAssignment[]> => {
      return request<CoachAssignment[]>(`/staffs/${coachId}/assignments`);
    },
    updateTrainedSkill: async (
      staffId: number | string,
      trainedSkill: string,
    ): Promise<Staff> => {
      return request<Staff>(`/staffs/${staffId}/trained-skill`, {
        method: "PATCH",
        body: JSON.stringify({ trainedSkill }),
      });
    },
  },

  training: {
    getWeeklyPoints: async (): Promise<TrainingPlayer[]> => {
      return request<TrainingPlayer[]>("/training/weekly-points");
    },
    getRosterLock: async (): Promise<TrainingRosterLock> => {
      return request<TrainingRosterLock>("/training/roster-lock");
    },
    getLatestUpdate: async (): Promise<TrainingUpdate | null> => {
      return request<TrainingUpdate | null>("/training/latest-update");
    },
    getUpdateBySeasonWeek: async (
      season: number,
      week: number,
    ): Promise<TrainingUpdate | null> => {
      return request<TrainingUpdate | null>(
        `/training/update/${season}/${week}`,
      );
    },
    getAvailableUpdates: async (): Promise<
      { season: number; week: number }[]
    > => {
      return request<{ season: number; week: number }[]>(
        "/training/available-updates",
      );
    },
  },

  notifications: {
    getNotifications: async (
      page = 1,
      limit = 20,
    ): Promise<NotificationListResponse> => {
      return request<NotificationListResponse>(
        `/notifications?page=${page}&limit=${limit}`,
      );
    },
    getUnreadCount: async (): Promise<{ count: number }> => {
      return request<{ count: number }>("/notifications/unread-count");
    },
    markAsRead: async (ids?: string[]): Promise<{ markedCount: number }> => {
      return request<{ markedCount: number }>("/notifications/read", {
        method: "POST",
        body: JSON.stringify({ ids }),
      });
    },
    markAllRead: async (): Promise<{ markedCount: number }> => {
      return request<{ markedCount: number }>("/notifications/read-all", {
        method: "POST",
      });
    },
    deleteRead: async (): Promise<{ deletedCount: number }> => {
      return request<{ deletedCount: number }>("/notifications", {
        method: "DELETE",
      });
    },
  },

  mail: {
    listThreads: async (
      params: {
        page?: number;
        limit?: number;
        filter?: MailThreadFilter;
      } = {},
    ): Promise<MailThreadListResponse> => {
      const search = new URLSearchParams();
      if (params.page !== undefined) search.set("page", String(params.page));
      if (params.limit !== undefined) search.set("limit", String(params.limit));
      if (params.filter) search.set("filter", params.filter);
      const qs = search.toString();
      return request<MailThreadListResponse>(
        `/mail/threads${qs ? `?${qs}` : ""}`,
      );
    },

    getThread: async (
      threadId: number | string,
      params: { limit?: number; before?: string } = {},
    ): Promise<MailThreadDetailResponse> => {
      const search = new URLSearchParams();
      if (params.limit !== undefined) search.set("limit", String(params.limit));
      if (params.before) search.set("before", params.before);
      const qs = search.toString();
      return request<MailThreadDetailResponse>(
        `/mail/threads/${encodeURIComponent(threadId)}${qs ? `?${qs}` : ""}`,
      );
    },

    createThread: async (payload: {
      recipientId: string;
      subject: string;
      body: string;
    }): Promise<MailCreateThreadResponse> => {
      return request<MailCreateThreadResponse>("/mail/threads", {
        method: "POST",
        body: JSON.stringify(payload),
      });
    },

    sendMessage: async (
      threadId: number | string,
      body: string,
    ): Promise<MailSendMessageResponse> => {
      return request<MailSendMessageResponse>(
        `/mail/threads/${encodeURIComponent(threadId)}/messages`,
        { method: "POST", body: JSON.stringify({ body }) },
      );
    },

    markRead: async (threadId: number | string): Promise<MailMarkReadResponse> => {
      return request<MailMarkReadResponse>(
        `/mail/threads/${encodeURIComponent(threadId)}/read`,
        { method: "POST" },
      );
    },

    markAllRead: async (): Promise<MailMarkAllReadResponse> => {
      return request<MailMarkAllReadResponse>("/mail/read-all", {
        method: "POST",
      });
    },

    getUnreadCount: async (): Promise<MailUnreadCountResponse> => {
      return request<MailUnreadCountResponse>("/mail/unread-count");
    },

    getPermission: async (userId: string): Promise<MailPermissionResponse> => {
      return request<MailPermissionResponse>(
        `/mail/users/${encodeURIComponent(userId)}/permission`,
      );
    },

    blockUser: async (userId: string): Promise<MailBlockResponse> => {
      return request<MailBlockResponse>(
        `/mail/users/${encodeURIComponent(userId)}/block`,
        { method: "POST" },
      );
    },

    unblockUser: async (userId: string): Promise<MailBlockResponse> => {
      return request<MailBlockResponse>(
        `/mail/users/${encodeURIComponent(userId)}/block`,
        { method: "DELETE" },
      );
    },

    listBlocks: async (): Promise<MailBlocksResponse> => {
      return request<MailBlocksResponse>("/mail/blocks");
    },

    deleteThread: async (threadId: number | string): Promise<{ ok: boolean }> => {
      return request<{ ok: boolean }>(
        `/mail/threads/${encodeURIComponent(threadId)}`,
        { method: "DELETE" },
      );
    },
  },

  announcements: {
    list: async (
      locale: string,
      page = 1,
      limit = 10,
      type?: AnnouncementType,
    ): Promise<AnnouncementListResponse> => {
      const params = new URLSearchParams({
        locale,
        page: String(page),
        limit: String(limit),
      });
      if (type) params.set("type", type);
      return request<AnnouncementListResponse>(`/announcements?${params}`);
    },
    getBySlug: async (slug: string, locale: string): Promise<Announcement> => {
      return request<Announcement>(
        `/announcements/${encodeURIComponent(slug)}?locale=${locale}`,
      );
    },
    unreadCount: async (): Promise<{ count: number }> => {
      return request<{ count: number }>("/announcements/unread-count");
    },
    markRead: async (id: number | string): Promise<{ ok: boolean }> => {
      return request<{ ok: boolean }>(`/announcements/${id}/read`, {
        method: "POST",
        body: JSON.stringify({}),
      });
    },
    markAllRead: async (): Promise<{ markedRead: number }> => {
      return request<{ markedRead: number }>("/announcements/read-all", {
        method: "POST",
      });
    },
  },

  news: {
    getLeagueNews: async (
      leagueId: number | string,
      params?: { season?: number | "current"; limit?: number },
    ): Promise<LeagueNewsResponse> => {
      const searchParams = new URLSearchParams();
      if (params?.season !== undefined) {
        searchParams.set("season", String(params.season));
      }
      if (params?.limit) searchParams.set("limit", String(params.limit));
      const query = searchParams.toString()
        ? `?${searchParams.toString()}`
        : "";
      return request<LeagueNewsResponse>(`/news/league/${leagueId}${query}`);
    },
  },

  // ---------- Youth academy ----------
  // [RFC 0001] Youth is no longer a separate endpoint family. Youth
  // players and matches are reached via the senior endpoints with
  // `isYouth=true` / `type='youth_league'` filters. Scouts (the
  // transient candidate report) is independent and stays here.
  // ---------- Youth academy (RFC 0002) ----------
  // Every route is scoped to the caller's club server-side, so no team
  // id is ever passed from the client.
  academy: {
    overview: async (): Promise<AcademyOverview> => {
      return request<AcademyOverview>("/academy");
    },
    /** Found the academy (one-off): creates it and seeds an ordinary eleven. */
    found: async (name: string): Promise<AcademyOverview> => {
      return request<AcademyOverview>("/academy/found", {
        method: "POST",
        body: JSON.stringify({ name }),
      });
    },
    publicView: async (academyId: number | string): Promise<AcademyPublicView> => {
      return request<AcademyPublicView>("/academy/public/" + academyId);
    },
    publicViewByTeam: async (teamId: number | string): Promise<AcademyPublicView> => {
      return request<AcademyPublicView>("/academy/public/team/" + teamId);
    },
    /** Close the academy. Irreversible: staff let go, roster removed. */
    close: async (): Promise<{ closed: boolean }> => {
      return request<{ closed: boolean }>("/academy", { method: "DELETE" });
    },
    players: async (): Promise<AcademyPlayer[]> => {
      return request<AcademyPlayer[]>("/academy/players");
    },
    player: async (id: number): Promise<AcademyPlayerDetail> => {
      return request<AcademyPlayerDetail>("/academy/players/" + id);
    },
    /** Training board: slots, coach and the last weeks' slot history. */
    training: async (): Promise<AcademyTrainingState> => {
      return request<AcademyTrainingState>("/academy/training");
    },
    setSlots: async (
      playerIds: number[],
      trainingFocus?: YouthTrainingFocus,
    ): Promise<{ slots: number[]; trainingFocus: YouthTrainingFocus }> => {
      return request<{ slots: number[]; trainingFocus: YouthTrainingFocus }>("/academy/slots", {
        method: "PATCH",
        body: JSON.stringify(
          trainingFocus ? { playerIds, trainingFocus } : { playerIds },
        ),
      });
    },
    setTrainingFocus: async (
      trainingFocus: YouthTrainingFocus,
    ): Promise<{ trainingFocus: YouthTrainingFocus; slots: number[] }> => {
      return request<{ trainingFocus: YouthTrainingFocus; slots: number[] }>("/academy/training-focus", {
        method: "PATCH",
        body: JSON.stringify({ trainingFocus }),
      });
    },
    fixtures: async (): Promise<AcademyFixturesState> => {
      return request<AcademyFixturesState>("/academy/fixtures");
    },
    requestFixture: async (
      kind: "pool" | "invite",
      toTeamId?: number | string,
    ): Promise<AcademyFixtureRequest> => {
      return request<AcademyFixtureRequest>("/academy/fixtures", {
        method: "POST",
        body: JSON.stringify({ kind, toTeamId }),
      });
    },
    acceptFixture: async (id: number | string): Promise<AcademyFixtureRequest> => {
      return request<AcademyFixtureRequest>("/academy/fixtures/" + id + "/accept", {
        method: "POST",
      });
    },
    declineFixture: async (id: number | string): Promise<{ success: boolean }> => {
      return request<{ success: boolean }>("/academy/fixtures/" + id + "/decline", {
        method: "POST",
      });
    },
    cancelFixture: async (id: number | string): Promise<{ success: boolean }> => {
      return request<{ success: boolean }>("/academy/fixtures/" + id, {
        method: "DELETE",
      });
    },
    promote: async (
      id: number,
    ): Promise<{
      id: number;
      isYouth: boolean;
      ratingPointsGained?: number;
      ratingPoints?: number;
      rating?: number;
    }> => {
      return request<{
        id: number;
        isYouth: boolean;
        ratingPointsGained?: number;
        ratingPoints?: number;
        rating?: number;
      }>("/academy/players/" + id + "/promote", {
        method: "POST",
      });
    },
    release: async (id: number): Promise<{ id: number; released: boolean }> => {
      return request<{ id: number; released: boolean }>("/academy/players/" + id + "/release", {
        method: "POST",
      });
    },
    /** This week's scouting board. */
    scouting: async (): Promise<AcademyScoutingState> => {
      return request<AcademyScoutingState>("/academy/scouting");
    },
    /** Spend one call (1/2/3 per week at scout Lv1/2/3). */
    callScout: async (): Promise<AcademyScoutingState> => {
      return request<AcademyScoutingState>("/academy/scouting/call", { method: "POST" });
    },
    signCandidate: async (id: number | string): Promise<AcademyScoutingState> => {
      return request<AcademyScoutingState>("/academy/scouting/candidates/" + id + "/sign", {
        method: "POST",
      });
    },
    discardCandidate: async (id: number | string): Promise<AcademyScoutingState> => {
      return request<AcademyScoutingState>("/academy/scouting/candidates/" + id, {
        method: "DELETE",
      });
    },
    /** Spend observation points: "physical" (1) reveals one body skill,
     *  "review" (2) reveals the potential ceiling. */
    observe: async (
      id: number,
      kind: "physical" | "review",
    ): Promise<AcademyObservationResult> => {
      return request<AcademyObservationResult>("/academy/players/" + id + "/observe", {
        method: "POST",
        body: JSON.stringify({ kind }),
      });
    },
    /** Academy payroll (coach + scout) and the senior staff counter. */
    staff: async (): Promise<AcademyStaffState> => {
      return request<AcademyStaffState>("/academy/staff");
    },
    hireCoach: async (level: number): Promise<AcademyStaffState> => {
      return request<AcademyStaffState>("/academy/coach/hire", {
        method: "POST",
        body: JSON.stringify({ level }),
      });
    },
    fireCoach: async (): Promise<AcademyStaffState> => {
      return request<AcademyStaffState>("/academy/coach", { method: "DELETE" });
    },
    hireScout: async (level: number): Promise<AcademyStaffState> => {
      return request<AcademyStaffState>("/academy/scout/hire", {
        method: "POST",
        body: JSON.stringify({ level }),
      });
    },
    fireScout: async (): Promise<AcademyStaffState> => {
      return request<AcademyStaffState>("/academy/scout", { method: "DELETE" });
    },
    hireAnalyst: async (level: number): Promise<AcademyStaffState> => {
      return request<AcademyStaffState>("/academy/analyst/hire", {
        method: "POST",
        body: JSON.stringify({ level }),
      });
    },
    fireAnalyst: async (): Promise<AcademyStaffState> => {
      return request<AcademyStaffState>("/academy/analyst", { method: "DELETE" });
    },



    rename: async (name: string): Promise<{ name: string }> => {
      return request<{ name: string }>("/academy/name", {
        method: "PATCH",
        body: JSON.stringify({ name }),
      });
    },

  },

  search: {
    teams: async (
      q: string,
      leagueId?: number | string,
      limit = 10,
    ): Promise<SearchTeamResult[]> => {
      const params = new URLSearchParams({ q: q.trim(), limit: String(limit) });
      if (leagueId) params.append("leagueId", String(leagueId));
      return request<SearchTeamResult[]>(`/search/teams?${params.toString()}`);
    },
    players: async (
      q: string,
      leagueId?: number | string,
      limit = 10,
    ): Promise<SearchPlayerResult[]> => {
      const params = new URLSearchParams({ limit: String(limit) });
      if (leagueId) params.append("leagueId", String(leagueId));
      // Backend supports exact playerId lookup (9 digits).
      if (/^\d{9}$/.test(q)) {
        params.append("playerId", q);
      } else {
        params.append("q", q);
      }
      return request<SearchPlayerResult[]>(
        `/search/players?${params.toString()}`,
      );
    },
    leagues: async (q: string, limit = 10): Promise<SearchLeagueResult[]> => {
      const params = new URLSearchParams({ q, limit: String(limit) });
      return request<SearchLeagueResult[]>(
        `/search/leagues?${params.toString()}`,
      );
    },
  },

  weather: {
    /**
     * Public forecast endpoint. `date` is YYYY-MM-DD; if omitted, the
     * server uses today. The response's `date` is the *forecast target*
     * (queried date + 1 day) — the same contract the orchestrator worker
     * uses to publish rows.
     */
    getForecast: async (
      date?: string,
      locationId?: string,
    ): Promise<WeatherForecastRes> => {
      const params = new URLSearchParams();
      if (date) params.append("date", date);
      if (locationId) params.append("locationId", locationId);
      const qs = params.toString();
      return request<WeatherForecastRes>(
        `/weather/forecast${qs ? `?${qs}` : ""}`,
      );
    },
  },

  friends: {
    list: async (): Promise<FriendItem[]> => {
      return request<FriendItem[]>("/friends");
    },
    requests: async (): Promise<FriendRequestsResponse> => {
      return request<FriendRequestsResponse>("/friends/requests");
    },
    getPendingCount: async (): Promise<{ count: number }> => {
      return request<{ count: number }>("/friends/pending-count");
    },
    getStatus: async (userId: string): Promise<FriendStatusResponse> => {
      return request<FriendStatusResponse>(`/friends/status/${userId}`);
    },
    sendRequest: async (
      targetUserId: string,
      note?: string,
    ): Promise<FriendStatusResponse> => {
      return request<FriendStatusResponse>("/friends/requests", {
        method: "POST",
        body: JSON.stringify({ targetUserId, ...(note ? { note } : {}) }),
      });
    },
    acceptRequest: async (id: number | string): Promise<FriendStatusResponse> => {
      return request<FriendStatusResponse>(`/friends/requests/${id}/accept`, {
        method: "POST",
      });
    },
    declineRequest: async (id: number | string): Promise<void> => {
      return request<void>(`/friends/requests/${id}/decline`, {
        method: "POST",
      });
    },
    cancelRequest: async (id: number | string): Promise<void> => {
      return request<void>(`/friends/requests/${id}`, {
        method: "DELETE",
      });
    },
    remove: async (userId: string): Promise<void> => {
      return request<void>(`/friends/${userId}`, {
        method: "DELETE",
      });
    },
  },
};

interface TransferAuction {
  id: number;
  player: Player;
  team: Team;
  startPrice: number;
  buyoutPrice: number;
  currentPrice: number;
  currentBidder?: Team;
  winner?: Team;
  startedAt: string;
  expiresAt: string;
  endsAt?: string;
  bidHistory: BidRecord[];
  status: "ACTIVE" | "SETTLING" | "SOLD" | "EXPIRED" | "CANCELLED";
  createdAt: string;
  updatedAt?: string;
}

export type ShortlistOutcome =
  | "leading" | "outbid" | "watching" | "selling"
  | "bought" | "lost" | "sold" | "unsold" | "ended";

export interface ShortlistRow {
  auctionId: number;
  playerId: number;
  name: string;
  age: number;
  ageDays: number;
  position: string | null;
  isGoalkeeper: boolean;
  pwi: number;
  price: number;
  startPrice: number;
  bidCount: number;
  myBid: number | null;
  leaderTeamId: number | null;
  leaderTeamName: string | null;
  sellerTeamId: number;
  sellerTeamName: string | null;
  expiresAt: string;
  endedAt: string | null;
  outcome: ShortlistOutcome;
  watched: boolean;
}

export interface TransferShortlist {
  bidding: ShortlistRow[];
  watching: ShortlistRow[];
  selling: ShortlistRow[];
  settled: ShortlistRow[];
  sold: ShortlistRow[];
  watchEnded: ShortlistRow[];
}

export interface TransferWatchItem {
  auctionId: number;
  playerId: number;
  name: string;
  age: number;
  ageDays: number | null;
  position: string | null;
  isGoalkeeper: boolean;
  teamName: string | null;
  expiresAt: string;
  addedAt: string;
}

interface MyBid extends TransferAuction {
  isLeading: boolean;
  isOutbid: boolean;
}

/** Server: `POST /transfer/auction/:id/bid` returns the updated auction
 *  PLUS the just-locked cash amount. The lock amount is the delta
 *  vs the previous lock — useful for UI to show "you've locked £X
 *  in active bids" without a second round-trip. */
interface PlaceBidResponse extends TransferAuction {
  lockedAmount: number;
}

/** Server: `POST /transfer/auction/:id/buyout` is the only
 *  transfer endpoint whose response shape is NOT the auction —
 *  it returns the async settlement job's handle so the UI can
 *  poll / show a queue position. */
interface BuyoutResponse {
  success: boolean;
  transactionId: string;
  status: string;
  message: string;
}

interface TransferTransaction {
  id: string;
  auctionId: number;
  player: Player;
  fromTeam: Team;
  fromTeamId?: number;
  toTeam: Team;
  toTeamId?: number;
  amount: number;
  type: "BUYOUT" | "AUCTION_COMPLETE";
  status: "PENDING" | "PROCESSING" | "COMPLETED" | "FAILED";
  transactionDate: string;
  settledAt?: string;
  season: number;
  /** PWI / exact age at the moment of sale. */
  pwiAtSale?: number | null;
  ageYearsAtSale?: number | null;
  ageDaysAtSale?: number | null;
  playerReleased?: boolean;
}

interface BidRecord {
  teamId: number;
  teamName: string;
  amount: number;
  timestamp: string;
}

interface FinanceSeasonSummary {
  season: number;
  totalIncome: number;
  totalExpense: number;
  net: number;
  ticketIncome: number;
  sponsorship: number;
  prizeMoney: number;
  transferIn: number;
  otherIncome: number;
  wages: number;
  staffExpenses: number;
  youthTeam: number;
  transferOut: number;
  otherExpense: number;
  generatedAt: string;
}

interface FinanceTransaction {
  id: string;
  season: number;
  week: number;
  amount: number;
  type: string;
  description?: string;
  createdAt: string;
}

interface Notification {
  id: string;
  type: string;
  messageKey: string;
  data: Record<string, any>;
  createdAt: number;
  /** Set the first time the manager opens the row; absent/0 = unread. */
  readAt?: number | null;
  expiresAt?: number;
}

/** One option in a weather forecast (2-3 of these sum to 100). */
export type WeatherType =
  | "sunny"
  | "cloudy"
  | "rainy"
  | "windy"
  | "foggy"
  | "snowy";

export interface WeatherForecastEntry {
  weather: WeatherType;
  probability: number;
}

export interface WeatherForecastRes {
  /** YYYY-MM-DD, the forecast target (the day the caller asked about). */
  date: string;
  locationId: string;
  /**
   * The sky a day that has already been drawn got. Present for today and
   * earlier; `null`/absent means the date is still a forecast.
   */
  actual?: WeatherType | null;
  forecasts: WeatherForecastEntry[];
  /**
   * How the data was produced:
   *   - `'persisted'`    — from the `weather` table
   *   - `'generated'`    — synthesised by the service (no row found)
   *   - `'out_of_range'` — target was too far ahead; `forecasts` is empty
   */
  source: "persisted" | "generated" | "out_of_range";
}

/** Public-facing forecast window. Mirrors `MAX_FORECAST_DAYS` on the API. */
export const MAX_FORECAST_DAYS = 2;

interface NotificationListResponse {
  items: Notification[];
  meta: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
    unreadCount: number;
  };
}

interface LeagueNewsItem {
  id: string;
  type: "TRANSFER" | "NEW_MANAGER" | "PROMOTION" | "RELEGATION";
  date: string;
  season?: number;
  playerId?: number;
  playerName?: string;
  fromTeam?: Team;
  toTeam?: Team;
  amount?: number;
  /** How the deal was done: a contract bought out, or an auction won. */
  transferKind?: "buyout" | "auction";
  /** The club this item is about — manager changes and promotions. */
  team?: Team;
  /** Who took charge. `NEW_MANAGER` only. */
  managerId?: string;
  managerName?: string;
  /** Where the club came from. `PROMOTION` / `RELEGATION` only. */
  fromLeagueId?: number;
  fromLeagueName?: string;
  fromLeagueTier?: number;
}

interface LeagueNewsResponse {
  items: LeagueNewsItem[];
  total: number;
}

/** Announcement categories. Mirrors the API enum. */
export type AnnouncementType = "GENERAL" | "FEATURE" | "EVENT" | "MAINTENANCE";

export type AnnouncementTone = "primary" | "tertiary" | "error";

/**
 * One staff announcement as the API serves it: already localised, with
 * `content` as Markdown and `isRead` for the unread dot.
 */
interface Announcement {
  id: number;
  slug: string | null;
  type: AnnouncementType;
  tone: AnnouncementTone;
  isPinned: boolean;
  publishedAt: string | null;
  title: string;
  summary: string | null;
  content: string;
  /** False when the caller asked for `en` and only the zh copy exists. */
  translated: boolean;
  isRead: boolean;
}

interface AnnouncementListResponse {
  items: Announcement[];
  total: number;
  unreadCount: number;
}

/** One row of `GET /players/:id/transfers`. */
export interface PlayerTransfer {
  id: string;
  date: string;
  season: number;
  price: number;
  /** PWI at the time of sale; null for transfers recorded before 2026-11-24. */
  pwi: number | null;
  pwiDisplay: string | null;
  /** Exact age at the time of sale: whole years + leftover days. */
  ageYears: number | null;
  ageDays: number | null;
  fromTeam: { id: string; name: string | null };
  toTeam: { id: string; name: string | null };
}

// ---------- Transfer compare (docs/design/transfer-compare-plan.md §7.1) ----------

export type TransferCompareAgeGroup = "youth" | "developing" | "prime" | "veteran";
export type TransferCompareConfidence = "high" | "medium" | "low" | "none";

export interface TransferCompareSale {
  id: string;
  playerId: number;
  playerName: string;
  seller: { id: string; name: string };
  buyer: { id: string; name: string };
  price: number;
  gameDaysAgo: number;
  season: number;
  ageYears: number;
  ageDays: number;
  position: string | null;
  potentialLevel: number;
  coreSpecialty: string | null;
  coreSpecialtyTier: string | null;
  similarity: number;
  flags: string[];
  playerReleased?: boolean;
}

export interface TransferCompare {
  target: {
    playerId: number;
    ageYears: number;
    ageDays: number;
    ageGroup: TransferCompareAgeGroup;
    positionGroup: "GK" | "OUT";
    potentialLevel: number;
    topSkills: Array<{ key: string; level: number; range: [number, number] }>;
  };
  level: number;
  confidence: TransferCompareConfidence;
  window: { gameDays: number };
  stats: {
    median: number;
    p25: number;
    p75: number;
    mean: number;
    min: number;
    max: number;
    sampleSize: number;
  } | null;
  sales: TransferCompareSale[];
}

export interface TransferMarketTag {
  auctionId: number;
  tag: "below" | "near" | "above" | "unknown";
  median: number | null;
  confidence: TransferCompareConfidence;
}

export interface TransferMarketIndexPoint {
  index: number;
  recentSamples: number;
}

export interface TransferMarketIndex {
  asOfGameDay: number;
  overall: TransferMarketIndexPoint | null;
  byGroup: Partial<Record<"GK" | "OUT", TransferMarketIndexPoint>>;
}

// ---------- Youth / Scout domain types ----------


export interface YouthPlayer {
  id: number;
  name: string;
  age: number;
  createdDay: number;
  nationality?: string;
  isGoalkeeper: boolean;
  potentialLevel?: number;
  potentialRevealed: boolean;
  abilities?: string[];
  revealLevel: number;
  revealedSkills: string[];
  isPromoted: boolean;
  joinedAt: string;
  /** Flattened current skill values (all keys; unrevealed keys also included for fog display). */
  currentSkills?: Record<string, string>;
  /** Flattened potential skill values. */
  potentialSkills?: Record<string, string>;
}



interface YouthMatchTeamSummary {
  id: number;
  name: string;
}

export interface YouthMatch {
  id: number;
  youthLeagueId: number;
  season: number;
  week: number;
  homeYouthTeamId: number;
  awayYouthTeamId: number;
  homeScore: number | null;
  awayScore: number | null;
  status: MatchStatus;
  scheduledAt: string;
  tacticsLocked: boolean;
  homeForfeit: boolean;
  awayForfeit: boolean;
  startedAt?: string | null;
  completedAt?: string | null;
  homeYouthTeam?: YouthMatchTeamSummary;
  awayYouthTeam?: YouthMatchTeamSummary;
}

export interface YouthMatchListResponse {
  items: YouthMatch[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

interface YouthTacticsLineupEntry {
  formation: string;
  lineup: Record<string, string>;
  instructions?: Record<string, unknown> | null;
  substitutions?: unknown[] | null;
}

export interface YouthTactics {
  id: number;
  youthMatchId: number;
  teamId: number;
  formation: string;
  lineup: Record<string, string>;
  instructions?: Record<string, unknown> | null;
  substitutions?: unknown[] | null;
  createdAt: string;
}

export interface YouthMatchEvent {
  id: number;
  youthMatchId: number;
  minute: number;
  second: number;
  type: number;
  typeName: string;
  teamId?: number;
  playerId?: string;
  relatedPlayerId?: number;
  phase: string;
  lane?: string;
  isHome?: boolean;
  isRevealed: boolean;
}

interface Staff {
  id: number;
  name: string;
  role: string;
  level: number;
  salary: number;
  contractExpiry: string;
  autoRenew: boolean;
  isActive: boolean;
  nationality?: string;
  portraitKey?: string;
  terminationFee: number;
  trainedSkill?: string;
}

interface StaffCostSummary {
  staffCount: number;
  maxStaff: number;
  weeklySalary: number;
  salaryByLevel: Record<number, number>;
}

interface CoachAssignment {
  id: number;
  coachId: number;
  playerId: number;
  playerName: string;
  trainingCategory: string;
  assignedAt: string;
}

interface TrainingSkill {
  skill: string;
  current: number;
  potential: number;
  category: string | null;
  remainingToPotential: number;
}

interface TrainingPlayer {
  playerId: number;
  playerName: string;
  assignedCoachId?: number;
  assignedCoachName?: string;
  trainedSkill?: string | null;
  weeksToNextLevel?: number | null;
  age: number;
  stamina: number;
  condition: number;
  experience: number;
  pwi: number;
  weeklyPoints: number;
  skillBreakdown: TrainingSkill[];
  isGoalkeeper: boolean;
  recentMatchMinutes: number;
  exposure: number;
  isLocked: boolean;
}

interface TrainingRosterLock {
  locked: boolean;
  season: number;
  week: number;
  lockedAt?: string;
  lockDeadline: string;
  playerIds: number[];
}

interface TrainingUpdateChange {
  field: string;
  oldValue: number;
  newValue: number;
}

interface TrainingUpdatePlayer {
  playerId: number;
  playerName: string;
  changes: TrainingUpdateChange[];
}

interface TrainingUpdate {
  id: string;
  teamId: number;
  season: number;
  week: number;
  playerUpdates: TrainingUpdatePlayer[];
  createdAt: string;
}

interface SearchTeamResult {
  id: number;
  name: string;
  shortCode: string;
  leagueId: number | null;
  logoUrl: string;
}

interface SearchPlayerResult {
  id: number;
  name: string;
  teamId: number | null;
  teamName?: string;
  leagueId?: number;
  isGoalkeeper: boolean;
}

interface SearchLeagueResult {
  id: number;
  name: string;
  tier: number;
  tierDivision: number;
}

export interface FriendManager {
  id: string;
  username: string;
  displayName: string;
  avatar: string | null;
  supporterLevel: number;
}

export interface FriendTeam {
  id: number;
  name: string;
  shortCode: string;
  logoUrl: string | null;
  leagueId: number | null;
  leagueName: string | null;
}

export interface FriendItem {
  friendshipId: number;
  since: string;
  manager: FriendManager;
  team: FriendTeam | null;
}

export interface FriendRequestItem {
  id: number;
  note: string | null;
  createdAt: string;
  manager: FriendManager;
  team: FriendTeam | null;
}

export interface FriendRequestsResponse {
  incoming: FriendRequestItem[];
  outgoing: FriendRequestItem[];
}

export type FriendRelationStatus =
  | "self"
  | "bot"
  | "blocked"
  | "none"
  | "outgoing_pending"
  | "incoming_pending"
  | "friends";

export interface FriendStatusResponse {
  status: FriendRelationStatus;
  requestId?: number;
}

export type {
  User,
  Team,
  StadiumSummary,
  RecentHomeMatch,
  StadiumConstruction,
  LoginResponse,
  OnboardingTeamSummary,
  OnboardingState,
  League,
  Standing,
  Match,
  Player,
  TransferAuction,
  MyBid,
  PlaceBidResponse,
  BuyoutResponse,
  TransferTransaction,
  BidRecord,
  FinanceTransaction,
  FinanceSeasonSummary,
  PlayerEvent,
  Notification,
  NotificationListResponse,
  LeagueNewsItem,
  LeagueNewsResponse,
  Announcement,
  AnnouncementListResponse,
  Staff,
  StaffCostSummary,
  TrainingPlayer,
  TrainingRosterLock,
  CoachAssignment,
  TrainingUpdate,
  SearchTeamResult,
  SearchPlayerResult,
  SearchLeagueResult,
  MatchEvent,
  MatchTeamStats,
  ComputedStats,
  MatchStatsRes,
  MatchEventsResponse,
  Fan,
  // Tactics
  BenchConfig,
  PitchWidthValue,
  DefensiveLineValue,
  Tactics,
  TacticsResponse,
  TacticsSubstitution,
  TacticsMove,
  TacticsInstructions,
  SubmitTacticsPayload,
  Preset,
  CreatePresetPayload,
};
