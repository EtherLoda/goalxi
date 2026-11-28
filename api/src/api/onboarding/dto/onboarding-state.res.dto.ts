import { UserOnboardingStatus } from '@goalxi/database';
import { Expose, Type } from 'class-transformer';

/**
 * Subset of `TeamResDto` exposed to the onboarding endpoint.
 *
 * We deliberately do NOT reuse `TeamResDto` here — that DTO
 * includes presentation fields like `jerseyColor*` and `benchConfig`
 * which the onboarding screen doesn't need. The narrower shape
 * also keeps the `state` payload stable if `TeamResDto` evolves
 * (e.g. we add `foundedYear` later, the onboarding screen should
 * not have to revisit its render code).
 */
export class OnboardingTeamSummaryDto {
  @Expose()
  id!: string;

  @Expose()
  name!: string;

  @Expose()
  shortCode!: string;

  @Expose()
  leagueId!: string | null;

  @Expose()
  isBot!: boolean;

  @Expose()
  eloRating!: number;

  @Expose()
  botLevel!: number;

  /**
   * The club's ground, so nav shells can link straight to `/stadium/:id`
   * without a second lookup. The team row does not own this id — the
   * `stadium.team_id` FK does — so it is read from the stadium row and is
   * null for a club whose ground row is missing.
   */
  @Expose()
  stadiumId!: string | null;

  /**
   * Crest art in object storage. Carried on the summary so the nav shell and
   * the dashboard can draw the club badge without fetching the full team row.
   */
  @Expose()
  logoUrl?: string | null;

  @Expose()
  moraleLevel?: number;

  @Expose()
  powerRating?: number;
}

/**
 * Response shape for `GET /onboarding/state`.
 *
 * `status` mirrors `UserEntity.onboardingStatus`; `hasTeam` is a
 * derived boolean that's `true` exactly when the lookup found a
 * non-BOT team row. The two are technically redundant today
 * (status=ACTIVE ⇒ hasTeam=true by construction), but the
 * `getOnboardingState` service can downgrade an inconsistent row
 * (status=ACTIVE but no team) to `hasTeam=false` and we want the
 * frontend to see both pieces so it can render a sensible
 * message.
 *
 * The earlier "needs name" flag is gone: the user provides the
 * club name in the register form and the orchestrator worker
 * stamps it directly onto the new team — no separate rename
 * step is needed (and the `/onboarding/select` page simply
 * routes the user to `/dashboard` once `hasTeam` is true).
 */
export class OnboardingStateResDto {
  @Expose()
  status!: UserOnboardingStatus;

  @Expose()
  hasTeam!: boolean;

  @Expose()
  @Type(() => OnboardingTeamSummaryDto)
  team!: OnboardingTeamSummaryDto | null;

  /**
   * Set while a bankrupt manager is serving their cooldown. The frontend
   * uses it to render the countdown and to keep the claim button disabled
   * until the timestamp passes.
   */
  @Expose()
  bankruptcyUntil!: Date | null;
}
