import { AbstractEntity } from './abstract.entity';
import { TeamEntity } from './team.entity';
import { Column, Entity, JoinColumn, OneToOne, PrimaryGeneratedColumn } from 'typeorm';

@Entity('finance')
export class FinanceEntity extends AbstractEntity {
    constructor(data?: Partial<FinanceEntity>) {
        super();
        Object.assign(this, data);
    }

    @PrimaryGeneratedColumn('increment', { type: 'int', primaryKeyConstraintName: 'PK_finance_id' })
    id!: number;

    @Column({ name: 'team_id', type: 'int' })
    teamId!: number;

    @OneToOne(() => TeamEntity)
    @JoinColumn({ name: 'team_id' })
    team?: TeamEntity;

    @Column({ type: 'integer', default: 100000 })
    balance!: number;
}
