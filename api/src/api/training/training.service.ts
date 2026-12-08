import {
  calculateMatchExposure,
  calculatePlayerPWI,
  CoachAssignmentInput,
  CoachPlayerAssignmentEntity,
  computeWeeklyTrainingPoints,
  currentSeasonWeek,
  estimateWeeksToNextSkillLevel,
  getSeniorFullExposureMinutes,
  PlayerEntity,
  resolveGameStart,
  resolveInitDate,
  StaffEntity,
  TrainingRosterLockEntity,
  TrainingUpdateEntity,
} from '@goalxi/database';
import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';

@Injectable()
export class TrainingService implements OnModuleInit {
  private readonly logger = new Logger(TrainingService.name);

  constructor(
    @InjectRepository(PlayerEntity)
    private playerRepo: Repository<PlayerEntity>,
    @InjectRepository(StaffEntity)
    private staffRepo: Repository<StaffEntity>,
    @InjectRepository(CoachPlayerAssignmentEntity)
    private assignmentRepo: Repository<CoachPlayerAssignmentEntity>,
    @InjectRepository(TrainingUpdateEntity)
    private trainingUpdateRepo: Repository<TrainingUpdateEntity>,
    @InjectRepository(TrainingRosterLockEntity)
    private rosterLockRepo: Repository<TrainingRosterLockEntity>,
  ) {
    this.gameStart = resolveGameStart(process.env.GAME_START_DATE);
  }

  private gameStart: Date;

  async onModuleInit(): Promise<void> {
    if (this.rosterLockRepo?.manager) {
      this.gameStart = await resolveInitDate(
        this.rosterLockRepo.manager,
        process.env.GAME_START_DATE,
      );
    }
  }

