import { Entity, Column, PrimaryGeneratedColumn } from 'typeorm';
import { AbstractEntity } from './abstract.entity';

export enum StaffRole {
    FITNESS_COACH = 'fitness_coach',
    /** Trains pace + strength only (physical category). */
    STRENGTH_COACH = 'strength_coach',
    PSYCHOLOGY_COACH = 'psychology_coach',
    TECHNICAL_COACH = 'technical_coach',
    SET_PIECE_COACH = 'set_piece_coach',
    GOALKEEPER_COACH = 'goalkeeper_coach',
    /** Tactical assistant. Hireable now; gameplay effect not implemented yet. */
    TACTICAL_ASSISTANT = 'tactical_assistant',
    /**
     * Marketing Director (legacy DB enum `'finance_director'` retained to avoid a
     * schema rename). Adds +4%/level to weekly sponsorship (up to +20% at Lv5) and
     * recruits +20 extra supporters per semi-weekly fan settlement tick per level.
     */
    FINANCE_DIRECTOR = 'finance_director',
    /** Psychology expert. Hireable now; gameplay effect not implemented yet. */
    PSYCHOLOGY_EXPERT = 'psychology_expert',
    TEAM_DOCTOR = 'team_doctor',
    /**
     * RFC 0002 (D5) — restored. A club may hold at most one youth coach,
     * referenced by `team_academy.coach_staff_id`; the coach multiplies the
     * academy's weekly training points and nothing else. The Postgres enum
     * value comes back in migration 1789550000000, which must ship together
     * with this member and the hiring/validation branches in
     * `api/src/api/staffs/staffs.service.ts` — the three are one unit.
     */
    YOUTH_COACH = 'youth_coach',
    /**
     * RFC 0002 follow-up (2026-11-18) — the academy scout. Levels 1-3 only;
     * the level sets how many `call`s the academy gets per week (1/2/3).
     * Referenced by `team_academy.scout_staff_id`. The Postgres enum value
     * ships in migration 1789650000000 together with this member, the
     * portrait catalog and the hire-side level check — the four are one unit.
     */
    YOUTH_SCOUT = 'youth_scout',
    /**
     * D23 (2026-11-23) — the academy analyst. Levels 1-3; each level adds one
     * observation point a week on top of the base 1 (so 2/3/4). Referenced by
     * `team_academy.analyst_staff_id`. The Postgres enum value ships in
     * migration 1789670000000 together with this member and the portraits.
     */
    YOUTH_ANALYST = 'youth_analyst',
}

export enum StaffLevel {
    LEVEL_1 = 1,
    LEVEL_2 = 2,
    LEVEL_3 = 3,
    LEVEL_4 = 4,
    LEVEL_5 = 5,
}

@Entity('staff')
export class StaffEntity extends AbstractEntity {
    @PrimaryGeneratedColumn('increment', { type: 'int', primaryKeyConstraintName: 'PK_staff_id' })
    id!: number;

    @Column({ name: 'team_id', type: 'int' })
    teamId!: number;

    @Column()
    name!: string;

    @Column({ type: 'enum', enum: StaffRole })
    role!: StaffRole;

    @Column({ type: 'enum', enum: StaffLevel })
    level!: StaffLevel;

    /** 周薪 */
    @Column({ type: 'int' })
    salary!: number;

    /** 合同到期时间 */
    @Column({ name: 'contract_expiry', type: 'timestamp' })
    contractExpiry!: Date;

    /** 是否自动续约 */
    @Column({ name: 'auto_renew', default: true })
    autoRenew!: boolean;

    /** 合同是否生效中（赛季结束后未续约前 = false） */
    @Column({ name: 'is_active', default: true })
    isActive!: boolean;

    @Column({ nullable: true })
    nationality?: string;

    @Column({ type: 'jsonb', nullable: true })
    appearance?: Record<string, any>;

    /** 青训教练专属：每周汇报文本 */
    @Column({ name: 'youth_report', type: 'text', nullable: true })
    youthReport?: string;

    /** 专项教练训练的具体技能（如 finishing, passing 等），为空则训练该类别下随机技能 */
    @Column({ name: 'trained_skill', type: 'varchar', length: 50, nullable: true })
    trainedSkill?: string;
}
