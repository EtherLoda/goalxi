import { Entity, Column, PrimaryGeneratedColumn, Index, ManyToOne, JoinColumn } from 'typeorm';
import { AbstractEntity } from './abstract.entity';
import { MatchEntity } from './match.entity';
import { TeamEntity } from './team.entity';

export type YouthFixtureRequestKind = 'invite' | 'pool';
export type YouthFixtureRequestStatus = 'open' | 'accepted' | 'declined' | 'matched';

/**
 * RFC 0002 M1 — one row per academy looking for a fixture in a given week.
 *
 * Two intake paths share this table:
 *  - kind = 'invite' (to_team_id set): a manager invited a specific friend
 *    club's academy. The invited side accepts, which flips status to
 *    'accepted'; the Thursday tick turns that pair into a real match row.
 *  - kind = 'pool' (to_team_id null): the manager threw his academy into
 *    the open pool. The tick pairs pool rows by nearest academy rating and
 *    the leftover plays a sparring opponent.
 *
 * A team may only have ONE request per week (unique index) — the design
 * decision is one fixture per academy per week, so a manager cannot stack
 * invites to farm training.
 */
@Entity('youth_fixture_request')
@Index(['season', 'week', 'status'])
@Index(['season', 'week', 'fromTeamId'], { unique: true })
export class YouthFixtureRequestEntity extends AbstractEntity {
  @PrimaryGeneratedColumn('increment', { type: 'int', primaryKeyConstraintName: 'PK_youth_fixture_request_id' })
  id!: number;

  @Column({ type: 'int' })
  season!: number;

  @Column({ type: 'int' })
  week!: number;

  @Column({ name: 'from_team_id', type: 'int' })
  fromTeamId!: number;

  @ManyToOne(() => TeamEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'from_team_id' })
  fromTeam?: TeamEntity;

  @Column({ name: 'to_team_id', type: 'int', nullable: true })
  toTeamId!: number | null;

  @ManyToOne(() => TeamEntity, { nullable: true, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'to_team_id' })
  toTeam?: TeamEntity | null;

  @Column({ type: 'varchar', length: 16, default: 'pool' })
  kind!: YouthFixtureRequestKind;

  @Column({ type: 'varchar', length: 16, default: 'open' })
  status!: YouthFixtureRequestStatus;

  /** Match row created once this invite is accepted or pool entry is paired. */
  @Column({ name: 'match_id', type: 'int', nullable: true })
  matchId!: number | null;

  @ManyToOne(() => MatchEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'match_id' })
  match?: MatchEntity | null;
}
