import {
  FanExpectation,
  MatchStatus,
  MatchType,
  WeatherType,
  YouthMatchKind,
} from '@goalxi/database';

export class MatchResDto {
  id!: number;
  leagueId!: number;
  season!: number;
  week!: number;
  round?: number;
  homeTeamId!: number;
  awayTeamId!: number;
  homeScore!: number | null;
  awayScore!: number | null;
  status!: MatchStatus;
  type!: MatchType;
  isYouth?: boolean;
  youthKind?: YouthMatchKind | null;
  scheduledAt!: Date;
  simulationCompletedAt!: Date | null;
  homeTeam!: {
    id: number;
    name: string;
    logo: string | null;
    moraleLevel?: number;
    powerRating?: number;
  };
  awayTeam!: {
    id: number;
    name: string;
    logo: string | null;
    moraleLevel?: number;
    powerRating?: number;
  };

  // Phase 4: Match automation fields
  tacticsLocked!: boolean;
  homeForfeit!: boolean;
  awayForfeit!: boolean;
  firstHalfInjuryTime!: number | null;
  secondHalfInjuryTime!: number | null;
  hasExtraTime!: boolean;

  // Computed fields
  homeTacticsSet?: boolean;
  awayTacticsSet?: boolean;

  // Match-day context. Populated by the scheduler at tactics-lock time
  // (`match.weather`) and by the pre-sim scheduler
  // (`match.attendance`); the simulator then emits them as separate
  // `weather_announcement` and `attendance_announcement` events at
  // minute 0. Both columns are denormalised onto the entity so the
  // FE never has to dig through events to render the right-column
  // info card.
  weather?: WeatherType | null;
  attendance?: number | null;
  /**
   * Stadium display name. Resolved from `match.stadium.name` when the
   * relation is loaded (single match fetch); `null` for list responses
   * that don't join the stadium row.
   */
  venue?: string | null;

  /**
   * Cup context, populated by `MatchService.findOne` only when
   * `type === 'cup'` (single-match fetch). `null` for league matches
   * and for list responses (the FE doesn't need it to render the
   * matches list / archive / type-filter — the type badge is enough
   * there). The bracket page reads cupId from the URL, not from the
   * match entity.
   *
   * The `cupId` is resolved via a single
   * `CupBracketSlotEntity.findOne({ where: { matchId: id } })` —
   * both slot perspectives of a match share the same `matchId`, so
   * one row is enough. If a cup match has no slot row (shouldn't
   * happen in normal flow) the fields stay `null` and the FE
   * hides the "View bracket" link.
   */
  cupId?: number | null;
  cupRound?: number | null;

  /** League display name, resolved from the loaded league relation. */
  leagueName?: string | null;
  /** Venue capacity, from the loaded stadium relation. */
  capacity?: number | null;
  /**
   * The venue stadium's own id — the address its page is linked by
   * (`/stadium/:id`). Not derived from `homeTeamId`: a neutral-venue cup
   * final is played at a third club's ground.
   */
  stadiumId?: number | null;
  /** Gate receipts credited to the home team at settlement. */
  ticketRevenue?: number | null;

  /**
   * Live clock, in in-game minutes. Only set while the match is
   * IN_PROGRESS — the list served the final score of a running match
   * (the row is written when the sim finishes, hours before the reveal
   * timeline ends), so the dashboard card both leaked the result and had
   * no clock. For a live row `homeScore`/`awayScore` are re-derived from
   * revealed goals for the same reason.
   */
  currentMinute?: number | null;

  /**
   * 7-tier pre-match fan expectation derived from TeamPowerRating.
   * Only populated for competitive senior matches; never exposes raw ratings.
   */
  homeFanExpectation?: FanExpectation | null;
  awayFanExpectation?: FanExpectation | null;
}
