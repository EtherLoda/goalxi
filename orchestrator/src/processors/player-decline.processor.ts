import { Injectable, Inject, OnModuleInit, Optional } from '@nestjs/common';
import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { InjectRepository, InjectDataSource } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { Job } from 'bullmq';
import { LOGGER_SERVICE, PinoLoggerService } from '@goalxi/logger';
import {
  applyWeeklyDecline,
  currentSeasonWeek,
  mergePlayerTrainingChanges,
  PlayerEntity,
  PlayerTrainingChange,
  resolveGameStart,
  resolveInitDate,
  SystemConfigEntity,
  TrainingUpdateEntity,
} from '@goalxi/database';

export interface PlayerDeclineResult {
  playersScanned: number;
  playersDeclined: number;
  hitFloorCount: number;
}

/**
 * Weekly senior-decline worker.
 *
 * Runs on **Monday 00:00 UTC**, four days before Friday's regular
 * training settlement (`WeeklySettlementService`). Any skill that
 * crosses an integer band downward (`Math.floor(after) < Math.floor(before)`)
 * is merged directly into `TrainingUpdateEntity` for that `(teamId, season,
 * week)` so Friday's training tick preserves and combines it with stamina,
 * form, and skill gains in the same weekly report.
 *
 * ## Filter
 * `is_youth = false` AND `team.is_bot = false`. Bot rosters must stay
 * frozen so the simulation's "BOTs retire as players arrive" design
 * (see `onboarding-assigner.ts`) keeps producing stable opponents.
 *
 * ## Failure model
 * Writes are batched into a single per-tick transaction with a durable
 * `SystemConfigEntity` idempotency checkpoint (`decline_settled_week:S:W`).
 */
@Injectable()
@Processor('senior-decline-settlement')
export class PlayerDeclineProcessor extends WorkerHost implements OnModuleInit {
  private gameStart: Date;

  /** Inject deterministic RNG for tests; defaults to Math.random. */
  constructor(
    @Inject(LOGGER_SERVICE)
    private readonly logger: PinoLoggerService,
    @InjectRepository(PlayerEntity)
    private readonly playerRepo: Repository<PlayerEntity>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    @Optional()
    private readonly random: () => number = Math.random,
  ) {
    super();
    this.gameStart = resolveGameStart(process.env.GAME_START_DATE);
  }

  async onModuleInit(): Promise<void> {
    if (this.dataSource?.manager) {
      this.gameStart = await resolveInitDate(
        this.dataSource.manager,
        process.env.GAME_START_DATE,
      );
    }
  }

