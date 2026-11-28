import { QueueName } from '@/constants/job.constant';
import { ValidationException } from '@/exceptions/validation.exception';
import {
  calculateTeamPowerRating,
  DEFAULT_ROSTER_POWER,
  getMoraleDisplayLevel,
  StadiumEntity,
  TeamEntity,
  UserEntity,
  UserOnboardingStatus,
  Uuid,
} from '@goalxi/database';
import { LOGGER_SERVICE, PinoLoggerService } from '@goalxi/logger';
import { InjectQueue } from '@nestjs/bullmq';
import { ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Queue } from 'bullmq';
import { Repository } from 'typeorm';

import { ErrorCode } from '@/constants/error-code.constant';
import { OnboardingStateResDto } from './dto/onboarding-state.res.dto';

/**
 * Payload the API hands to the orchestrator worker for each
 * `assign-team` job. Keep the shape tiny — every byte is a
 * Redis hop — and version the discriminator so a future
 * schema bump (e.g. carrying the user's locale for the
 * welcome message) can roll out without a queue flush.
 */
export interface AssignTeamJobPayload {
  v: 1 | 2;
  userId: string;
  teamName?: string | null;
}

/**
 * Read + trigger surface for the onboarding state machine.
 *
 * The actual "pick a BOT and claim it" work runs in
 * `orchestrator/src/processors/onboarding.processor.ts` via a
 * BullMQ job. This service:
 *
 *   - exposes `/onboarding/state` so the frontend can poll
 *     for the worker's progress without holding a websocket
 *     open; and
 *   - emits a new `assign-team` job for the manual retry
 *     path (`POST /onboarding/claim`).
 *
 * Why the API does not run the claim itself: the register
 * path is the hot path; we want to return the JWT in under
 * 100ms even when 50 simultaneous registrations land. Fanning
 * out the heavy work to settlement keeps the API responsive
 * and lets the existing BullMQ retry/observability tooling
 * cover the new pipeline for free.
 */
@Injectable()
export class OnboardingService {
  constructor(
    @Inject(LOGGER_SERVICE)
    private readonly logger: PinoLoggerService,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
    @InjectRepository(TeamEntity)
    private readonly teamRepo: Repository<TeamEntity>,
    @InjectRepository(StadiumEntity)
    private readonly stadiumRepo: Repository<StadiumEntity>,
    @InjectQueue(QueueName.ONBOARDING)
    private readonly onboardingQueue: Queue<AssignTeamJobPayload>,
  ) {}

  /**
   * Read the user's onboarding state. Used by the frontend's
   * `AuthContext` on every navigation to decide between
   * `/dashboard` and `/onboarding/select`.
   */
  async getOnboardingState(userId: string): Promise<OnboardingStateResDto> {
    const user = await this.userRepo.findOne({
      where: { id: userId as Uuid },
      select: ['id', 'onboardingStatus', 'bankruptcyUntil'],
    });
    if (!user) {
      throw new ValidationException(ErrorCode.E002, 'User not found');
    }

    if (user.onboardingStatus === UserOnboardingStatus.ACTIVE) {
      const team = await this.teamRepo.findOne({
        where: { userId: userId as Uuid, isBot: false },
      });
      if (team) {
        // The stadium pointer lives on the `stadium` row (`team_id`), not on
        // the team, so it costs one indexed read to hand the client an
        // addressable stadium id. Worth it: every nav render would otherwise
        // have to resolve it through a second endpoint.
        const stadium = await this.stadiumRepo.findOne({
          where: { teamId: team.id },
          select: ['id'],
        });
        return {
          status: UserOnboardingStatus.ACTIVE,
          hasTeam: true,
          team: {
            id: team.id,
            name: team.name,
            shortCode: team.shortCode,
            leagueId: team.leagueId,
            isBot: team.isBot,
            eloRating: team.eloRating,
            botLevel: team.botLevel,
            stadiumId: stadium?.id ?? null,
            logoUrl: team.logoUrl || null,
            moraleLevel: getMoraleDisplayLevel(team.morale),
            powerRating: Math.round(
              calculateTeamPowerRating(
                team.rosterPower ?? DEFAULT_ROSTER_POWER,
                team.perfDelta ?? 0,
              ),
            ),
          },
          bankruptcyUntil: user.bankruptcyUntil ?? null,
        };
      }
      // ACTIVE in the user row but no team row exists — the
      // team was hard-deleted out from under the user. Demote
      // to TEAMLESS so the next /claim attempt can re-assign.
      this.logger.warn(
        `[Onboarding] userId=${userId} status=active but no team row — falling back to teamless`,
      );
    }

    return {
      status: user.onboardingStatus,
      hasTeam: false,
      team: null,
      bankruptcyUntil: user.bankruptcyUntil ?? null,
    };
  }

