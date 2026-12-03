import { TeamEntity } from './team.entity';
import { LeagueEntity } from './league.entity';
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

@Entity('league_standing')
@Unique(['leagueId', 'teamId', 'season'])
@Index(['leagueId', 'season', 'position'])
export class LeagueStandingEntity extends AbstractEntity {
    @PrimaryGeneratedColumn('increment', { type: 'int', primaryKeyConstraintName: 'PK_league_standing_id' })
    id: number;

    @ManyToOne(() => LeagueEntity)
    @JoinColumn({ name: 'league_id' })
    league: LeagueEntity;

    @Column({ name: 'league_id', type: 'int' })
    leagueId: number;

    @ManyToOne(() => TeamEntity)
    @JoinColumn({ name: 'team_id' })
    team: TeamEntity;

    @Column({ name: 'team_id', type: 'int' })
    teamId: number;

    @Column({ type: 'int', nullable: false, default: 1 })
    season: number;

    @Column({ default: 0 })
    position: number;

    /** 已赛场次 */
    @Column({ default: 0 })
    played: number;

    @Column({ default: 0 })
    points: number;

    @Column({ default: 0 })
    wins: number;

    @Column({ default: 0 })
    draws: number;

    @Column({ default: 0 })
    losses: number;

    @Column({ name: 'goals_for', default: 0 })
    goalsFor: number;

    @Column({ name: 'goals_against', default: 0 })
    goalsAgainst: number;

    /** 净胜球 */
    @Column({ name: 'goal_difference', default: 0 })
    goalDifference: number;
}