  /**
   * Calculate weekly training preview for all players on a team.
   *
   * The weekly-points math goes through `computeWeeklyTrainingPoints`
   * — the SAME pure helper the orchestrator worker uses — so the number
   * the manager sees on the training page can never disagree with the
   * number actually applied to the player in the Friday 12:00 UTC tick.
   */
  async getWeeklyTrainingPreview(
    teamId: number,
    staminaIntensity: number,
  ): Promise<TrainingPreviewDto[]> {
    const { season, week } = currentSeasonWeek(new Date(), this.gameStart);
    const lock = await this.rosterLockRepo.findOne({
      where: { teamId, season, week },
    });

    // After the deadline, preview the frozen roster. Before it, project
    // the current editable assignments. `staminaIntensity` is also
    // frozen so a post-deadline slider change cannot alter the number.
    const staffList = lock
      ? []
      : await this.staffRepo.find({ where: { teamId, isActive: true } });
    const assignments =
      lock || staffList.length === 0
        ? []
        : await this.assignmentRepo.find({
            where: { coachId: In(staffList.map((s) => s.id)) },
          });

    const staffById = new Map(staffList.map((staff) => [staff.id, staff]));
    const effectiveStaminaIntensity = lock
      ? lock.staminaIntensity
      : staminaIntensity;

    // A player can be assigned to at most one coach. Keep the list
    // shape so the preview and the orchestrator worker share the same
    // data handling, including legacy rows from before the rule.
    const playerAssignments = new Map<
      number,
      Array<{
        coachId: number;
        coachName: string;
        coachLevel: number;
        trainedSkill?: string | null;
      }>
    >();

    if (lock) {
      for (const entry of lock.entries ?? []) {
        const list = playerAssignments.get(entry.playerId) ?? [];
        list.push({
          coachId: Number(entry.coachId),
          coachName: entry.coachName,
          coachLevel: entry.coachLevel,
          trainedSkill: entry.trainedSkill,
        });
        playerAssignments.set(entry.playerId, list);
      }
    } else {
      for (const assignment of assignments) {
        const coach = staffById.get(assignment.coachId);
        if (!coach) continue;
        const list = playerAssignments.get(assignment.playerId) ?? [];
        list.push({
          coachId: coach.id,
          coachName: coach.name,
          coachLevel: coach.level,
          trainedSkill: coach.trainedSkill,
        });
        playerAssignments.set(assignment.playerId, list);
      }
    }

    const players = await this.playerRepo.find({
      where: { teamId },
    });

    const previews: TrainingPreviewDto[] = [];

    for (const player of players) {
      if (player.isYouth) continue;

      const myAssignments = playerAssignments.get(player.id) ?? [];
      const coachInputs: CoachAssignmentInput[] = [];
      let firstCoachId: number | undefined;
      let firstCoachName: string | undefined;
      let firstCoachTrainedSkill: string | null = null;
      for (const assignment of myAssignments) {
        coachInputs.push({
          level: assignment.coachLevel,
          trainedSkill: assignment.trainedSkill,
        });
        if (!firstCoachId) {
          firstCoachId = assignment.coachId;
          firstCoachName = assignment.coachName;
          firstCoachTrainedSkill = assignment.trainedSkill ?? null;
        }
      }

      const recentMatchMinutes = player.recentMatchMinutes ?? 0;
      const fullExposureMinutes = getSeniorFullExposureMinutes(
        player.isGoalkeeper,
      );
      const weeklyPoints = computeWeeklyTrainingPoints(
        player.fractionalAge,
        effectiveStaminaIntensity,
        coachInputs,
        recentMatchMinutes,
        player.isGoalkeeper,
      );
      // ETA is intentionally quoted at full attendance: outfielders reach 100%
      // at 180 recent minutes, goalkeepers at 90 minutes, and the week count
      // should not fluctuate with the current 20%-100% exposure band.
      const weeklyPointsAtFullExposure = computeWeeklyTrainingPoints(
        player.fractionalAge,
        effectiveStaminaIntensity,
        coachInputs,
        fullExposureMinutes,
        player.isGoalkeeper,
      );

      // Build skill breakdown
      const skillBreakdown = this.buildSkillBreakdown(player);
      // A fixed target only applies when this player actually has that skill.
      // Goalkeepers, for example, cannot train a technical coach's "passing".
      const targetSkill =
        firstCoachTrainedSkill && skillBreakdown.some((entry) => entry.skill === firstCoachTrainedSkill)
          ? firstCoachTrainedSkill
          : null;
      const targetBreakdown = targetSkill
        ? skillBreakdown.find((entry) => entry.skill === targetSkill)
        : undefined;
      const weeksToNextLevel =
        targetSkill && targetBreakdown
          ? estimateWeeksToNextSkillLevel(
              targetBreakdown.current,
              targetBreakdown.potential,
              weeklyPointsAtFullExposure,
              targetSkill,
            )
          : null;

      previews.push({
        playerId: player.id,
        playerName: player.name,
        assignedCoachId: firstCoachId,
        assignedCoachName: firstCoachName,
        trainedSkill: targetSkill,
        weeksToNextLevel,
        age: player.age,
        stamina: Math.floor(player.stamina),
        condition: Math.floor(player.form),
        experience: Math.floor(player.experience),
        pwi: calculatePlayerPWI(player).pwi,
        weeklyPoints,
        skillBreakdown,
        isGoalkeeper: player.isGoalkeeper,
        recentMatchMinutes,
        exposure: calculateMatchExposure(
          recentMatchMinutes,
          player.isGoalkeeper,
        ),
        isLocked: Boolean(lock),
      });
    }

    return previews;
  }

  /**
   * Roster-lock status for the current week. The deadline is the next
   * Friday 10:00 UTC; after it the preview is driven by the frozen
   * snapshot instead of the live assignment table.
   */
  async getRosterLock(teamId: number): Promise<TrainingRosterLockDto> {
    const { season, week } = currentSeasonWeek(new Date(), this.gameStart);
    const lock = await this.rosterLockRepo.findOne({
      where: { teamId, season, week },
    });

    return {
      locked: Boolean(lock),
      season,
      week,
      lockedAt: lock?.lockedAt?.toISOString(),
      lockDeadline: nextRosterLockDeadline().toISOString(),
      playerIds: lock?.entries?.map((entry) => entry.playerId) ?? [],
    };
  }

