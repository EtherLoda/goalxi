import {
  CoachPlayerAssignmentEntity,
  currentSeasonWeek,
  FinanceEntity,
  GAME_SETTINGS,
  getMaxPlayersForRole,
  getTrainingCategoryForRole,
  PlayerEntity,
  resolveInitDate,
  SKILL_CATEGORY_MAP,
  StaffEntity,
  StaffLevel,
  StaffRole,
  TeamEntity,
  TransactionType,
  Uuid,
} from '@goalxi/database';
import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { FinanceService } from '../finance/finance.service';
import { NotificationMessageKey } from '../notification/notification-message-key';
import {
  NotificationRedisService,
  NotificationType,
} from '../notification/notification-redis.service';
import { generateStaffName } from './staff-name-pools';
import { pickStaffPortrait } from './staff-portrait-catalog';

/** Hard cap on active staff per club. */
export const MAX_STAFF_PER_TEAM = 5;

/**
 * The three academy roles. They are hired from the academy pages, not the
 * senior backroom screen, and they do not consume a senior staff seat:
 * every academy has its own budget of one coach + one scout + one analyst.
 */
export const ACADEMY_STAFF_ROLES: StaffRole[] = [
  StaffRole.YOUTH_COACH,
  StaffRole.YOUTH_SCOUT,
  StaffRole.YOUTH_ANALYST,
];

/** The highest level an academy coach, scout or analyst can reach. */
export const ACADEMY_STAFF_MAX_LEVEL = StaffLevel.LEVEL_3;

export function isAcademyRole(role: StaffRole): boolean {
  return ACADEMY_STAFF_ROLES.includes(role);
}

export const STAFF_SALARY: Record<StaffLevel, number> = {
  [StaffLevel.LEVEL_1]: 5000,
  [StaffLevel.LEVEL_2]: 10000,
  [StaffLevel.LEVEL_3]: 20000,
  [StaffLevel.LEVEL_4]: 40000,
  [StaffLevel.LEVEL_5]: 80000,
};

/**
 * Signing fee = one season's worth of salary.
 *
 * Was `* 16` — a bare week count. Compressing the season to 11 weeks
 * would have silently dropped every signing fee by 31% without touching
 * `STAFF_SALARY`, so the two would have drifted apart.
 */
export function getSigningFee(level: StaffLevel): number {
  return STAFF_SALARY[level] * GAME_SETTINGS.SEASON_LENGTH_WEEKS;
}

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Compensation owed when a staff member is dismissed before the
 * contract expires: remaining weeks (rounded up, minimum 1) x 2x salary.
 * Expired contracts cost nothing.
 */
export function calculateTerminationFee(
  staff: Pick<StaffEntity, 'salary' | 'contractExpiry'>,
  now: Date = new Date(),
): number {
  const remainingMs = staff.contractExpiry.getTime() - now.getTime();
  if (remainingMs <= 0) return 0;
  const remainingWeeks = Math.max(1, Math.ceil(remainingMs / WEEK_MS));
  return remainingWeeks * staff.salary * 2;
}

export const STAFF_LEVEL_SCORE: Record<StaffLevel, number> = {
  [StaffLevel.LEVEL_1]: 40,
  [StaffLevel.LEVEL_2]: 55,
  [StaffLevel.LEVEL_3]: 70,
  [StaffLevel.LEVEL_4]: 85,
  [StaffLevel.LEVEL_5]: 100,
};

@Injectable()
export class StaffsService implements OnModuleInit {
  private readonly logger = new Logger(StaffsService.name);
  // Resolved once on `onModuleInit` from
  // `system_config.init_date` (with `GAME_START_DATE` env
  // as the override / fallback). The historical code
  // resolved from the env var only, which silently
  // shadowed the DB row after the first init — a restart
  // of the API with no env var landed on "today UTC
  // midnight" even though the row said otherwise. The
  // async resolution happens on `onModuleInit` so the
  // DataSource is wired before the read.
  private gameStart!: Date;

