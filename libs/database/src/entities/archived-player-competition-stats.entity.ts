import { AbstractEntity } from './abstract.entity';
import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import { type CompetitionType } from '../constants/competition-type';

@Entity('archived_player_competition_stats')
@Index(['playerId', 'season'])
@Index(['leagueId', 'season', 'goals'])
@Index(['leagueId', 'season', 'assists'])
export class ArchivedPlayerCompetitionStatsEntity extends AbstractEntity {
    @PrimaryGeneratedColumn('increment', { type: 'bigint', primaryKeyConstraintName: 'PK_archived_player_competition_stats_id' })
    id!: string;

    @Column({ name: 'player_id', type: 'int' })
    playerId!: number;

    // [Fix 2026-08-23] Mirrors player_competition_stats.league_id becoming
    // nullable so the season-archive service (which copies rows from the
    // live table to this archive at season end) doesn't blow up on cup/
    // youth rows that have leagueId = null. Same PG UNIQUE-nulls-distinct
    // semantics apply.
    @Column({ name: 'league_id', type: 'int', nullable: true })
    leagueId?: number | null;

    @Column({ type: 'int' })
    season!: number;

    // [Fix 2026-08-23] Mirror of player_competition_stats.
    // competition_type so the archive can preserve the
    // league/cup/youth split at season end. See the live
    // entity for the full rationale.
    @Column({
      name: 'competition_type',
      type: 'varchar',
      length: 20,
      // Default at the column level. The DB-level CHECK
      // constraint in migration 1737000000000 keeps the
      // value in {LEAGUE, CUP, YOUTH, OTHER}.
      default: () => "'LEAGUE'",
    })
    competitionType!: CompetitionType;

    @Column({ type: 'int', default: 0 })
    goals!: number;

    @Column({ type: 'int', default: 0 })
    assists!: number;

    @Column({ type: 'int', default: 0 })
    tackles!: number;

    // Mirror of player_competition_stats.shots. The
    // season-archive service copies every row verbatim from
    // the live table at season end, so this column is
    // populated by the same path that populates the live
    // one. See the live entity for the engine definition.
    @Column({ type: 'int', default: 0 })
    shots!: number;

    // Mirror of player_competition_stats.saves. Same
    // population path as shots (live -> archive at end of
    // season).
    @Column({ type: 'int', default: 0 })
    saves!: number;

    @Column({ name: 'yellow_cards', type: 'int', default: 0 })
    yellowCards!: number;

    @Column({ name: 'red_cards', type: 'int', default: 0 })
    redCards!: number;

    @Column({ type: 'int', default: 0 })
    starts!: number;

    @Column({ name: 'substitute_appearances', type: 'int', default: 0 })
    substituteAppearances!: number;

    @Column({ type: 'int', default: 0 })
    appearances!: number;

    // Mirror of player_competition_stats.minutes. See the
    // live entity for the rationale (running total,
    // non-resetting across the season, source = engine's
    // finalizePlayerMinutes).
    @Column({ type: 'int', default: 0 })
    minutes!: number;

    @Column({ name: 'archived_at', type: 'timestamptz', default: () => 'CURRENT_TIMESTAMP' })
    archivedAt!: Date;
}
