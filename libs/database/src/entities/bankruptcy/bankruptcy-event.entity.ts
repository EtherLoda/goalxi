import {
  BankruptcyEventKind,
  BankruptcyMailStatus,
} from '../../constants/bankruptcy.constants';
import { Uuid } from '../../types/common.type';
import { AbstractEntity } from '../abstract.entity';
import { TeamEntity } from '../team.entity';
import { UserEntity } from '../user.entity';
import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';

/**
 * Immutable audit row for every financial-health decision.
 *
 * Also acts as the outbox for the warning / critical / bankruptcy system
 * mail: the row is written inside the evaluation transaction with
 * `mail_status = pending`, then the mail sender updates it. A failed send
 * is picked up by `BankruptcyMailRetryService`.
 */
@Entity('bankruptcy_event')
@Unique('UQ_bankruptcy_event_team_user_season_week_kind', [
  'teamId',
  'userId',
  'season',
  'week',
  'kind',
])
@Index('IDX_bankruptcy_event_user_created', ['userId', 'createdAt'])
@Index('IDX_bankruptcy_event_mail_retry', ['mailStatus', 'createdAt'], {
  where: `"mail_status" IN ('pending', 'failed')`,
})
export class BankruptcyEventEntity extends AbstractEntity {
  @PrimaryGeneratedColumn('increment', {
    type: 'bigint',
    primaryKeyConstraintName: 'PK_bankruptcy_event_id',
  })
  id!: string;

  @Column({ name: 'team_id', type: 'int' })
  teamId!: number;

  @ManyToOne(() => TeamEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'team_id' })
  team!: TeamEntity;

  @Column({ name: 'user_id', type: 'uuid', nullable: true })
  userId: Uuid | null;

  @ManyToOne(() => UserEntity, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'user_id' })
  user?: UserEntity | null;

  @Column({ type: 'int' })
  season!: number;

  @Column({ type: 'int' })
  week!: number;

  @Column({ type: 'varchar', length: 16 })
  kind!: BankruptcyEventKind;

  @Column({ type: 'int' })
  balance!: number;

  @Column({ type: 'int', default: 0 })
  debt!: number;

  @Column({ name: 'expenses_due', type: 'int', default: 0 })
  expensesDue!: number;

  @Column({ name: 'expenses_paid', type: 'int', default: 0 })
  expensesPaid!: number;

  @Column({ type: 'boolean', default: false })
  capped!: boolean;

  @Column({
    name: 'mail_status',
    type: 'varchar',
    length: 16,
    default: BankruptcyMailStatus.PENDING,
  })
  mailStatus!: BankruptcyMailStatus;

  @Column({ name: 'mail_thread_id', type: 'int', nullable: true })
  mailThreadId: number | null;

  @Column({ name: 'mail_error', type: 'text', nullable: true })
  mailError: string | null;

  @Column({ name: 'mail_attempts', type: 'int', default: 0 })
  mailAttempts!: number;

  constructor(data?: Partial<BankruptcyEventEntity>) {
    super();
    Object.assign(this, data);
  }
}