  constructor(
    @InjectRepository(StaffEntity)
    private staffRepo: Repository<StaffEntity>,
    @InjectRepository(TeamEntity)
    private teamRepo: Repository<TeamEntity>,
    @InjectRepository(FinanceEntity)
    private financeRepo: Repository<FinanceEntity>,
    @InjectRepository(CoachPlayerAssignmentEntity)
    private assignmentRepo: Repository<CoachPlayerAssignmentEntity>,
    @InjectRepository(PlayerEntity)
    private playerRepo: Repository<PlayerEntity>,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly financeService: FinanceService,
    private readonly notificationService: NotificationRedisService,
  ) {}

  async onModuleInit(): Promise<void> {
    this.gameStart = await resolveInitDate(
      this.dataSource.manager,
      process.env.GAME_START_DATE,
    );
  }

  /** Get all staff for a team */
  /**
   * The club's *first-team* backroom: active staff minus the academy roles.
   * Youth coach / scout / analyst live on the academy pages and sit outside
   * the MAX_STAFF_PER_TEAM cap, so they must not appear in (or count toward)
   * the senior list, the senior cost summary or the senior training board.
   */
  async findByTeam(teamId: string): Promise<StaffEntity[]> {
    const staff = await this.staffRepo.find({
      where: { teamId, isActive: true },
      order: { role: 'ASC' },
    });
    return staff.filter((row) => !isAcademyRole(row.role));
  }

  /**
   * Get the active team doctor for a team, if any.
   * Returns the highest-level active doctor; null when the team has none.
   */
  async findDoctorByTeam(teamId: string): Promise<StaffEntity | null> {
    return this.staffRepo.findOne({
      where: {
        teamId,
        role: StaffRole.TEAM_DOCTOR,
        isActive: true,
      },
      order: { level: 'DESC' },
    });
  }

  /** Get single staff */
  async findOne(id: string): Promise<StaffEntity> {
    const staff = await this.staffRepo.findOne({ where: { id } });
    if (!staff) throw new NotFoundException('Staff not found');
    return staff;
  }

