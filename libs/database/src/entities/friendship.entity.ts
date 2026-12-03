import { Uuid } from '../types/common.type';
import {
  Check,
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { AbstractEntity } from './abstract.entity';
import { UserEntity } from './user.entity';

export enum FriendshipStatus {
  PENDING = 'pending',
  ACCEPTED = 'accepted',
}

/**
 * Canonical ordering for a user pair so `(A, B)` and `(B, A)` always map to
 * the exact same row and unique constraint.
 */
export function canonicalFriendPair(a: Uuid, b: Uuid): [Uuid, Uuid] {
  return a < b ? [a, b] : [b, a];
}

@Entity('friendship')
@Check('CHK_friendship_ordered', '"user_low_id" < "user_high_id"')
@Index('UQ_friendship_pair', ['userLowId', 'userHighId'], { unique: true })
@Index('IDX_friendship_low_status', ['userLowId', 'status'])
@Index('IDX_friendship_high_status', ['userHighId', 'status'])
export class FriendshipEntity extends AbstractEntity {
  constructor(data?: Partial<FriendshipEntity>) {
    super();
    Object.assign(this, data);
  }

  @PrimaryGeneratedColumn('increment', { type: 'int', primaryKeyConstraintName: 'PK_friendship_id' })
  id!: number;

  @Column({ name: 'user_low_id', type: 'uuid' })
  userLowId!: Uuid;

  @ManyToOne(() => UserEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_low_id' })
  userLow?: UserEntity;

  @Column({ name: 'user_high_id', type: 'uuid' })
  userHighId!: Uuid;

  @ManyToOne(() => UserEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_high_id' })
  userHigh?: UserEntity;

  @Column({ name: 'requester_id', type: 'uuid' })
  requesterId!: Uuid;

  @ManyToOne(() => UserEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'requester_id' })
  requester?: UserEntity;

  @Column({
    name: 'status',
    type: 'varchar',
    length: 16,
    default: FriendshipStatus.PENDING,
  })
  status!: FriendshipStatus;

  @Column({ name: 'note', type: 'varchar', length: 80, nullable: true })
  note!: string | null;

  @Column({ name: 'responded_at', type: 'timestamptz', nullable: true })
  respondedAt!: Date | null;
}
