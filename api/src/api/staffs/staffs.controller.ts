import {
  DOCTOR_BONUS_PER_LEVEL,
  FinanceEntity,
  StaffEntity,
  StaffLevel,
  StaffRole,
  TeamEntity,
  Uuid,
} from '@goalxi/database';
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CurrentUser } from '../../decorators/current-user.decorator';
import { Public } from '../../decorators/public.decorator';
import { AuthGuard } from '../../guards/auth.guard';
import {
  calculateTerminationFee,
  MAX_STAFF_PER_TEAM,
  STAFF_SALARY,
  StaffsService,
} from './staffs.service';

@Controller({ path: 'staffs', version: '1' })
@UseGuards(AuthGuard)
export class StaffsController {
  constructor(
    private readonly staffsService: StaffsService,
    @InjectRepository(TeamEntity)
    private teamRepo: Repository<TeamEntity>,
    @InjectRepository(FinanceEntity)
    private financeRepo: Repository<FinanceEntity>,
  ) {}

  /** List staff for current team */
  @Get()
  async list(@CurrentUser('id') userId: Uuid): Promise<StaffDto[]> {
    const team = await this.teamRepo.findOneBy({ userId });
    if (!team) return [];
    const staffs = await this.staffsService.findByTeam(team.id);
    return staffs.map(mapStaffToDto);
  }

  /** Get staff cost summary */
  @Get('cost-summary')
  async getCostSummary(
    @CurrentUser('id') userId: Uuid,
  ): Promise<CostSummaryDto> {
    const team = await this.teamRepo.findOneBy({ userId });
    if (!team) throw new BadRequestException('Team not found');

    const staffs = await this.staffsService.findByTeam(team.id);
    const weeklySalary = staffs.reduce(
      (sum, s) => sum + STAFF_SALARY[s.level],
      0,
    );

    return {
      staffCount: staffs.length,
      maxStaff: MAX_STAFF_PER_TEAM,
      weeklySalary,
      salaryByLevel: STAFF_SALARY,
    };
  }

  /**
   * Get the active team doctor for a team. Public so the Medical Room
   * can display it for any team without requiring login.
   */
  @Public()
  @Get('team/:teamId/doctor')
  async getTeamDoctor(
    @Param('teamId', ParseIntPipe) teamId: number,
  ): Promise<TeamDoctorDto | null> {
    const doctor = await this.staffsService.findDoctorByTeam(teamId);
    if (!doctor) return null;
    return mapDoctorToDto(doctor);
  }

  /** Get single staff */
  @Get(':id')
  async getOne(@Param('id', ParseIntPipe) id: number): Promise<StaffDto> {
    const staff = await this.staffsService.findOne(id);
    return mapStaffToDto(staff);
  }

  /** Hire a new staff member */
  @Post('hire')
  async hire(
    @CurrentUser('id') userId: Uuid,
    @Body() body: HireStaffDto,
  ): Promise<StaffDto> {
    const team = await this.teamRepo.findOneBy({ userId });
    if (!team) throw new BadRequestException('Team not found');

    const staff = await this.staffsService.hire(
      team.id,
      body.role,
      body.level,
      userId,
      body.trainedSkill,
    );
    return mapStaffToDto(staff);
  }

  /** Fire a staff member */
  @Post(':id/fire')
  async fire(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser('id') userId: Uuid,
  ): Promise<{ success: boolean }> {
    await this.staffsService.fire(id, userId);
    return { success: true };
  }

  /** Assign a player to a coach */
  @Post(':coachId/assign')
  async assignPlayer(
    @Param('coachId', ParseIntPipe) coachId: number,
    @Body() body: AssignPlayerDto,
  ): Promise<AssignmentDto> {
    const assignment = await this.staffsService.assignPlayer(
      coachId,
      body.playerId,
    );
    return mapAssignmentToDto(assignment);
  }