  /** Sign a new staff contract */
  async hire(
    teamId: string,
    role: StaffRole,
    level: StaffLevel,
    userId: string,
    trainedSkill?: string,
    options: { replaceRole?: boolean } = {},
  ): Promise<StaffEntity> {
    if (!Object.values(StaffRole).includes(role)) {
      throw new BadRequestException(`Unknown staff role: ${role}`);
    }

    // Academy staff are a short ladder: Lv1-3 only, because their whole
    // effect is "calls per week" / "training multiplier", not a fifth
    // tier of salary.
    if (isAcademyRole(role) && level > ACADEMY_STAFF_MAX_LEVEL) {
      throw new BadRequestException(
        `Academy staff top out at level ${ACADEMY_STAFF_MAX_LEVEL}`,
      );
    }

    // Validate trainedSkill if provided
    if (trainedSkill) {
      const category = getTrainingCategoryForRole(role);
      const validSkills = category ? SKILL_CATEGORY_MAP[category] || [] : [];
      if (!validSkills.includes(trainedSkill)) {
        throw new BadRequestException(
          `Invalid trained skill "${trainedSkill}" for role ${role}. Valid skills: ${validSkills.join(', ')}`,
        );
      }
    }

    const activeStaff = await this.staffRepo.find({
      where: { teamId, isActive: true },
    });

    const seniorStaff = activeStaff.filter((s) => !isAcademyRole(s.role));
    if (!isAcademyRole(role) && seniorStaff.length >= MAX_STAFF_PER_TEAM) {
      throw new BadRequestException(
        `球队最多只能聘用${MAX_STAFF_PER_TEAM}名职员`,
      );
    }

    // Check if role already filled. `replaceRole` is the academy upgrade
    // path: the incumbent is retired after the funding check passes, so a
    // failed upgrade never leaves the club without a coach/scout.
    const existingSameRole = activeStaff.find((s) => s.role === role);
    if (existingSameRole && !options.replaceRole) {
      throw new BadRequestException(`Team already has an active ${role}`);
    }

    // Check specialized coach limit (max 2). FITNESS_COACH is
    // stamina-only and TEAM_DOCTOR is recovery-only, so neither
    // occupies a specialized slot.
    const specializedRoles = [
      StaffRole.STRENGTH_COACH,
      StaffRole.PSYCHOLOGY_COACH,
      StaffRole.TECHNICAL_COACH,
      StaffRole.SET_PIECE_COACH,
      StaffRole.GOALKEEPER_COACH,
    ];
    if (specializedRoles.includes(role)) {
      const currentSpecializedCount = activeStaff.filter((s) =>
        specializedRoles.includes(s.role),
      ).length;
      if (currentSpecializedCount >= 2) {
        throw new BadRequestException(
          '球队最多只能有2个专项教练（力量/技术/心理/定位球/门将）',
        );
      }
    }

    // Check finance
    const signingFee = getSigningFee(level);
    const team = await this.teamRepo.findOne({ where: { id: teamId as Uuid } });
    if (!team) throw new NotFoundException('Team not found');

    const finance = await this.financeRepo.findOne({
      where: { teamId: teamId as Uuid },
    });
    if (!finance || finance.balance < signingFee) {
      throw new BadRequestException('Insufficient funds');
    }

    // Get current season and week
    const { season, week } = this.getCurrentSeasonWeek();

    // Contract is one season long, in real days.
    //
    // Derived from SEASON_LENGTH_DAYS so "1 season" means the same thing
    // everywhere. An OPEN DECISION: this now expires contracts in 77 real
    // days rather than 112, which means more renewal churn over a career.
    // If contracts should instead keep their old real-time length, add an
    // independent `CONTRACT_LENGTH_DAYS` here rather than re-inlining a
    // literal — do not go back to a bare week count.
    const contractExpiry = new Date(
      Date.now() + GAME_SETTINGS.SEASON_LENGTH_DAYS * 86_400_000,
    );

    // Retire the incumbent only once the fee is affordable, so a rejected
    // upgrade leaves the academy exactly as it was.
    if (existingSameRole) {
      await this.assignmentRepo.delete({ coachId: existingSameRole.id });
      existingSameRole.isActive = false;
      await this.staffRepo.save(existingSameRole);
    }

    const portrait = pickStaffPortrait(role);

    const staff = this.staffRepo.create({
      teamId,
      name: generateStaffName(role, portrait.gender, portrait.nationality),
      role,
      level,
      salary: STAFF_SALARY[level],
      contractExpiry,
      autoRenew: true,
      isActive: true,
      nationality: portrait.nationality,
      trainedSkill,
      appearance: {
        portraitKey: portrait.key,
        gender: portrait.gender,
        nationality: portrait.nationality,
      },
    });

    await this.staffRepo.save(staff);

    // The signing fee and the staff row must not diverge. If the ledger
    // write fails, remove the just-created staff member and surface the
    // error instead of silently hiring for free.
    try {
      await this.financeService.processTransaction(
        teamId as Uuid,
        -signingFee,
        TransactionType.STAFF_EXPENSES,
        season,
        week,
        `Signing fee for ${staff.name} (${role})`,
        staff.id,
      );
    } catch (error) {
      this.logger.error('Failed to record signing fee transaction', error);
      await this.staffRepo.remove(staff);
      throw error;
    }

    await this.notifyStaffEvent(
      userId || team.userId,
      NotificationType.STAFF_HIRED,
      'notification.staffHired',
      {
        staffId: staff.id,
        staffName: staff.name,
        staffRole: staff.role,
        level: staff.level,
        signingFee,
        salary: staff.salary,
        isAcademy: isAcademyRole(staff.role),
      },
    );

    return staff;
  }

