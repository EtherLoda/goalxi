import { Uuid } from '../../types/common.type';
import {
  Check,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
} from 'typeorm';
import { AbstractEntity } from '../abstract.entity';
import { UserEntity } from '../user.entity';

/**
 * One-way block row. Sending is forbidden if either direction exists,
 * but the block itself is only visible to the blocker.
 */
@Entity('mail_block')
@Index('IDX_mail_block_blocked', ['blockedId'])
@Check('CHK_mail_block_not_self', '"blocker_id" <> "blocked_id"')
export class MailBlockEntity extends AbstractEntity {
  constructor(data?: Partial<MailBlockEntity>) {
    super();
    Object.assign(this, data);
  }

  @PrimaryColumn({ name: 'blocker_id', type: 'uuid' })
  blockerId!: Uuid;

  @ManyToOne(() => UserEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'blocker_id' })
  blocker?: UserEntity;

  @PrimaryColumn({ name: 'blocked_id', type: 'uuid' })
  blockedId!: Uuid;

  @ManyToOne(() => UserEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'blocked_id' })
  blocked?: UserEntity;
}
