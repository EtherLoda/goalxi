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
import { MailMessageEntity } from './mail-message.entity';

export type MailReferenceType = 'PLAYER' | 'MATCH';

/**
 * Immutable snapshot of one `@player` / `#match` token found in a message.
 *
 * `ref_id` is varchar on purpose: players use integer ids and matches use
 * UUIDs. No FK to player/match — the label must survive a rename or a
 * deleted entity, and the message is a historical record.
 */
@Entity('mail_message_reference')
@Index('UQ_mail_ref_message_ordinal', ['messageId', 'ordinal'], {
  unique: true,
})
@Index('IDX_mail_ref_type_id', ['refType', 'refId'])
@Check('CHK_mail_ref_type', `"ref_type" IN ('PLAYER', 'MATCH')`)
export class MailMessageReferenceEntity extends AbstractEntity {
  constructor(data?: Partial<MailMessageReferenceEntity>) {
    super();
    Object.assign(this, data);
  }

  @PrimaryGeneratedColumn('uuid', {
    primaryKeyConstraintName: 'PK_mail_message_reference_id',
  })
  id!: Uuid;

  @Column({ name: 'message_id', type: 'uuid' })
  messageId: Uuid;

  @ManyToOne(() => MailMessageEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'message_id' })
  message?: MailMessageEntity;

  @Column({ name: 'ref_type', type: 'varchar', length: 16 })
  refType: MailReferenceType;

  /** Player id as decimal string, or lower-case match UUID. */
  @Column({ name: 'ref_id', type: 'varchar', length: 64 })
  refId: string;

  @Column({ name: 'label', type: 'varchar', length: 160 })
  label: string;

  @Column({ name: 'ordinal', type: 'int' })
  ordinal: number;
}