  /**
   * Manually enqueue an `assign-team` job for the given user.
   *
   * Used by `POST /onboarding/claim` (manual retry) and as a
   * safety valve from `AuthService.register` if the original
   * `register`-time enqueue somehow failed (e.g. Redis blip).
   *
   * The function is safe to call repeatedly — BullMQ's jobId
   * dedup ensures only one job runs per enqueue window, and
   * the worker itself is idempotent (see
   * `OnboardingAssigner.claim`'s existing-team short-circuit).
   *
   * `teamName` is the user-supplied club name from the
   * register form. The assigner writes it directly to
   * `team.name`; pass `null` / `undefined` to use the
   * `DEFAULT_TEAM_NAME` fallback (legacy `POST /onboarding/claim`
   * callers don't have a name to forward).
   *
   * Why `assign-team-{userId}` and not `assign-team:{userId}`?
   * BullMQ 5.x's `Job.validateOptions` rejects custom job
   * ids that contain `:` (see `bullmq/classes/job.js`'s
   * `validateOptions`). The previous code used `:` as a
   * separator and was silently throwing inside
   * `Queue.add()`'s `Job.create`, which `AuthService.register`
   * caught and swallowed — leaving the user stuck in
   * TEAMLESS with no enqueue record. The dash form below
   * passes `validateOptions` cleanly. See
   * `api/scripts/_add-test.cjs` for the reproducer.
   */
  async enqueueAssignTeam(
    userId: string,
    teamName?: string | null,
  ): Promise<void> {
    const user = await this.userRepo.findOne({
      where: { id: userId as Uuid },
      select: ['id', 'bankruptcyUntil'],
    });
    if (user?.bankruptcyUntil && user.bankruptcyUntil.getTime() > Date.now()) {
      throw new ForbiddenException({
        message: ErrorCode.E004,
        code: ErrorCode.E004,
        bankruptcyUntil: user.bankruptcyUntil,
      });
    }

    // We deliberately do NOT pass a custom `jobId` to
    // `Queue.add`. The previous version used
    // `assign-team-{userId}` as a dedup key, but that collided
    // with BullMQ's jobId semantics: a failed job's hash is
    // still in Redis (BullMQ preserves it for inspection), so
    // a manual retry would either (a) merge into the failed
    // record and never create a new run, or (b) error out on
    // the second `add`. Letting BullMQ pick a fresh id per
    // `add()` is the simplest correct behaviour: every retry
    // is a brand-new run, and the worker's
    // `OnboardingAssigner.claim` is already idempotent (it
    // short-circuits if the user already owns a team).
    //
    // Bumped to `v: 2` to carry `teamName` to the worker.
    // Legacy v1 jobs (no field) are accepted by the worker
    // and fall back to the default name.
    await this.onboardingQueue.add(
      'assign-team',
      { v: 2, userId, teamName: teamName ?? null },
      {
        attempts: 3,
        backoff: { type: 'exponential', delay: 1500 },
        // Reasonable cap so a broken worker can't pin a job
        // for 24h. With attempts: 3 and 1.5s base, total
        // ~10s of retry, which is way below this cap.
        removeOnComplete: { age: 3600, count: 1000 },
        removeOnFail: { age: 86400 },
      },
    );
    this.logger.log(
      `[Onboarding] enqueueAssignTeam userId=${userId} teamName=${teamName ?? '<default>'} (fresh job id per add)`,
    );
  }
}
