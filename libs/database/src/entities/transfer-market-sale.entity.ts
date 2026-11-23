import { Uuid } from '../types/common.type';
import { AbstractEntity } from './abstract.entity';
import type { PlayerSkills } from './player.entity';
import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/** `pg` returns NUMERIC as a string; read it back as a number. */
const numeric = {
    to: (v?: number | null) => v,
    from: (v?: string | null) => (v === null || v === undefined ? null : Number(v)),
};

/** Bit flags on a comparable sale (transfer-compare-plan.md §5.2). */
export const MARKET_SALE_FLAGS = {
    /** Only one club bid. */
    NO_COMPETITION: 1,
    /** Sold at the start price. */
    AT_START_PRICE: 2,
    /** Injured at the time of sale. */
    INJURED: 4,
    /** Bought out (reserved; buyouts are not recorded for now). */
    BUYOUT: 8,
    /** Synthetic row from the dev seed script; never used in production. */
    SEED: 16,
} as const;

export type MarketSalePositionGroup = 'GK' | 'OUT';

/**
 * One completed auction, frozen at the moment of sale, for transfer
 * compare (docs/design/transfer-compare-plan.md §3). 1:1 with
 * `transfer_transaction`; written inside the settlement transaction.
 *
 * The player keeps training after the sale, so comparisons must never read
 * `player.current_skills` — everything they match on lives here.
 */
@Entity('transfer_market_sale')
@Index('ix_tms_lookup', ['positionGroup', 'gameDay'])
@Index('ix_tms_age', ['positionGroup', 'ageDays'])
@Index('ix_tms_pot', ['positionGroup', 'potentialLevel'])
export class TransferMarketSaleEntity extends AbstractEntity {
    constructor(data?: Partial<TransferMarketSaleEntity>) {
        super();
        Object.assign(this, data);
    }

    @PrimaryGeneratedColumn('uuid', { primaryKeyConstraintName: 'PK_transfer_market_sale_id' })
    id!: Uuid;

    @Index('ux_tms_tx', { unique: true })
    @Column({ name: 'transfer_transaction_id', type: 'uuid' })
    transferTransactionId!: Uuid;

    @Column({ name: 'auction_id', type: 'uuid' })
    auctionId!: Uuid;

    @Column({ name: 'player_id', type: 'int' })
    playerId!: number;

    @Column({ name: 'player_name', type: 'varchar' })
    playerName!: string;

    @Column({ name: 'seller_team_id', type: 'uuid' })
    sellerTeamId!: Uuid;

    @Column({ name: 'seller_team_name', type: 'varchar' })
    sellerTeamName!: string;

    @Column({ name: 'buyer_team_id', type: 'uuid' })
    buyerTeamId!: Uuid;

    @Column({ name: 'buyer_team_name', type: 'varchar' })
    buyerTeamName!: string;

    @Column({ type: 'integer' })
    price!: number;

    @Column({ name: 'start_price', type: 'integer' })
    startPrice!: number;

    @Column({ name: 'bid_count', type: 'smallint' })
    bidCount!: number;

    @Column({ name: 'distinct_bidders', type: 'smallint' })
    distinctBidders!: number;

    @Column({ type: 'integer' })
    season!: number;

    @Column({ name: 'game_day', type: 'integer' })
    gameDay!: number;

    @Column({ name: 'settled_at', type: 'timestamptz' })
    settledAt!: Date;

    @Column({ name: 'age_days', type: 'integer' })
    ageDays!: number;

    @Column({ name: 'is_goalkeeper', type: 'boolean' })
    isGoalkeeper!: boolean;

    @Column({ type: 'varchar', length: 8, nullable: true })
    position?: string | null;

    @Column({ name: 'position_group', type: 'varchar', length: 4 })
    positionGroup!: MarketSalePositionGroup;

    /** Full `currentSkills` at the time of sale (archive). */
    @Column({ type: 'jsonb' })
    skills!: PlayerSkills;

    /** Keys of the four strongest non-set-piece skills, strongest first. */
    @Column({ name: 'top_skills', type: 'varchar', array: true })
    topSkills!: string[];

    @Column({ type: 'numeric', precision: 4, scale: 2, nullable: true, transformer: numeric })
    pace?: number | null;
    @Column({ type: 'numeric', precision: 4, scale: 2, nullable: true, transformer: numeric })
    strength?: number | null;
    @Column({ type: 'numeric', precision: 4, scale: 2, nullable: true, transformer: numeric })
    finishing?: number | null;
    @Column({ type: 'numeric', precision: 4, scale: 2, nullable: true, transformer: numeric })
    passing?: number | null;
    @Column({ type: 'numeric', precision: 4, scale: 2, nullable: true, transformer: numeric })
    dribbling?: number | null;
    @Column({ type: 'numeric', precision: 4, scale: 2, nullable: true, transformer: numeric })
    defending?: number | null;
    @Column({ type: 'numeric', precision: 4, scale: 2, nullable: true, transformer: numeric })
    positioning?: number | null;
    @Column({ type: 'numeric', precision: 4, scale: 2, nullable: true, transformer: numeric })
    composure?: number | null;
    @Column({ type: 'numeric', precision: 4, scale: 2, nullable: true, transformer: numeric })
    reflexes?: number | null;
    @Column({ type: 'numeric', precision: 4, scale: 2, nullable: true, transformer: numeric })
    handling?: number | null;
    @Column({ type: 'numeric', precision: 4, scale: 2, nullable: true, transformer: numeric })
    aerial?: number | null;

    /** Internal 0-100 value, archive only. */
    @Column({ name: 'potential_ability', type: 'integer' })
    potentialAbility!: number;

    /** 0-20 potential level — what compare matches on (D13). */
    @Column({ name: 'potential_level', type: 'smallint' })
    potentialLevel!: number;

    @Column({ name: 'core_specialty', type: 'varchar', length: 32, nullable: true })
    coreSpecialty?: string | null;

    @Column({ name: 'core_specialty_tier', type: 'varchar', length: 8, nullable: true })
    coreSpecialtyTier?: string | null;

    @Column({ type: 'varchar', length: 50, nullable: true })
    specialty?: string | null;

    @Column({ type: 'real', default: 0 })
    experience!: number;

    @Column({ type: 'boolean', default: false })
    injured!: boolean;

    /** {@link MARKET_SALE_FLAGS} bitmask. */
    @Column({ type: 'integer', default: 0 })
    flags!: number;

    /** Set by fraud checks; the row is kept but never compared. */
    @Column({ type: 'boolean', default: false })
    excluded!: boolean;

    /** Back-filled from the player's skills at backfill time, not at sale. */
    @Column({ type: 'boolean', default: false })
    approximate!: boolean;

    @Column({ name: 'snapshot_version', type: 'smallint', default: 1 })
    snapshotVersion!: number;
}
