import {
    Column,
    Entity,
    Index,
    JoinColumn,
    ManyToOne,
    PrimaryGeneratedColumn,
} from 'typeorm';
import { Uuid } from '../types/common.type';
import { AbstractEntity } from './abstract.entity';
import { TeamEntity } from './team.entity';

/**
 * One finalized financial summary per team per completed season.
 *
 * Written once the season has ended (at the next season's week-1
 * transition, plus a backfill for seasons that predate the feature), and
 * read-only afterwards. The finance history page reads these rows instead
 * of deriving totals from the raw `transaction` ledger, which is why an
 * in-progress season has no summary row and therefore cannot appear in
 * history.
 *
 * Amounts are stored as positive magnitudes so the UI never has to reason
 * about ledger signs: income columns already sum positive rows and expense
 * columns sum `abs(negative rows)`.
 */
@Entity('finance_season_summary')
@Index('UQ_finance_season_summary_team_season', ['teamId', 'season'], {
    unique: true,
})
@Index('IDX_finance_season_summary_season', ['season'])
export class FinanceSeasonSummaryEntity extends AbstractEntity {
    @PrimaryGeneratedColumn('uuid', {
        primaryKeyConstraintName: 'PK_finance_season_summary_id',
    })
    id!: Uuid;

    @Column({ name: 'team_id', type: 'uuid' })
    teamId!: Uuid;

    @ManyToOne(() => TeamEntity, { onDelete: 'CASCADE' })
    @JoinColumn({ name: 'team_id' })
    team?: TeamEntity;

    @Column({ type: 'int' })
    season!: number;

    @Column({ name: 'total_income', type: 'int', default: 0 })
    totalIncome!: number;

    @Column({ name: 'total_expense', type: 'int', default: 0 })
    totalExpense!: number;

    @Column({ type: 'int', default: 0 })
    net!: number;

    @Column({ name: 'ticket_income', type: 'int', default: 0 })
    ticketIncome!: number;

    @Column({ type: 'int', default: 0 })
    sponsorship!: number;

    @Column({ name: 'prize_money', type: 'int', default: 0 })
    prizeMoney!: number;

    @Column({ name: 'transfer_in', type: 'int', default: 0 })
    transferIn!: number;

    @Column({ name: 'other_income', type: 'int', default: 0 })
    otherIncome!: number;

    @Column({ type: 'int', default: 0 })
    wages!: number;

    @Column({ name: 'staff_expenses', type: 'int', default: 0 })
    staffExpenses!: number;

    @Column({ name: 'youth_team', type: 'int', default: 0 })
    youthTeam!: number;

    @Column({ name: 'transfer_out', type: 'int', default: 0 })
    transferOut!: number;

    @Column({ name: 'other_expense', type: 'int', default: 0 })
    otherExpense!: number;

    @Column({
        name: 'generated_at',
        type: 'timestamptz',
        default: () => 'CURRENT_TIMESTAMP',
    })
    generatedAt!: Date;
}
