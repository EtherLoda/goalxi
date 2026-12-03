import { Uuid } from '../../types/common.type';
import {
  Check,
  Column,
  DeleteDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { AbstractEntity } from '../abstract.entity';
import { UserEntity } from '../user.entity';
import { MailThreadEntity } from './mail-thread.entity';

export type MailSenderRole = 'USER' | 'SYSTEM';

/**
 * One message in a thread. Body is plain text and may contain
 * `@<playerId>` / `#<matchUuid>` tokens; the denormalised reference
 * snapshots live in `mail_message_reference`.
 *
 * `sender_id` is NULL for system mail. `sender_role` is kept separately
 * so rendering never has to infer "no sender = system".
 */
@Entity('mail_message')
@Index('IDX_mail_message_thread_created', ['threadId', 'createdAt'])
@Index('IDX_mail_message_sender', ['senderId'])
@Check('CHK_mail_message_sender_role', `"sender_role" IN ('USER', 'SYSTEM')`)
export class MailMessageEntity extends AbstractEntity {
  constructor(data?: Partial<MailMessageEntity>) {
    super();
    Object.assign(this, data);
  }

  @PrimaryGeneratedColumn('increment', {
    type: 'bigint',
    primaryKeyConstraintName: 'PK_mail_message_id',
  })
  id!: string;

  @Column({ name: 'thread_id', type: 'int' })
  threadId: number;

  @ManyToOne(() => MailThreadEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'thread_id' })
  thread?: MailThreadEntity;

  @Column({ name: 'sender_id', type: 'uuid', nullable: true })
  senderId: Uuid | null;

  @ManyToOne(() => UserEntity, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'sender_id' })
  sender?: UserEntity | null;

  @Column({ name: 'sender_role', type: 'varchar', length: 16 })
  senderRole: MailSenderRole;

  @Column({ type: 'text' })
  body: string;

  @DeleteDateColumn({
    name: 'deleted_at',
    type: 'timestamptz',
    nullable: true,
  })
  deletedAt: Date | null;
}
