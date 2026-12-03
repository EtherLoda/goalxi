import { AbstractEntity } from './abstract.entity';
import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';
import { AnnouncementEntity } from './announcement.entity';
import { UserEntity } from './user.entity';

/**
 * Per-manager read marker for one announcement.
 *
 * Announcements are shared content, so "unread" cannot live on the
 * announcement row (it would be global). One row per (manager,
 * announcement) pair keeps the badge exact across devices and lets the
 * archive page work out which cards need a dot without loading every
 * announcement.
 */
@Entity('announcement_read')
@Unique('UQ_announcement_read_user_announcement', [
  'userId',
  'announcementId',
])
export class AnnouncementReadEntity extends AbstractEntity {
  @PrimaryGeneratedColumn('increment', {
    type: 'bigint',
    primaryKeyConstraintName: 'PK_announcement_read_id',
  })
  id!: string;

  @Index('IDX_announcement_read_user')
  @Column({ name: 'user_id', type: 'uuid' })
  userId!: string;

  @ManyToOne(() => UserEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user?: UserEntity;

  @Column({ name: 'announcement_id', type: 'int' })
  announcementId!: number;

  @ManyToOne(() => AnnouncementEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'announcement_id' })
  announcement?: AnnouncementEntity;

  @Column({ name: 'read_at', type: 'timestamptz', default: () => 'CURRENT_TIMESTAMP' })
  readAt!: Date;
}