  /** Fire a staff member - pay termination fee */
  async fire(staffId: string, userId: string): Promise<void> {
    const staff = await this.findOne(staffId);
    if (!staff.isActive)
      throw new BadRequestException('Staff already inactive');

    // Get current season and week
    const { season, week } = this.getCurrentSeasonWeek();

    // First, unassign all players from this coach
    const assignments = await this.assignmentRepo.find({
      where: { coachId: staffId },
    });
    for (const assignment of assignments) {
      await this.assignmentRepo.remove(assignment);
    }

    // Academy staff carry no buy-out: the signing fee is the whole price,
    // and the academy pages let a manager swap coach/scout between weeks.
    // Senior staff keep the remaining-contract compensation.
    const terminationFee = isAcademyRole(staff.role)
      ? 0
      : calculateTerminationFee(staff);
    if (terminationFee <= 0) {
      // Contract expired, no fee needed
      staff.isActive = false;
      await this.staffRepo.save(staff);
      await this.notifyStaffEvent(
        userId,
        NotificationType.STAFF_FIRED,
        'notification.staffFiredNoFee',
        {
          staffId: staff.id,
          staffName: staff.name,
          staffRole: staff.role,
          level: staff.level,
          terminationFee: 0,
          isAcademy: isAcademyRole(staff.role),
        },
      );
      return;
    }

    const finance = await this.financeRepo.findOne({
      where: { teamId: staff.teamId as Uuid },
    });
    if (!finance || finance.balance < terminationFee) {
      throw new BadRequestException('Insufficient funds for termination fee');
    }

    // Deactivate staff
    staff.isActive = false;
    await this.staffRepo.save(staff);

    // Record termination fee transaction (non-critical, staff already deactivated)
    try {
      await this.financeService.processTransaction(
        staff.teamId as Uuid,
        -terminationFee,
        TransactionType.STAFF_EXPENSES,
        season,
        week,
        `Termination fee for ${staff.name} (${staff.role})`,
        staff.id,
      );
    } catch (error) {
      this.logger.error('Failed to record termination fee transaction', error);
      // Don't throw - staff was already deactivated
    }

    await this.notifyStaffEvent(
      userId,
      NotificationType.STAFF_FIRED,
      'notification.staffFired',
      {
        staffId: staff.id,
        staffName: staff.name,
        staffRole: staff.role,
        level: staff.level,
        terminationFee,
        isAcademy: isAcademyRole(staff.role),
      },
    );
  }

  /** Toggle auto-renewal */
  async setAutoRenew(
    staffId: string,
    autoRenew: boolean,
  ): Promise<StaffEntity> {
    const staff = await this.findOne(staffId);
    staff.autoRenew = autoRenew;
    return this.staffRepo.save(staff);
  }

  /** Update a coach's trained skill.
   *
   * Senior coaches validate `trainedSkill` against the role's fixed
   * category's skill list (e.g. a STRENGTH_COACH can pick any of
   * `['pace', 'strength']`). FITNESS_COACH and TEAM_DOCTOR are not
   * assignable and therefore accept no trained skill. */
  async updateTrainedSkill(
    staffId: string,
    trainedSkill: string | null,
  ): Promise<StaffEntity> {
    const staff = await this.findOne(staffId);

    if (trainedSkill) {
      const category = getTrainingCategoryForRole(staff.role);
      const validSkills = category ? SKILL_CATEGORY_MAP[category] || [] : [];
      if (!validSkills.includes(trainedSkill)) {
        throw new BadRequestException(
          `Invalid trained skill "${trainedSkill}" for role ${staff.role}. Valid skills: ${validSkills.join(', ')}`,
        );
      }
    }

    staff.trainedSkill = trainedSkill || undefined;
    return this.staffRepo.save(staff);
  }

