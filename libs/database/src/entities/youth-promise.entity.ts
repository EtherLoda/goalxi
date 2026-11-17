import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { AbstractEntity } from './abstract.entity';
import { YouthPlayerEntity } from './youth-player.entity';
import { TeamEntity } from './team.entity';

export enum YouthPromiseType {
  APPEARANCES = 'appearances',
  PROMOTION = 'promotion',
}

export enum YouthPromiseStatus {
  OPEN = 'open',
  FULFILLED = 'fulfilled',
  BROKEN = 'broken',
  CANCELLED = 'cancelled',
}

/**
 * RFC 0002 M3 — a promise made to a youth player: "10 starts this season"
 * or "promoted by the end of the season". Progress is advanced by the youth
 * tick (starts) / the promote endpoint (promotion). At most one promise is
 * open per player (partial unique index) so the UI never has to rank them.
 */
@Entity('youth_promise')
@Index(['teamId', 'status'])
@Index('UQ_youth_promise_open_player', ['playerId'], {
  unique: true,
  where: "\"status\" = 'open'",
})
export class YouthPromiseEntity extends AbstractEntity {
  @PrimaryGeneratedColumn('uuid', { primaryKeyConstraintName: 'PK_youth_promise_id' })
  id!: string;

  /** Null once the youth row is gone (promotion/release); `playerName`
   * keeps the history readable. */
  @Column({ name: 'player_id', type: 'int', nullable: true })
  playerId?: number | null;

  @ManyToOne(() => YouthPlayerEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'player_id' })
  player?: YouthPlayerEntity | null;

  @Column({ name: 'player_name', type: 'varchar', length: 80, default: '' })
  playerName!: string;

  @Column({ name: 'team_id', type: 'uuid' })
  teamId!: string;

  @ManyToOne(() => TeamEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'team_id' })
  team?: TeamEntity;

  @Column({ type: 'int' })
  season!: number;

  @Column({ type: 'varchar', length: 16 })
  type!: YouthPromiseType;

  @Column({ type: 'int' })
  target!: number;

  @Column({ type: 'int', default: 0 })
  progress!: number;

  @Column({ type: 'varchar', length: 16, default: YouthPromiseStatus.OPEN })
  status!: YouthPromiseStatus;

  @Column({ name: 'made_week', type: 'int' })
  madeWeek!: number;

  @Column({ name: 'resolved_week', type: 'int', nullable: true })
  resolvedWeek?: number | null;
}
