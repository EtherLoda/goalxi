import { Entity, Column, PrimaryGeneratedColumn, ManyToOne, JoinColumn, Unique } from 'typeorm';
import { AbstractEntity } from './abstract.entity';
import { StaffEntity, StaffRole } from './staff.entity';
import { PlayerEntity } from './player.entity';

@Entity('coach_player_assignment')
@Unique(['coachId', 'playerId'])
@Unique('UQ_coach_player_assignment_player', ['playerId'])
export class CoachPlayerAssignmentEntity extends AbstractEntity {
    @PrimaryGeneratedColumn('increment', { type: 'int', primaryKeyConstraintName: 'PK_coach_player_assignment_id' })
    id!: number;

    @Column({ name: 'coach_id', type: 'int' })
    coachId!: number;

    @ManyToOne(() => StaffEntity, { onDelete: 'CASCADE' })
    @JoinColumn({ name: 'coach_id' })
    coach?: StaffEntity;

    @Column({ name: 'player_id', type: 'int' })
    playerId!: number;

    @ManyToOne(() => PlayerEntity, { onDelete: 'CASCADE' })
    @JoinColumn({ name: 'player_id' })
    player?: PlayerEntity;

    @Column({ name: 'training_category', type: 'varchar', length: 50 })
    trainingCategory!: string;

    @Column({ name: 'assigned_at', type: 'timestamp', default: () => 'CURRENT_TIMESTAMP' })
    assignedAt!: Date;
}

/**
 * Get the training category for a coach role.
 *
 * Only roles that can be assigned to a player return a category.
 * `FITNESS_COACH` is stamina-only and `TEAM_DOCTOR` is recovery-only,
 * so neither is assignable. The `trainedSkill` field on
 * `StaffEntity` narrows the choice *within* the category (e.g. a
 * `TECHNICAL_COACH` picks one of finishing/passing/dribbling/
 * defending). Callers that need the runtime skill should look at
 * `staff.trainedSkill` directly, not this helper.
 */
export function getTrainingCategoryForRole(role: StaffRole): string | null {
    const map: Record<StaffRole, string | null> = {
        [StaffRole.FITNESS_COACH]: null,
        [StaffRole.STRENGTH_COACH]: 'physical',
        [StaffRole.PSYCHOLOGY_COACH]: 'mental',
        [StaffRole.TECHNICAL_COACH]: 'technical',
        [StaffRole.SET_PIECE_COACH]: 'setPieces',
        [StaffRole.GOALKEEPER_COACH]: 'goalkeeper',
        [StaffRole.TEAM_DOCTOR]: null,
        [StaffRole.TACTICAL_ASSISTANT]: null,
        [StaffRole.FINANCE_DIRECTOR]: null,
        [StaffRole.PSYCHOLOGY_EXPERT]: null,
        // RFC 0002 (D5): the youth coach is never assigned to an individual
        // player — it is a single academy-wide multiplier held on
        // `team_academy.coach_staff_id`. Mapping it to null keeps
        // `getTrainingCategoryForRole` honest instead of inventing a
        // per-player category the weekly tick would never read.
        [StaffRole.YOUTH_COACH]: null,
        // The scout finds players; it is never assigned to one.
        [StaffRole.YOUTH_SCOUT]: null,
        // The analyst sets the academy's observation budget; never assigned.
        [StaffRole.YOUTH_ANALYST]: null,
    };
    return map[role] ?? null;
}

/**
 * Get max players for a coach role
 */
export function getMaxPlayersForRole(role: StaffRole): number {
    if (role === StaffRole.TEAM_DOCTOR) {
        return 5; // 队医可以负责更多球员
    }
    if (role === StaffRole.GOALKEEPER_COACH) {
        return 2; // 门将教练最多带2人（贴合每周3场联赛的1主力+1替补轮换）
    }
    return 3; // 其他专项教练最多带3人
}
