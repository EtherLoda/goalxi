import { Uuid } from '../types/common.type';
import { AbstractEntity } from './abstract.entity';
import { PlayerEntity } from './player.entity';
import { TeamEntity } from './team.entity';
import { AuctionEntity } from './auction.entity';
import { Column, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';

@Entity('player_transaction')
export class PlayerTransactionEntity extends AbstractEntity {
    constructor(data?: Partial<PlayerTransactionEntity>) {
        super();
        Object.assign(this, data);
    }

    @PrimaryGeneratedColumn('uuid', { primaryKeyConstraintName: 'PK_player_transaction_id' })
    id!: Uuid;

    @Column({ name: 'player_id', type: 'int' })
    playerId!: number;

    @ManyToOne(() => PlayerEntity)
    @JoinColumn({ name: 'player_id' })
    player?: PlayerEntity;

    @Column({ name: 'from_team_id', type: 'uuid' })
    fromTeamId!: Uuid;

    @ManyToOne(() => TeamEntity)
    @JoinColumn({ name: 'from_team_id' })
    fromTeam?: TeamEntity;

    @Column({ name: 'to_team_id', type: 'uuid' })
    toTeamId!: Uuid;

    @ManyToOne(() => TeamEntity)
    @JoinColumn({ name: 'to_team_id' })
    toTeam?: TeamEntity;

    @Column({ type: 'integer' })
    price!: number;

    /**
     * The player's PWI at the moment of sale. Null for rows written before
     * 2026-11-24 (the value was not recorded then and cannot be rebuilt).
     */
    @Column({ type: 'integer', nullable: true })
    pwi?: number | null;

    /**
     * Exact age at the moment of sale, in game days (years = ÷ 77). Null for
     * rows written before 2026-11-24; the API derives those from the
     * player's `createdDay` and the transaction date instead.
     */
    @Column({ name: 'age_days', type: 'integer', nullable: true })
    ageDays?: number | null;

    @Column({ type: 'integer' })
    season!: number;

    @Column({ name: 'transaction_date', type: 'timestamptz' })
    transactionDate!: Date;

    @Column({ name: 'auction_id', type: 'uuid', nullable: true })
    auctionId?: Uuid;

    @ManyToOne(() => AuctionEntity, { onDelete: 'CASCADE' })
    @JoinColumn({ name: 'auction_id' })
    auction?: AuctionEntity;
}