  /** Unassign a player from a coach */
  @Post(':coachId/unassign')
  async unassignPlayer(
    @Param('coachId', ParseIntPipe) coachId: number,
    @Body() body: UnassignPlayerDto,
  ): Promise<{ success: boolean }> {
    await this.staffsService.unassignPlayer(coachId, body.playerId);
    return { success: true };
  }

  /** Get assignments for a coach */
  @Get(':coachId/assignments')
  async getCoachAssignments(
    @Param('coachId', ParseIntPipe) coachId: number,
  ): Promise<AssignmentDto[]> {
    const assignments = await this.staffsService.getAssignmentsByCoach(coachId);
    return assignments.map(mapAssignmentToDto);
  }

  /** Get assignments for a player */
  @Get('player/:playerId/assignments')
  async getPlayerAssignments(
    @Param('playerId', ParseIntPipe) playerId: number,
  ): Promise<AssignmentDto[]> {
    const assignments =
      await this.staffsService.getAssignmentsByPlayer(playerId);
    return assignments.map(mapAssignmentToDto);
  }

  /** Toggle auto-renewal */
  @Post(':id/auto-renew')
  async setAutoRenew(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: SetAutoRenewDto,
  ): Promise<StaffDto> {
    const staff = await this.staffsService.setAutoRenew(id, body.autoRenew);
    return mapStaffToDto(staff);
  }

  /** Update a coach's trained skill */
  @Patch(':id/trained-skill')
  async updateTrainedSkill(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: UpdateTrainedSkillDto,
  ): Promise<StaffDto> {
    const staff = await this.staffsService.updateTrainedSkill(
      id,
      body.trainedSkill,
    );
    return mapStaffToDto(staff);
  }
}

// --- DTOs & Mappers ---

export interface HireStaffDto {
  role: StaffRole;
  level: StaffLevel;
  trainedSkill?: string;
}

export interface SetAutoRenewDto {
  autoRenew: boolean;
}

export interface UpdateTrainedSkillDto {
  trainedSkill: string;
}

export interface StaffDto {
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
  /** Compensation owed if dismissed now; 0 after expiry. */
  terminationFee: number;
  trainedSkill?: string;
}

export interface CostSummaryDto {
  staffCount: number;
  maxStaff: number;
  weeklySalary: number;
  salaryByLevel: Record<number, number>;
}

export interface AssignPlayerDto {
  playerId: number;
}

export interface UnassignPlayerDto {
  playerId: number;
}

export interface AssignmentDto {
  id: number;
  coachId: number;
  playerId: number;
  playerName?: string;
  trainingCategory: string;
  assignedAt: string;
}

export interface TeamDoctorDto {
  id: number;
  name: string;
  level: number;
  /** Multiplier applied to daily injury recovery (1 + level × 0.2). */
  recoveryBonus: number;
  contractExpiry: string;
  nationality?: string;
}

function mapStaffToDto(s: StaffEntity): StaffDto {
  return {
    id: s.id,
    name: s.name,
    role: s.role,
    level: s.level,
    salary: s.salary,
    contractExpiry: s.contractExpiry.toISOString(),
    autoRenew: s.autoRenew,
    isActive: s.isActive,
    nationality: s.nationality,
    portraitKey:
      typeof s.appearance?.portraitKey === 'string'
        ? s.appearance.portraitKey
        : undefined,
    terminationFee: calculateTerminationFee(s),
    trainedSkill: s.trainedSkill,
  };
}

function mapAssignmentToDto(a: any): AssignmentDto {
  return {
    id: a.id,
    coachId: a.coachId,
    playerId: a.playerId,
    playerName: a.player?.name,
    trainingCategory: a.trainingCategory,
    assignedAt: a.assignedAt?.toISOString(),
  };
}

function mapDoctorToDto(s: StaffEntity): TeamDoctorDto {
  return {
    id: s.id,
    name: s.name,
    level: s.level,
    recoveryBonus: 1 + s.level * DOCTOR_BONUS_PER_LEVEL,
    contractExpiry: s.contractExpiry.toISOString(),
    nationality: s.nationality,
  };
}
