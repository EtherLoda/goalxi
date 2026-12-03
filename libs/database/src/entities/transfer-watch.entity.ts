import { AbstractEntity } from './abstract.entity';
import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/**
 * Transfer interest list (意向, 2026-11-24): one row per (team, auction).
 * The player snapshot is kept so the shortlist can still show an entry
 * after the auction has ended / the player has moved.
 */
@Entity('transfer_watch')
@Index('ux_transfer_watch_team_auction', ['teamId', 'auctionId'], { unique: true })
export class TransferWatchEntity extends AbstractEntity {
  constructor(data?: Partial<TransferWatchEntity>) {
    super();
    Object.assign(this, data);
  }

  @PrimaryGeneratedColumn('increment', { type: 'int', primaryKeyConstraintName: 'PK_transfer_watch_id' })
  id!: number;

  @Index('ix_transfer_watch_team')
  @Column({ name: 'team_id', type: 'int' })
  teamId!: number;

  @Column({ name: 'auction_id', type: 'int' })
  auctionId!: number;

  @Column({ name: 'player_id', type: 'integer' })
  playerId!: number;

  @Column({ name: 'player_name', type: 'varchar' })
  playerName!: string;

  @Column({ name: 'age', type: 'smallint' })
  age!: number;

  @Column({ name: 'age_days', type: 'smallint', nullable: true })
  ageDays!: number | null;

  @Column({ name: 'position', type: 'varchar', length: 8, nullable: true })
  position!: string | null;

  @Column({ name: 'is_goalkeeper', type: 'boolean', default: false })
  isGoalkeeper!: boolean;

  @Column({ name: 'seller_team_name', type: 'varchar', nullable: true })
  sellerTeamName!: string | null;

  @Column({ name: 'expires_at', type: 'timestamptz' })
  expiresAt!: Date;
}
