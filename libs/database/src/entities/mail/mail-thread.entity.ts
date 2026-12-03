import { Uuid } from '../../types/common.type';
import {
  Check,
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { AbstractEntity } from '../abstract.entity';
import { UserEntity } from '../user.entity';

export type MailThreadKind = 'DIRECT' | 'SYSTEM';
export type MailSeverity = 'info' | 'warning' | 'critical';

/**
 * A 1:1 conversation (`DIRECT`) or one system notice thread (`SYSTEM`).
 *
 * DIRECT threads are unique per pair of users, enforced by the partial
 * unique index on `direct_key` (`<lower-uuid>:<higher-uuid>`). SYSTEM
 * threads are created once per recipient, so a broadcast to N users
 * creates N threads — each recipient can delete their own copy without
 * affecting the others.
 */
@Entity('mail_thread')
@Index('IDX_mail_thread_last_message_at', ['lastMessageAt'])
@Index('UQ_mail_thread_direct_key', ['directKey'], {
  unique: true,
  where: '"direct_key" IS NOT NULL',
})
@Index('UQ_mail_thread_dedupe_key', ['dedupeKey'], {
  unique: true,
  where: '"dedupe_key" IS NOT NULL',
})
@Check('CHK_mail_thread_kind', `"kind" IN ('DIRECT', 'SYSTEM')`)
@Check(
  'CHK_mail_thread_severity',
  `"severity" IN ('info', 'warning', 'critical')`,
)
export class MailThreadEntity extends AbstractEntity {
  constructor(data?: Partial<MailThreadEntity>) {
    super();
    Object.assign(this, data);
  }

  @PrimaryGeneratedColumn('increment', {
    type: 'int',
    primaryKeyConstraintName: 'PK_mail_thread_id',
  })
  id!: number;

  @Column({ name: 'kind', type: 'varchar', length: 16 })
  kind: MailThreadKind;

  /** Visual severity for system notices; direct mail is always `info`. */
  @Column({ name: 'severity', type: 'varchar', length: 16, default: 'info' })
  severity!: MailSeverity;

  @Column({ name: 'subject', type: 'varchar', length: 120 })
  subject: string;

  /** `<uuid>:<uuid>` with the two ids sorted; NULL for SYSTEM threads. */
  @Column({
    name: 'direct_key',
    type: 'varchar',
    length: 80,
    nullable: true,
  })
  directKey: string | null;

  @Column({ name: 'created_by_user_id', type: 'uuid', nullable: true })
  createdByUserId: Uuid | null;

  @ManyToOne(() => UserEntity, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'created_by_user_id' })
  createdByUser?: UserEntity | null;

  /** Admin who sent a SYSTEM thread; audit only, never exposed to the recipient. */
  @Column({ name: 'sent_by_user_id', type: 'uuid', nullable: true })
  sentByUserId: Uuid | null;

  @ManyToOne(() => UserEntity, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'sent_by_user_id' })
  sentByUser?: UserEntity | null;

  /** `${adminDedupeKey}:${recipientUserId}` for idempotent system mail. */
  @Column({
    name: 'dedupe_key',
    type: 'varchar',
    length: 200,
    nullable: true,
  })
  dedupeKey: string | null;

  @Column({
    name: 'last_message_at',
    type: 'timestamptz',
    default: () => 'CURRENT_TIMESTAMP',
  })
  lastMessageAt: Date;

  @Column({
    name: 'last_message_preview',
    type: 'varchar',
    length: 200,
    default: '',
  })
  lastMessagePreview: string;

  @Column({ name: 'message_count', type: 'int', default: 0 })
  messageCount: number;
}
