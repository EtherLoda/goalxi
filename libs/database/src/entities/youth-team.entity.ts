import { AbstractEntity } from './abstract.entity';
import { Column, Entity, PrimaryGeneratedColumn, ManyToOne, JoinColumn } from 'typeorm';
import { YouthLeagueEntity } from './youth-league.entity';
import { TeamEntity } from './team.entity';

@Entity('youth_team')
export class YouthTeamEntity extends AbstractEntity {
    @PrimaryGeneratedColumn('increment', { type: 'int', primaryKeyConstraintName: 'PK_youth_team_id' })
    id!: number;

    /** 关联的母队成年队 */
    @Column({ name: 'team_id', type: 'int' })
    teamId!: number;

    @ManyToOne(() => TeamEntity)
    @JoinColumn({ name: 'team_id' })
    team?: TeamEntity;

    /** 所属青训联赛 */
    @Column({ name: 'youth_league_id', type: 'int' })
    youthLeagueId!: number;

    @ManyToOne(() => YouthLeagueEntity)
    @JoinColumn({ name: 'youth_league_id' })
    youthLeague?: YouthLeagueEntity;

    @Column()
    name!: string;
}
