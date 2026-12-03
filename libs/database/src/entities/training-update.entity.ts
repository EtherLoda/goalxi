import {
    Entity,
    Column,
    PrimaryGeneratedColumn,
    ManyToOne,
    JoinColumn,
    Index,
    Unique,
} from 'typeorm';
import { AbstractEntity } from './abstract.entity';
import { TeamEntity } from './team.entity';

export interface PlayerTrainingChangeItem {
    field: string;  // 'stamina', 'form', or 'skill:finishing' etc.
    oldValue: number;
    newValue: number;
}

export interface PlayerTrainingChange {
    playerId: number;
    playerName: string;
    changes: PlayerTrainingChangeItem[];
}

/**
 * Merge two weekly report payloads for the same `(teamId, season, week)`.
 *
 * Monday's senior-decline worker writes skill drops first; Friday's training
 * settlement then merges stamina, form, and skill gains into the same row.
 * When the same field moves twice in one week (e.g. pace declines 15 -> 14
 * on Monday and trains back 14 -> 15 on Friday), the entries collapse to the
 * net change (`oldValue` from earlier, `newValue` from later) and drop out if
 * the net integer band is unchanged.
 */
export function mergePlayerTrainingChanges(
    existing: readonly PlayerTrainingChange[] | null | undefined,
    incoming: readonly PlayerTrainingChange[] | null | undefined,
): PlayerTrainingChange[] {
    const byPlayer = new Map<
        number,
        {
            playerId: number;
            playerName: string;
            changes: Map<string, PlayerTrainingChangeItem>;
        }
    >();

    const apply = (list: readonly PlayerTrainingChange[] | null | undefined) => {
        for (const entry of list ?? []) {
            let bucket = byPlayer.get(entry.playerId);
            if (!bucket) {
                bucket = {
                    playerId: entry.playerId,
                    playerName: entry.playerName,
                    changes: new Map(),
                };
                byPlayer.set(entry.playerId, bucket);
            } else if (entry.playerName) {
                bucket.playerName = entry.playerName;
            }

            for (const change of entry.changes) {
                const prev = bucket.changes.get(change.field);
                if (!prev) {
                    if (change.oldValue !== change.newValue) {
                        bucket.changes.set(change.field, { ...change });
                    }
                    continue;
                }
                const merged: PlayerTrainingChangeItem = {
                    field: change.field,
                    oldValue: prev.oldValue,
                    newValue: change.newValue,
                };
                if (merged.oldValue === merged.newValue) {
                    bucket.changes.delete(change.field);
                } else {
                    bucket.changes.set(change.field, merged);
                }
            }
        }
    };

    apply(existing);
    apply(incoming);

    const result: PlayerTrainingChange[] = [];
    for (const bucket of byPlayer.values()) {
        if (bucket.changes.size === 0) continue;
        result.push({
            playerId: bucket.playerId,
            playerName: bucket.playerName,
            changes: Array.from(bucket.changes.values()),
        });
    }
    return result;
}

@Entity('training_update')
@Unique('UQ_training_update_team_season_week', ['teamId', 'season', 'week'])
@Index('IDX_training_update_team_id', ['teamId'])
export class TrainingUpdateEntity extends AbstractEntity {
    @PrimaryGeneratedColumn('increment', { type: 'bigint', primaryKeyConstraintName: 'PK_training_update_id' })
    id!: string;

    @Column({ name: 'team_id', type: 'int' })
    teamId!: number;

    @ManyToOne(() => TeamEntity)
    @JoinColumn({ name: 'team_id' })
    team?: TeamEntity;

    @Column({ type: 'integer' })
    season!: number;

    @Column({ type: 'integer' })
    week!: number;

@Column({ name: 'player_updates', type: 'jsonb', default: [] })
    playerUpdates!: PlayerTrainingChange[];

    // `createdAt` is deliberately NOT redeclared here. It used to carry a
    // plain `@Column({ name: 'created_at', … })`, which shadowed the
    // inherited `@CreateDateColumn` from `AbstractEntity` in two ways:
    //
    //   - under `useDefineForClassFields` (implied by an ES2022 target) the
    //     subclass field would be defined as `undefined` and clobber the
    //     base value until TypeORM's insert hooks filled it in — TS2612;
    //   - the redeclaration dropped `nullable: false`, so the entity
    //     metadata disagreed with the actual column, which
    //     `1700000000024-AddTrainingUpdate` created as
    //     `created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP`.
    //
    // Inheriting the base column makes the entity match the schema.
}