  /** Assign a player to a coach.
   *
   * Only specialized coaches are assignable. A player can hold at most
   * one coach assignment; assigning a new coach replaces the old one.
   */
  async assignPlayer(
    coachId: string,
    playerId: number,
  ): Promise<CoachPlayerAssignmentEntity> {
    const coach = await this.findOne(coachId);
    if (!coach.isActive) {
      throw new BadRequestException('Cannot assign player to inactive coach');
    }

    const player = await this.playerRepo.findOne({
      where: { id: playerId },
    });
    if (!player) {
      throw new NotFoundException('Player not found');
    }

    if (player.teamId !== coach.teamId) {
      throw new BadRequestException(
        'Cannot assign a player from another team',
      );
    }

    const assignableRoles = [
      StaffRole.STRENGTH_COACH,
      StaffRole.PSYCHOLOGY_COACH,
      StaffRole.TECHNICAL_COACH,
      StaffRole.SET_PIECE_COACH,
      StaffRole.GOALKEEPER_COACH,
    ];
    if (!assignableRoles.includes(coach.role)) {
      throw new BadRequestException(
        `Coach role ${coach.role} cannot be assigned to players`,
      );
    }

    // Goalkeeper coaches can only train goalkeepers
    if (
      coach.role === StaffRole.GOALKEEPER_COACH &&
      !player.isGoalkeeper
    ) {
      throw new BadRequestException(
        'Goalkeeper coaches can only train goalkeepers',
      );
    }
    // Goalkeepers cannot train with the technical coach, but may train
    // with strength, psychology, set-piece, or goalkeeper coaches.
    if (
      player.isGoalkeeper &&
      coach.role === StaffRole.TECHNICAL_COACH
    ) {
      throw new BadRequestException(
        'Goalkeepers cannot train with the technical coach',
      );
    }

    const maxPlayers = getMaxPlayersForRole(coach.role);

    // Check current assignments for this coach
    const currentAssignments = await this.assignmentRepo.count({
      where: { coachId },
    });
    if (currentAssignments >= maxPlayers) {
      throw new BadRequestException(
        `Coach can only manage ${maxPlayers} players`,
      );
    }

    // Resolve the training category for this assignment. Only
    // specialized roles reach this point.
    const trainingCategory = getTrainingCategoryForRole(coach.role);

    if (!trainingCategory) {
      throw new BadRequestException(
        `Coach role ${coach.role} has no resolvable training category`,
      );
    }

    // One coach per player: drop every existing assignment first.
    await this.assignmentRepo.delete({ playerId });

    const assignment = this.assignmentRepo.create({
      coachId,
      playerId,
      trainingCategory,
    });
    return this.assignmentRepo.save(assignment);
  }

  /** Unassign a player from a coach */
  async unassignPlayer(coachId: string, playerId: number): Promise<void> {
    const assignment = await this.assignmentRepo.findOne({
      where: { coachId, playerId },
    });
    if (!assignment) {
      throw new NotFoundException('Assignment not found');
    }
    await this.assignmentRepo.remove(assignment);
  }

  /** Get all assignments for a coach */
  async getAssignmentsByCoach(
    coachId: string,
  ): Promise<CoachPlayerAssignmentEntity[]> {
    return this.assignmentRepo.find({
      where: { coachId },
      relations: ['player'],
    });
  }

  /** Get all assignments for a player */
  async getAssignmentsByPlayer(
    playerId: number,
  ): Promise<CoachPlayerAssignmentEntity[]> {
    return this.assignmentRepo.find({
      where: { playerId },
      relations: ['coach'],
    });
  }

  /** Get assignment count for a coach */
  async getAssignmentCount(coachId: string): Promise<number> {
    return this.assignmentRepo.count({ where: { coachId } });
  }

  private async notifyStaffEvent(
    userId: string | null | undefined,
    type: NotificationType,
    messageKey: NotificationMessageKey,
    data: Record<string, unknown>,
  ): Promise<void> {
    if (!userId) return;
    try {
      await this.notificationService.create({
        userId,
        type,
        messageKey,
        data,
      });
    } catch (error) {
      this.logger.warn(
        `Failed to emit staff notification (${type}): ${(error as Error).message}`,
      );
    }
  }

  // Single source of truth for season/week. Delegates to the
  // shared pure function in @goalxi/database so this API and
  // every orchestrator cron handler agree on the value.
  private getCurrentSeasonWeek(): { season: number; week: number } {
    // `onModuleInit` populates `gameStart` before any HTTP
    // request is served (Nest awaits all `onModuleInit`
    // hooks before binding the HTTP listener). Same
    // lifecycle contract as `GameStateService`.
    if (!this.gameStart) {
      throw new Error(
        'StaffsService.gameStart is unset — onModuleInit did not run. ' +
          'This is a Nest lifecycle bug, not a runtime condition.',
      );
    }
    return currentSeasonWeek(new Date(), this.gameStart);
  }
}
