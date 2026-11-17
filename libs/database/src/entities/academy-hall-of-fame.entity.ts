import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { AbstractEntity } from './abstract.entity';
import { PlayerEntity } from './player.entity';
import { TeamEntity } from './team.entity';

/**
 * RFC 0002 M3 — the club's academy hall of fame.
 *
 * This repository has no senior retirement event, so an academy product is
 * inducted at promotion instead (a permanent record of who came through the
 * academy). Senior appearances and goals are refreshed when the player is sold
 * or released. `player_id` is nullable because the player row can be deleted
 * later; the name is copied so the record survives.
 */
@Entity('academy_hall_of_fame')
@Index('IDX_academy_hall_of_fame_team', ['teamId', 'promotedSeason'])
@Index('UQ_academy_hall_of_fame_team_player', ['teamId', 'playerId'], {
  unique: true,
  where: '"player_id" IS NOT NULL',
})
export class AcademyHallOfFameEntity extends AbstractEntity {
  @PrimaryGeneratedColumn('uuid', { primaryKeyConstraintName: 'PK_academy_hall_of_fame_id' })
  id!: string;

  @Column({ name: 'team_id', type: 'uuid' })
  teamId!: string;

  @ManyToOne(() => TeamEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'team_id' })
  team?: TeamEntity;

  @Column({ name: 'player_id', type: 'int', nullable: true })
  playerId!: number | null;

  @ManyToOne(() => PlayerEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'player_id' })
  player?: PlayerEntity | null;

  @Column({ name: 'player_name', type: 'varchar', length: 80 })
  playerName!: string;

  @Column({ type: 'varchar', length: 8, nullable: true })
  position!: string | null;

  @Column({ name: 'promoted_season', type: 'int' })
  promotedSeason!: number;

  @Column({ name: 'debut_day', type: 'int', nullable: true })
  debutDay!: number | null;

  @Column({ type: 'int', default: 0 })
  appearances!: number;

  @Column({ type: 'int', default: 0 })
  goals!: number;
}