  /**
   * Build skill breakdown from player entity
   */
  private buildSkillBreakdown(player: PlayerEntity): TrainingSkillDto[] {
    const breakdown: TrainingSkillDto[] = [];
    const { currentSkills, potentialSkills } = player;

    if (currentSkills?.physical) {
      for (const [skill, value] of Object.entries(currentSkills.physical)) {
        const pot =
          potentialSkills?.physical?.[
            skill as keyof typeof potentialSkills.physical
          ] ?? value;
        breakdown.push({
          skill,
          current: value ?? 0,
          potential: pot ?? 0,
          category: 'physical',
          remainingToPotential: (pot ?? 0) - (value ?? 0),
        });
      }
    }

    if (currentSkills?.technical) {
      for (const [skill, value] of Object.entries(currentSkills.technical)) {
        const pot =
          potentialSkills?.technical?.[
            skill as keyof typeof potentialSkills.technical
          ] ?? value;
        breakdown.push({
          skill,
          current: value ?? 0,
          potential: pot ?? 0,
          category: 'technical',
          remainingToPotential: (pot ?? 0) - (value ?? 0),
        });
      }
    }

    if (currentSkills?.mental) {
      for (const [skill, value] of Object.entries(currentSkills.mental)) {
        const pot =
          potentialSkills?.mental?.[
            skill as keyof typeof potentialSkills.mental
          ] ?? value;
        breakdown.push({
          skill,
          current: value ?? 0,
          potential: pot ?? 0,
          category: 'mental',
          remainingToPotential: (pot ?? 0) - (value ?? 0),
        });
      }
    }

    if (currentSkills?.setPieces) {
      for (const [skill, value] of Object.entries(currentSkills.setPieces)) {
        const pot =
          potentialSkills?.setPieces?.[
            skill as keyof typeof potentialSkills.setPieces
          ] ?? value;
        breakdown.push({
          skill,
          current: value ?? 0,
          potential: pot ?? 0,
          category: 'setPieces',
          remainingToPotential: (pot ?? 0) - (value ?? 0),
        });
      }
    }

    return breakdown;
  }

  /**
   * Get the latest training update for a team
   */
  async getLatestTrainingUpdate(
    teamId: number,
  ): Promise<TrainingUpdateEntity | null> {
    const update = await this.trainingUpdateRepo.findOne({
      where: { teamId },
      order: { createdAt: 'DESC' },
    });
    return update;
  }

  /**
   * Get training update for a team by season and week
   */
  async getTrainingUpdateBySeasonWeek(
    teamId: number,
    season: number,
    week: number,
  ): Promise<TrainingUpdateEntity | null> {
    const update = await this.trainingUpdateRepo.findOne({
      where: { teamId, season, week },
    });
    return update;
  }

  /**
   * Get all training update seasons/weeks available for a team
   */
  async getAvailableTrainingUpdates(
    teamId: number,
  ): Promise<{ season: number; week: number }[]> {
    const updates = await this.trainingUpdateRepo
      .createQueryBuilder('tu')
      .select('DISTINCT tu.season, tu.week')
      .where('tu.teamId = :teamId', { teamId })
      .orderBy('tu.season', 'DESC')
      .addOrderBy('tu.week', 'DESC')
      .getRawMany();
    return updates.map((u) => ({ season: u.tu_season, week: u.tu_week }));
  }
}

export interface TrainingSkillDto {
  skill: string;
  current: number;
  potential: number;
  category: string | null;
  remainingToPotential: number;
}

export interface TrainingPreviewDto {
  playerId: number;
  playerName: string;
  assignedCoachId?: number;
  assignedCoachName?: string;
  /** Fixed target skill for the assigned coach; null/undefined means random. */
  trainedSkill?: string | null;
  /** Whole weeks until the fixed target skill reaches its next level, at 100% training exposure. */
  weeksToNextLevel?: number | null;
  age: number;
  stamina: number;
  condition: number;
  experience: number;
  pwi: number;
  weeklyPoints: number;
  skillBreakdown: TrainingSkillDto[];
  isGoalkeeper: boolean;
  /** Minutes accumulated since the previous training tick. */
  recentMatchMinutes: number;
  /** 0.2–1.0 appearance multiplier applied to this player's points. */
  exposure: number;
  /** True when this preview reflects the frozen roster snapshot. */
  isLocked: boolean;
}

export interface TrainingRosterLockDto {
  locked: boolean;
  season: number;
  week: number;
  lockedAt?: string;
  lockDeadline: string;
  playerIds: number[];
}

/**
 * Next Friday 10:00 UTC (two hours before the Friday 12:00 UTC training
 * tick). When called on Friday before 10:00 the deadline is today;
 * otherwise it is seven days out.
 */
export function nextRosterLockDeadline(now: Date = new Date()): Date {
  const deadline = new Date(now);
  const daysUntilFriday = (5 - now.getUTCDay() + 7) % 7;
  deadline.setUTCDate(now.getUTCDate() + daysUntilFriday);
  deadline.setUTCHours(10, 0, 0, 0);
  if (deadline.getTime() <= now.getTime()) {
    deadline.setUTCDate(deadline.getUTCDate() + 7);
  }
  return deadline;
}