  async process(
    job: Job<{ season?: number; week?: number }, unknown, string>,
  ): Promise<PlayerDeclineResult> {
    this.logger.info(
      '[PlayerDeclineProcessor] Starting senior decline settlement...',
    );
    const start = Date.now();

    const { season, week } =
      typeof job?.data?.season === 'number' &&
      job.data.season > 0 &&
      typeof job?.data?.week === 'number' &&
      job.data.week > 0
        ? { season: job.data.season, week: job.data.week }
        : currentSeasonWeek(new Date(), this.gameStart);

    // Scope: senior + non-bot. The team.isBot=false filter rides
    // on a `team` relation; we don't fetch the full team row to
    // keep the payload small, but TypeORM still has to join.
    const players = await this.playerRepo.find({
      where: { isYouth: false },
      relations: { team: true },
    });
    // Defensive bot filter in case the join missed an edge case
    // (a player row with a null team row, say). The DB WHERE
    // already excluded the obvious cases; this catches the rest.
    // Also defensively skip youth — the find WHERE is `isYouth:
    // false` but tests bypass it with a mock, so the in-memory
    // filter is the only thing standing between a youth and a
    // 0.011*a² decline.
    const seniorPlayers = players.filter(
      (p) => p.team && p.team.isBot === false && p.isYouth === false,
    );
    this.logger.info(
      `[PlayerDeclineProcessor] Scanned ${players.length} player(s); ` +
        `${seniorPlayers.length} eligible (senior, non-bot)`,
    );

    const dirtyPlayers: PlayerEntity[] = [];
    const teamDeclineUpdates = new Map<number, PlayerTrainingChange[]>();
    let playersDeclined = 0;
    let hitFloorCount = 0;

    for (const player of seniorPlayers) {
      if (!player.currentSkills) continue;
      const result = applyWeeklyDecline(player, this.random);
      if (result.deltas.length === 0) continue;
      dirtyPlayers.push(player);
      playersDeclined++;
      if (result.hitFloor) hitFloorCount++;

      // Record any integer-band skill drops for user-owned teams so the
      // weekly training report surfaces Monday's decline alongside Friday's
      // training, stamina, and form changes.
      if (player.team?.userId) {
        const changes: { field: string; oldValue: number; newValue: number }[] =
          [];
        for (const delta of result.deltas) {
          const oldFloor = Math.floor(delta.before);
          const newFloor = Math.floor(delta.after);
          if (oldFloor !== newFloor) {
            changes.push({
              field: `skill:${delta.skillKey}`,
              oldValue: oldFloor,
              newValue: newFloor,
            });
          }
        }
        if (changes.length > 0) {
          const list = teamDeclineUpdates.get(player.team.id) ?? [];
          list.push({
            playerId: player.id,
            playerName: player.name,
            changes,
          });
          teamDeclineUpdates.set(player.team.id, list);
        }
      }

      this.logger.debug(
        `[PlayerDeclineProcessor] Player ${player.name} ` +
          `(id=${player.id}, age=${player.age}): ` +
          `Δ${result.totalLost.toFixed(2)} across ` +
          `${result.deltas.length} skills` +
          (result.hitFloor ? ' [HIT FLOOR]' : ''),
      );
    }

    // Single batched commit with durable weekly idempotency checkpoint.
    let skippedDuplicate = false;
    if (dirtyPlayers.length > 0) {
      await this.dataSource.transaction(async (manager) => {
        const configRepo = manager.getRepository(SystemConfigEntity);
        if (typeof configRepo?.createQueryBuilder === 'function') {
          const checkpointKey = `decline_settled_week:${season}:${week}`;
          const claim = await configRepo
            .createQueryBuilder()
            .insert()
            .into(SystemConfigEntity)
            .values({
              key: checkpointKey,
              value: new Date().toISOString(),
            })
            .orIgnore()
            .execute();
          if (claim.identifiers.length === 0) {
            this.logger.warn(
              `[PlayerDeclineProcessor] S${season}W${week} already settled (${checkpointKey}); skipping duplicate run`,
            );
            skippedDuplicate = true;
            return;
          }
        }

        await manager.getRepository(PlayerEntity).save(dirtyPlayers);

        if (teamDeclineUpdates.size > 0) {
          const txUpdateRepo = manager.getRepository(TrainingUpdateEntity);
          for (const [teamId, updates] of teamDeclineUpdates.entries()) {
            const existing = await txUpdateRepo.findOne({
              where: { teamId, season, week },
            });
            if (existing) {
              const merged = mergePlayerTrainingChanges(
                existing.playerUpdates,
                updates,
              );
              await txUpdateRepo.update(
                { teamId, season, week },
                { playerUpdates: merged },
              );
            } else {
              const inserted = await txUpdateRepo
                .createQueryBuilder()
                .insert()
                .into(TrainingUpdateEntity)
                .values({
                  teamId,
                  season,
                  week,
                  playerUpdates: updates,
                })
                .orIgnore()
                .execute();

              if (inserted.identifiers.length === 0) {
                const raced = await txUpdateRepo.findOne({
                  where: { teamId, season, week },
                });
                const merged = mergePlayerTrainingChanges(
                  raced?.playerUpdates,
                  updates,
                );
                await txUpdateRepo.update(
                  { teamId, season, week },
                  { playerUpdates: merged },
                );
              }
            }
          }
        }
      });
    }

    if (skippedDuplicate) {
      return {
        playersScanned: players.length,
        playersDeclined: 0,
        hitFloorCount: 0,
      };
    }

    const duration = Date.now() - start;
    this.logger.info(
      `[PlayerDeclineProcessor] Done in ${duration}ms — ` +
        `${playersDeclined}/${seniorPlayers.length} players declined, ` +
        `${hitFloorCount} hit skill floor`,
    );

    return {
      playersScanned: players.length,
      playersDeclined,
      hitFloorCount,
    };
  }

  @OnWorkerEvent('completed')
  onCompleted(job: Job) {
    this.logger.debug(`Senior decline settlement job ${job.id} completed`);
  }

  @OnWorkerEvent('failed')
  onFailed(job: Job, err: Error) {
    this.logger.error(
      `Senior decline settlement job ${job.id} failed: ${err.message}`,
    );
  }
}
