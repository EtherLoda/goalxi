import { Test, TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import {
  MatchSnapshotCompactionSchedulerService,
  SNAPSHOT_COMPACTION_BATCH_SIZE,
  SNAPSHOT_COMPACTION_GRACE_MINUTES,
} from './match-snapshot-compaction.scheduler';
import { CronLockService } from '../common/cron-lock/cron-lock.service';
import { LOGGER_SERVICE_PROVIDER } from '../test-utils/test-logger';

describe('MatchSnapshotCompactionSchedulerService', () => {
  let service: MatchSnapshotCompactionSchedulerService;
  const manager = { query: jest.fn() };
  const dataSource = {
    query: jest.fn(),
    transaction: jest.fn(async (fn: (m: typeof manager) => unknown) =>
      fn(manager),
    ),
  };
  const cronLock = {
    run: jest.fn(async (_name: string, handler: () => Promise<unknown>) => ({
      executed: true,
      result: await handler(),
    })),
  };

  const ev = (id: string, typeName: string, minute: number) => ({
    id,
    typeName,
    minute,
    second: 0,
    clockSeconds: minute * 60,
    phase: 'FIRST_HALF',
    lane: null,
    isHome: null,
    teamId: null,
    playerId: null,
    relatedPlayerId: null,
    data: typeName === 'snapshot' ? { h: { gk: 70 } } : null,
    specialtyContributions: null,
    eventClassId: typeName === 'snapshot' ? 17 : 3,
    outcomeId: null,
    outcomeCode: null,
    eventScheduledTime: '2026-11-28T20:00:00.000',
    isRevealed: true,
    createdAt: '2026-11-28T19:00:00.000',
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        LOGGER_SERVICE_PROVIDER,
        MatchSnapshotCompactionSchedulerService,
        { provide: DataSource, useValue: dataSource },
        { provide: CronLockService, useValue: cronLock },
      ],
    }).compile();
    service = module.get(MatchSnapshotCompactionSchedulerService);
  });

  it('selects settled, finished matches past the grace period', async () => {
    dataSource.query.mockResolvedValueOnce([]);
    const now = new Date('2026-11-28T12:00:00Z');
    await service.compactFinishedMatches(now);

    const [sql, params] = dataSource.query.mock.calls[0];
    expect(sql).toMatch(/m\.status = 'completed'/);
    expect(sql).toMatch(/settled_at IS NOT NULL OR m\.is_youth = true/);
    expect(params[0]).toBe('snapshot');
    expect((params[1] as Date).getTime()).toBe(
      now.getTime() - SNAPSHOT_COMPACTION_GRACE_MINUTES * 60_000,
    );
    expect(params[2]).toBe(SNAPSHOT_COMPACTION_BATCH_SIZE);
    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  it('bundles snapshots with anchors and deletes exactly those rows', async () => {
    dataSource.query.mockResolvedValueOnce([{ matchId: 'm1' }]);
    manager.query
      .mockResolvedValueOnce([
        ev('k', 'kickoff', 0),
        ev('s0', 'snapshot', 0),
        ev('g', 'goal', 3),
        ev('s5', 'snapshot', 5),
      ])
      .mockResolvedValue([]);

    expect(await service.compactFinishedMatches()).toBe(1);

    const [selectSql, selectParams] = manager.query.mock.calls[0];
    expect(selectSql).toMatch(/ORDER BY phase, minute, second, ctid/);
    expect(selectSql).toMatch(/FOR UPDATE/);
    expect(selectParams).toEqual(['m1', 'snapshot']);

    const [insertSql, insertParams] = manager.query.mock.calls[1];
    expect(insertSql).toMatch(/INSERT INTO match_snapshot_bundle/);
    expect(insertSql).toMatch(/ON CONFLICT \(match_id\) DO UPDATE/);
    const bundle = JSON.parse(insertParams[1]);
    expect(insertParams[0]).toBe('m1');
    expect(insertParams[2]).toBe(2);
    expect(bundle.v).toBe(2);
    expect(bundle.items.map((i: { id: string; afterId: string }) => [i.id, i.afterId]))
      .toEqual([
        ['s0', 'k'],
        ['s5', 'g'],
      ]);
    expect(bundle.items[0]).not.toHaveProperty('lane');
    expect(bundle.items[0].data).toEqual({ h: { gk: 70 } });

    const [deleteSql, deleteParams] = manager.query.mock.calls[2];
    expect(deleteSql).toMatch(/DELETE FROM match_event/);
    expect(deleteParams).toEqual(['m1', 'snapshot', ['s0', 's5']]);
  });

  it('writes nothing when the match has no snapshot rows left', async () => {
    dataSource.query.mockResolvedValueOnce([{ matchId: 'm1' }]);
    manager.query.mockResolvedValueOnce([ev('k', 'kickoff', 0)]);

    expect(await service.compactFinishedMatches()).toBe(0);
    expect(manager.query).toHaveBeenCalledTimes(1);
  });

  it('keeps going when one match fails', async () => {
    dataSource.query.mockResolvedValueOnce([{ matchId: 'bad' }, { matchId: 'ok' }]);
    manager.query
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValueOnce([ev('s0', 'snapshot', 0)])
      .mockResolvedValue([]);

    expect(await service.compactFinishedMatches()).toBe(1);
    expect(dataSource.transaction).toHaveBeenCalledTimes(2);
  });
});
