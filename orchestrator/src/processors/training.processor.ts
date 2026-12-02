import { Processor, WorkerHost, OnWorkerEvent } from '@nestjs/bullmq';
import { Injectable, Inject, OnModuleInit } from '@nestjs/common';
import { LOGGER_SERVICE, PinoLoggerService } from '@goalxi/logger';
import { InjectRepository, InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { Job } from 'bullmq';
import {
  PlayerEntity,
  SystemConfigEntity,
  TeamEntity,
  TrainingRosterLockEntity,
  TrainingRosterLockEntry,
  TrainingUpdateEntity,
  PlayerTrainingChange,
  mergePlayerTrainingChanges,
  SKILL_CATEGORY_MAP,
  TRAINING_SETTINGS,
  calculateMaxStamina,
  calculateStaminaGain,
  calculateDecay,
  calculateMatchExposure,
  applySpecializedTraining,
  calculateNewForm,
  selectPlayersForFormUpdate,
  currentSeasonWeek,
  resolveGameStart,
  resolveInitDate,
} from '@goalxi/database';

interface PlayerSnapshot {
  stamina: number;
  form: number;
  skills: Record<string, number>;
}

@Injectable()
@Processor('training-settlement')
export class TrainingProcessor extends WorkerHost implements OnModuleInit {
  // Resolved from `system_config.init_date` in `onModuleInit` (with
  // `resolveGameStart(GAME_START_DATE)` as constructor fallback for tests).
  private gameStart: Date;

  constructor(
    @Inject(LOGGER_SERVICE)
    private readonly logger: PinoLoggerService,
    @InjectRepository(PlayerEntity)
    private playerRepo: Repository<PlayerEntity>,
    @InjectRepository(TeamEntity)
    private teamRepo: Repository<TeamEntity>,
    @InjectRepository(TrainingUpdateEntity)
    private trainingUpdateRepo: Repository<TrainingUpdateEntity>,
    @InjectDataSource() private readonly dataSource: DataSource,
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

  // Single source of truth for "what season/week is it right now?".
  // The shared pure function lives in @goalxi/database so api,
  // settlement and simulator all agree on the answer.
  private getCurrentSeasonWeek(): { season: number; week: number } {
    return currentSeasonWeek(new Date(), this.gameStart);
  }

  async process(
    job: Job<{ season?: number; week?: number }, any, string>,
  ): Promise<any> {
    this.logger.info(
      '[TrainingProcessor] Starting training settlement processing...',
    );

    const startTime = Date.now();

    try {
      // Prefer the (season, week) stamped at enqueue time so a delayed or
      // retried job that crosses Monday 00:00 UTC still reads the matching
      // Friday roster lock and writes into the intended week.
      const { season, week } =
        typeof job?.data?.season === 'number' &&
        job.data.season > 0 &&
        typeof job?.data?.week === 'number' &&
        job.data.week > 0
          ? { season: job.data.season, week: job.data.week }
          : this.getCurrentSeasonWeek();

      // ONE transaction for the whole tick.
      //
      // This used to be a transaction PER TEAM. Combined with
      // `attempts: 3` on the enqueue side
      // (`WeeklySettlementService`), that was a double-application bug:
      // a failure at team 700 left teams 1-699 committed, and the retry
      // restarted from team 1 — applying a *second* week of training
      // and stamina regeneration to 699 teams. The old docstring claimed
      // "processors do not need to be idempotent on their own; they get
      // to see the job exactly once", which is false: BullMQ re-invokes
      // `process()` on every attempt.
      //
      // A single transaction makes rollback-then-retry clean, which is
      // the same contract `PlayerDeclineProcessor` and
      // `YouthProgressionProcessor` already use (one transaction per
      // tick). It also moves the reads inside the transaction, so the
      // diff TypeORM computes on save is against a consistent snapshot
      // instead of a mix of pre- and post-transaction reads.
      const result = await this.dataSource.transaction(async (manager) => {
        // Durable DB-level idempotency checkpoint so a manual replay or
        // post-TTL BullMQ re-delivery cannot apply a second week of
        // training/stamina/form to the same (season, week).
        const configRepo = manager.getRepository(SystemConfigEntity);
        if (typeof configRepo?.createQueryBuilder === 'function') {
          const checkpointKey = `training_settled_week:${season}:${week}`;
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
              `[TrainingProcessor] S${season}W${week} already settled (${checkpointKey}); skipping duplicate run`,
            );
            return {
              teamsProcessed: 0,
              playersProcessed: 0,
              playersTrained: 0,
              skippedDuplicate: true,
            };
          }
        }

        const teams = await manager.getRepository(TeamEntity).find();
        this.logger.info(
          `[TrainingProcessor] Processing ${teams.length} teams`,
        );

        let playersProcessed = 0;
        let playersTrained = 0;

        for (const team of teams) {
          const teamResult = await this.processTeamTraining(
            team,
            manager,
            season,
            week,
          );
          playersProcessed += teamResult.playersProcessed;
          playersTrained += teamResult.playersTrained;
        }

        return {
          teamsProcessed: teams.length,
          playersProcessed,
          playersTrained,
          skippedDuplicate: false,
        };
      });

      const duration = Date.now() - startTime;
      this.logger.info(
        `[TrainingProcessor] Training settlement completed! ` +
          `${result.playersTrained}/${result.playersProcessed} players received training ` +
          `in ${duration}ms`,
      );

      return {
        teamsProcessed: result.teamsProcessed,
        playersProcessed: result.playersProcessed,
        playersTrained: result.playersTrained,
        durationMs: duration,
      };
    } catch (error) {
      this.logger.error(
        `[TrainingProcessor] Training settlement failed: ${error.message}`,
        error.stack,
      );
      throw error;
    }
  }

  private async processTeamTraining(
    team: TeamEntity,
    manager: EntityManager,
    season: number,
    week: number,
  ): Promise<{
    playersProcessed: number;
    playersTrained: number;
  }> {
    // Skip bot teams
    if (team.isBot) {
      return { playersProcessed: 0, playersTrained: 0 };
    }

    // Every read below goes through the transaction's manager so the
    // whole tick sees one consistent snapshot and the writes can't
    // clobber a column another processor changed in between.
    const playerRepo = manager.getRepository(PlayerEntity);

    // Training reads ONLY the roster snapshot taken two hours earlier.
    // If the lock is missing (the lock scheduler did not run), skip the
    // team for this week rather than falling back to the live
    // assignments — a fallback would let a manager who missed the
    // deadline still train a changed roster.
    const lock = await manager
      .getRepository(TrainingRosterLockEntity)
      .findOne({ where: { teamId: team.id, season, week } });
    if (!lock) {
      this.logger.warn(
        `[TrainingProcessor] No roster lock for team ${team.id} ` +
          `S${season}W${week}; skipping skill training, but still updating ` +
          `stamina/form`,
      );
    }

    // Stamina intensity and the fitness-coach bonus are snapshotted at
    // lock time so changing the slider after the deadline cannot alter
    // this week's tick either. If the lock scheduler missed the team we
    // still run the non-skill part of the weekly cycle (stamina + form)
    // with neutral coach inputs; form must not freeze just because the
    // roster snapshot is missing.
    const staminaIntensity =
      lock?.staminaIntensity ?? team.staminaTrainingIntensity ?? 0.1;
    const fitnessCoachBonus = lock?.fitnessCoachBonus ?? 1;

    // A player can be assigned to at most one coach, but the list shape
    // tolerates legacy lock rows with multiple entries.
    const playerAssignments = new Map<number, TrainingRosterLockEntry[]>();
    for (const entry of lock?.entries ?? []) {
      const list = playerAssignments.get(entry.playerId) ?? [];
      list.push(entry);
      playerAssignments.set(entry.playerId, list);
    }

    // Get all players on the team
    const players = await playerRepo.find({
      where: { teamId: team.id },
    });

    // Snapshot old values before processing
    const playerSnapshots = new Map<number, PlayerSnapshot>();
    for (const player of players) {
      const skills: Record<string, number> = {};
      this.forEachSkill(player.currentSkills, (key, value) => {
        skills[key] = value;
      });
      playerSnapshots.set(player.id, {
        stamina: player.stamina,
        form: player.form,
        skills,
      });
    }

    let playersTrained = 0;
    // Youth are loaded (the snapshot pass above walks them) but skipped
    // below — their growth belongs to `YouthProgressionProcessor`, which
    // also owns the `revealLevel` sync. Count them separately so the
    // summary line doesn't report them as processed; the previous code
    // returned `players.length`, over-reporting by the squad's youth
    // count on every team, every week.
    let playersSkipped = 0;
    const dirtyPlayers: PlayerEntity[] = [];
    const dirtyPlayerIds = new Set<number>();
    const markDirty = (player: PlayerEntity): void => {
      if (dirtyPlayerIds.has(player.id)) return;
      dirtyPlayerIds.add(player.id);
      dirtyPlayers.push(player);
    };

    // Per-player training outcome, reused by the form pass so form is
    // driven by this week's actual work rather than a second, divergent
    // computation.
    const trainingMeta = new Map<
      number,
      { trained: boolean; levelsGained: number }
    >();

    for (const player of players) {
      // Skip youth players
      if (player.isYouth) {
        playersSkipped++;
        continue;
      }

      // === STAMINA CALCULATION (ALL PLAYERS) ===
      const staminaGain = calculateStaminaGain(
        staminaIntensity,
        fitnessCoachBonus,
      );
      const decay = calculateDecay(player.fractionalAge, player.stamina);
      const netStaminaChange = staminaGain - decay;

      // Age-scaled ceiling via the shared helper, NOT a hardcoded
      // `8.99`. `calculateMaxStamina(age)` is `9.0 - (age-17)*0.075`, so
      // a 36-year-old tops out at 7.575. The old inline literal let older
      // players bank the full cap, contradicting the shared contract
      // that the rest of the system reads.
      const newStamina = Math.max(
        0,
        Math.min(
          calculateMaxStamina(player.fractionalAge),
          player.stamina + netStaminaChange,
        ),
      );
      player.stamina = Math.round(newStamina * 100) / 100;

      // === SPECIALIZED TRAINING (EVERY ASSIGNED COACH APPLIES) ===
      const myAssignments = playerAssignments.get(player.id) ?? [];

      // Severe injury: the player cannot train this week. Stamina
      // still updates above (resting on the recovery table still
      // helps the body heal), but specialized training would be
      // wasted on a player who can't play next match anyway.
      const trainingAllowed = player.injuryState !== 'severe';
      const exposure = trainingAllowed
        ? calculateMatchExposure(player.recentMatchMinutes ?? 0)
        : 0;
      let levelsGained = 0;
      let totalPointsSpent = 0;

      if (trainingAllowed) {
        for (const assignment of myAssignments) {
          const categorySkills = SKILL_CATEGORY_MAP[assignment.trainingCategory] ?? [];
          const resolvedTrainedSkill =
            assignment.trainedSkill ?? categorySkills[0] ?? null;
          const result = applySpecializedTraining(
            player.id,
            player.fractionalAge,
            player.currentSkills,
            player.potentialSkills,
            player.isGoalkeeper,
            staminaIntensity,
            // 1 + assignedCoachLevel × BONUS_PER_LEVEL. Keep this in
            // lockstep with `computeWeeklyTrainingPoints`.
            1 + assignment.coachLevel * TRAINING_SETTINGS.COACH_BONUS_PER_LEVEL,
            1, // 1 week
            resolvedTrainedSkill,
            // Never let a coach train outside their category. A
            // STRENGTH_COACH can only touch pace/strength; a technical
            // coach only finishing/passing/dribbling/defending, etc.
            categorySkills,
            exposure,
          );
          totalPointsSpent += result.totalPointsSpent;
          levelsGained += result.skillsGained.reduce(
            (sum, gain) => sum + gain.levels,
            0,
          );
        }
      }

      // Only count a player as having trained when points were actually
      // spent on a skill below potential — an all-maxed player with a
      // coach attached does not get spurious dirty writes or trained credit.
      trainingMeta.set(player.id, {
        trained: trainingAllowed && totalPointsSpent > 0,
        levelsGained,
      });

      // === COLLECT DIRTY PLAYERS (batched save below) ===
      // #4: base the dirty check on the actual rounded stamina delta
      // and actual spent training points, NOT on the unrounded stamina
      // delta or theoretical weekly points.
      const oldStamina = playerSnapshots.get(player.id)?.stamina;
      const staminaChanged =
        oldStamina === undefined
          ? false
          : Math.abs(player.stamina - oldStamina) > 1e-6;
      const hasTraining = totalPointsSpent > 0 || staminaChanged;

      if (hasTraining) {
        markDirty(player);
        playersTrained++;

        this.logger.debug(
          `[TrainingProcessor] Player ${player.name} (${player.id}): ` +
            `stamina ${player.stamina.toFixed(2)} (${netStaminaChange >= 0 ? '+' : ''}${netStaminaChange.toFixed(2)}), ` +
            `specialized pts spent: ${totalPointsSpent.toFixed(2)} (${myAssignments.length} coach(es), ` +
            `exposure ${(exposure * 100).toFixed(0)}%)`,
        );
      }
    }

    // === FORM (SELECTED SUBSET ONLY) ===
    // Deliberately part of the same transaction and the same weekly
    // tick as stamina/training: form reads post-stamina values and the
    // training result, so splitting it into the condition worker would
    // let it race on `recentMatchMinutes` and use stale stamina.
    //
    // Only about one third of the squad moves each week. The selector
    // weights by weeks-since-last-change, so a player who keeps missing
    // the random draw becomes increasingly likely to be picked.
    const formCandidates = players.filter((player) => !player.isYouth);
    const selectedForForm = selectPlayersForFormUpdate(
      formCandidates,
      season,
      week,
    );
    let formChangedCount = 0;

    for (const player of selectedForForm) {
      const meta = trainingMeta.get(player.id) ?? {
        trained: false,
        levelsGained: 0,
      };
      const oldForm = player.form;
      const newForm = calculateNewForm({
        playerId: player.id,
        currentForm: oldForm,
        recentMatchMinutes: player.recentMatchMinutes ?? 0,
        stamina: player.stamina,
        maxStamina: calculateMaxStamina(player.fractionalAge),
        trained: meta.trained,
        levelsGained: meta.levelsGained,
        injured: player.currentInjuryValue > 0,
        composure: player.currentSkills?.mental?.composure ?? 10,
        experience: player.experience ?? 0,
      });

      if (Math.abs(newForm - oldForm) > 1e-6) {
        player.form = newForm;
        player.formLastChangedSeason = season;
        player.formLastChangedWeek = week;
        markDirty(player);
        formChangedCount++;
      }
    }

    // The exposure window ends at this tick. Reset for every non-youth
    // player, including those with no training/stamina/form change, so
    // unused minutes cannot leak into a later week.
    for (const player of players) {
      if (player.isYouth) continue;
      if ((player.recentMatchMinutes ?? 0) === 0) continue;
      player.recentMatchMinutes = 0;
      markDirty(player);
    }

    this.logger.debug(
      `[TrainingProcessor] Team ${team.id} S${season}W${week}: ` +
        `${formChangedCount}/${formCandidates.length} form update(s)`,
    );

    // Build playerUpdates after all players processed
    const playerUpdates: PlayerTrainingChange[] = [];

    for (const player of players) {
      if (player.isYouth) continue;

      const oldSnapshot = playerSnapshots.get(player.id);
      if (!oldSnapshot) continue;

      const changes: { field: string; oldValue: number; newValue: number }[] =
        [];

      // Check stamina change on the native 0-8 integer ladder.
      const oldStaminaFloor = Math.floor(oldSnapshot.stamina);
      const newStaminaFloor = Math.floor(player.stamina);
      if (oldStaminaFloor !== newStaminaFloor) {
        changes.push({
          field: 'stamina',
          oldValue: oldStaminaFloor,
          newValue: newStaminaFloor,
        });
      }

      // Check form change on the native 1-8 integer ladder.
      const oldFormFloor = Math.floor(oldSnapshot.form);
      const newFormFloor = Math.floor(player.form);
      if (oldFormFloor !== newFormFloor) {
        changes.push({
          field: 'form',
          oldValue: oldFormFloor,
          newValue: newFormFloor,
        });
      }

      // Check skills
      this.forEachSkill(player.currentSkills, (skill, value) => {
        const oldValue = oldSnapshot.skills[skill] ?? 0;
        const oldFloor = Math.floor(oldValue);
        const newFloor = Math.floor(value);
        if (oldFloor !== newFloor) {
          changes.push({
            field: `skill:${skill}`,
            oldValue: oldFloor,
            newValue: newFloor,
          });
        }
      });

      if (changes.length > 0) {
        playerUpdates.push({
          playerId: player.id,
          playerName: player.name,
          changes,
        });
      }
    }

    // Writes join the tick-wide transaction opened in `process()`. No
    // per-team transaction — see the note there on why per-team
    // commits + `attempts: 3` double-applied a week of training.
    //
    // NOTE on `save(array)`: TypeORM 0.3 emits ONE UPDATE per entity in
    // the array (plus a single `WHERE id IN (...)` pre-read). It is not
    // a single bulk statement — the old "single batched UPDATE instead
    // of one per player" comment overstated it. The win vs. a per-player
    // loop is the transaction count, not the statement count.
    if (dirtyPlayers.length > 0) {
      await playerRepo.save(dirtyPlayers);
    }

    if (playerUpdates.length > 0 && team.userId) {
      const txTrainingUpdateRepo = manager.getRepository(TrainingUpdateEntity);
      // Monday's `PlayerDeclineProcessor` may already have written skill
      // decline entries for this (teamId, season, week). Merge instead of
      // clobbering so both decline and Friday training/stamina/form show up
      // in the same weekly report.
      const existing = await txTrainingUpdateRepo.findOne({
        where: { teamId: team.id, season, week },
      });

      if (existing) {
        const merged = mergePlayerTrainingChanges(
          existing.playerUpdates,
          playerUpdates,
        );
        await txTrainingUpdateRepo.update(
          { teamId: team.id, season, week },
          { playerUpdates: merged },
        );
        this.logger.debug(
          `[TrainingProcessor] Merged training update for team ${team.id} S${season}W${week}: ${merged.length} players with changes`,
        );
      } else {
        // Backed by `UQ_training_update_team_season_week` so concurrent
        // inserts cannot create duplicate rows.
        const inserted = await txTrainingUpdateRepo
          .createQueryBuilder()
          .insert()
          .into(TrainingUpdateEntity)
          .values({
            teamId: team.id,
            season,
            week,
            playerUpdates,
          })
          .orIgnore()
          .execute();

        if (inserted.identifiers.length === 0) {
          const raced = await txTrainingUpdateRepo.findOne({
            where: { teamId: team.id, season, week },
          });
          const merged = mergePlayerTrainingChanges(
            raced?.playerUpdates,
            playerUpdates,
          );
          await txTrainingUpdateRepo.update(
            { teamId: team.id, season, week },
            { playerUpdates: merged },
          );
          this.logger.debug(
            `[TrainingProcessor] Updated training update for team ${team.id} S${season}W${week}: ${merged.length} players with changes`,
          );
        } else {
          this.logger.debug(
            `[TrainingProcessor] Created training update for team ${team.id} S${season}W${week}: ${playerUpdates.length} players with changes`,
          );
        }
      }
    }

    return {
      playersProcessed: players.length - playersSkipped,
      playersTrained,
    };
  }

  /**
   * Walk every (skill, value) pair across the four skill categories
   * on a `currentSkills` payload. Used by both the snapshot pass
   * (flatten into a single record) and the diff pass (compare to
   * the snapshot and emit a `PlayerTrainingChange`). Centralising
   * the traversal means adding a fifth category later (or renaming
   * one) is a one-line change in this method.
   */
  private forEachSkill(
    currentSkills: unknown,
    fn: (key: string, value: number) => void,
  ): void {
    if (!currentSkills) return;
    const skills = currentSkills as Record<
      string,
      Record<string, number> | undefined
    >;
    for (const category of [
      'physical',
      'technical',
      'mental',
      'setPieces',
    ] as const) {
      const sub = skills[category];
      if (!sub) continue;
      for (const [key, value] of Object.entries(sub)) {
        fn(key, value);
      }
    }
  }

  @OnWorkerEvent('completed')
  onCompleted(job: Job) {
    this.logger.debug(`Training settlement job ${job.id} completed`);
  }

  @OnWorkerEvent('failed')
  onFailed(job: Job, err: Error) {
    this.logger.error(
      `Training settlement job ${job.id} failed: ${err.message}`,
    );
  }
}

/**
 * Form (1.00-8.99) and stamina (0.00-8.99) are exposed as integer floors
 * (`Math.floor`, mapping directly onto `SKILL_TIERS[0..8]`) in the weekly
 * report. A change becomes visible only when the player crosses an integer
 * boundary; sub-tier drift is intentionally hidden.
 */
export function isReportableConditionChange(
  oldValue: number,
  newValue: number,
): boolean {
  return Math.floor(oldValue) !== Math.floor(newValue);
}
