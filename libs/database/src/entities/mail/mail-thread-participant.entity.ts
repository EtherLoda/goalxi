import { Uuid } from '../../types/common.type';
import {
  Check,
  Column,
  DeleteDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
} from 'typeorm';
import { AbstractEntity } from '../abstract.entity';
import { UserEntity } from '../user.entity';
import { MailThreadEntity } from './mail-thread.entity';

/**
 * Per-user state for a thread. `unread_count` is a denormalised counter
 * maintained inside the send/read transactions; the Header badge is a
 * single SUM over this table, with no join to threads or messages.
 *
 * Deleting a conversation only sets `deleted_at` on this row. A new
 * message clears it again, which is why the list query must filter on
 * `deleted_at IS NULL`.
 */
@Entity('mail_thread_participant')
@Index('IDX_mail_participant_user', ['userId', 'deletedAt'])
@Check('CHK_mail_participant_unread_non_negative', '"unread_count" >= 0')
export class MailThreadParticipantEntity extends AbstractEntity {
  constructor(data?: Partial<MailThreadParticipantEntity>) {
    super();
    Object.assign(this, data);
  }

  @PrimaryColumn({ name: 'thread_id', type: 'int' })
  threadId!: number;

  @ManyToOne(() => MailThreadEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'thread_id' })
  thread?: MailThreadEntity;

  @PrimaryColumn({ name: 'user_id', type: 'uuid' })
  userId!: Uuid;

  @ManyToOne(() => UserEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user?: UserEntity;

  @Column({ name: 'last_read_at', type: 'timestamptz', nullable: true })
  lastReadAt: Date | null;

  @Column({ name: 'unread_count', type: 'int', default: 0 })
  unreadCount: number;

  @DeleteDateColumn({
    name: 'deleted_at',
    type: 'timestamptz',
    nullable: true,
  })
  deletedAt: Date | null;
}
