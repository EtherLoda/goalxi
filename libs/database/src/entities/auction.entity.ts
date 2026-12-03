import { AbstractEntity } from './abstract.entity';
import { PlayerEntity } from './player.entity';
import { TeamEntity } from './team.entity';
import { Column, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';

export enum AuctionStatus {
    ACTIVE = 'ACTIVE',
    SETTLING = 'SETTLING',
    SOLD = 'SOLD',
    EXPIRED = 'EXPIRED',
    CANCELLED = 'CANCELLED',
}

export interface BidRecord {
    teamId: number;
    amount: number;
    timestamp: string;
}

@Entity('auction')
export class AuctionEntity extends AbstractEntity {
    constructor(data?: Partial<AuctionEntity>) {
        super();
        Object.assign(this, data);
    }

    @PrimaryGeneratedColumn('increment', { type: 'int', primaryKeyConstraintName: 'PK_auction_id' })
    id!: number;

    @Column({ name: 'player_id', type: 'int' })
    playerId!: number;

    @ManyToOne(() => PlayerEntity)
    @JoinColumn({ name: 'player_id' })
    player?: PlayerEntity;

    @Column({ name: 'team_id', type: 'int' })
    teamId!: number;

    @ManyToOne(() => TeamEntity)
    @JoinColumn({ name: 'team_id' })
    team?: TeamEntity;

    @Column({ name: 'start_price', type: 'integer' })
    startPrice!: number;

    @Column({ name: 'buyout_price', type: 'integer' })
    buyoutPrice!: number;

    @Column({ name: 'current_price', type: 'integer' })
    currentPrice!: number;

    @Column({ name: 'current_bidder_id', type: 'int', nullable: true })
    currentBidderId?: number;

    @ManyToOne(() => TeamEntity)
    @JoinColumn({ name: 'current_bidder_id' })
    currentBidder?: TeamEntity;

    /** 当前出价者锁定的金额 */
    @Column({ name: 'bid_lock_amount', type: 'integer', default: 0 })
    bidLockAmount!: number;

    @Column({ name: 'started_at', type: 'timestamptz' })
    startedAt!: Date;

    @Column({ name: 'expires_at', type: 'timestamptz' })
    expiresAt!: Date;

    @Column({ name: 'ends_at', type: 'timestamptz', nullable: true })
    endsAt?: Date;

    @Column({ name: 'bid_history', type: 'jsonb', default: [] })
    bidHistory!: BidRecord[];

    @Column({ type: 'enum', enum: AuctionStatus, default: AuctionStatus.ACTIVE })
    status!: AuctionStatus;

    /** 最终获胜者 */
    @Column({ name: 'winner_id', type: 'int', nullable: true })
    winnerId?: number;

    @ManyToOne(() => TeamEntity)
    @JoinColumn({ name: 'winner_id' })
    winner?: TeamEntity;
}
