import { Entity, Column, PrimaryGeneratedColumn, Index, ManyToOne, JoinColumn } from 'typeorm';
import { AbstractEntity } from './abstract.entity';
import { YouthPlayerEntity } from './youth-player.entity';
import { TeamEntity } from './team.entity';

export enum YouthOfferStatus {
    /** Waiting for the manager to accept or decline before it expires. */
    OPEN = 'open',
    /** Accepted: the player joined the academy roster. */
    SIGNED = 'signed',
    /** Declined by the manager, or expired at the end of the week. */
    DECLINED = 'declined',
}

/**
 * RFC 0002 — an intake candidate already materialised as a `youth_player`
 * row with `academy_id = NULL`. The offer row only carries the
 * commercial/timebox state; skills live on the candidate so the same fog
 * rules and reveal channels apply before signing.
 *
 * One open offer per candidate. Expiry is the end of the game week in
 * which it was generated, so an ignored offer never lingers.
 */
@Entity('youth_offer')
@Index(['teamId', 'status'])
@Index(['playerId'], { unique: true })
export class YouthOfferEntity extends AbstractEntity {
    @PrimaryGeneratedColumn('increment', { type: 'int', primaryKeyConstraintName: 'PK_youth_offer_id' })
    id!: number;

    @Column({ name: 'team_id', type: 'int' })
    teamId!: number;

    @ManyToOne(() => TeamEntity, { onDelete: 'CASCADE' })
    @JoinColumn({ name: 'team_id' })
    team?: TeamEntity;

    // `player.id` is an incrementing INTEGER — see YouthTrainingLogEntity.
    @Column({ name: 'player_id', type: 'int' })
    playerId!: number;

    @ManyToOne(() => YouthPlayerEntity, { onDelete: 'CASCADE' })
    @JoinColumn({ name: 'player_id' })
    player?: YouthPlayerEntity;

    /** Age in game weeks at generation time (D19: only 15-16 year olds). */
    @Column({ name: 'age_weeks', type: 'int' })
    ageWeeks!: number;

    @Column({ name: 'expires_at', type: 'timestamptz' })
    expiresAt!: Date;

    @Column({ type: 'varchar', length: 16, default: YouthOfferStatus.OPEN })
    status!: YouthOfferStatus;
}
