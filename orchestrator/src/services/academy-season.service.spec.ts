jest.mock('@goalxi/database', () => {
  const actual = jest.requireActual('@goalxi/database');
  return {
    ...actual,
    currentSeasonWeek: jest.fn(),
    rollIntakeBoom: jest.fn(),
  };
});

import {
  TeamAcademyEntity,
  YouthPromiseEntity,
  currentSeasonWeek,
  rollIntakeBoom,
} from '@goalxi/database';
import { AcademySeasonService } from './academy-season.service';

const currentSeasonWeekMock = currentSeasonWeek as jest.Mock;
const rollIntakeBoomMock = rollIntakeBoom as jest.Mock;

function academyRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'academy-1',
    teamId: 'team-1',
    rating: 3,
    capacity: 16,
    ratingPoints: 300,
    seasonPromotions: 0,
    seasonStarterApps: 0,
    seasonYouthWins: 0,
    seasonBreaches: 0,
    seasonIntakeBonus: 0,
    lastRolledSeason: 0,
    ...overrides,
  };
}

function build(row: ReturnType<typeof academyRow>, promises: any[] = []) {
  const txAcademyRepo = {
    findOne: jest.fn().mockResolvedValue(row),
    save: jest.fn(async (value: any) => value),
  };
  const promiseRepo = { find: jest.fn().mockResolvedValue(promises), save: jest.fn(async (v: any) => v) };
  const academyRepo = {
    find: jest.fn().mockResolvedValue([row]),
    save: txAcademyRepo.save,
    manager: {
      transaction: jest.fn(async (cb: any) =>
        cb({
          getRepository: (target: any) =>
            target === YouthPromiseEntity ? promiseRepo : txAcademyRepo,
        }),
      ),
    },
  };
  const cronLock = {
    run: jest.fn(async (_name: string, handler: () => Promise<unknown>) => ({
      executed: true,
      result: await handler(),
    })),
  };
  const logger = { info: jest.fn(), warn: jest.fn(), error: jest.fn() };
  const service = new AcademySeasonService(logger as any, academyRepo as any, cronLock as any);
  return { service, academyRepo, txAcademyRepo, promiseRepo, cronLock };
}

describe('AcademySeasonService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    rollIntakeBoomMock.mockReturnValue(false);
  });

  it('does nothing outside the first week of a season', async () => {
    currentSeasonWeekMock.mockReturnValue({ season: 4, week: 3 });
    const { service, academyRepo } = build(academyRow());
    await service.rolloverSeason();
    expect(academyRepo.find).not.toHaveBeenCalled();
  });

  it('folds the season counters into rating points and resets them', async () => {
    currentSeasonWeekMock.mockReturnValue({ season: 4, week: 1 });
    const row = academyRow({
      ratingPoints: 300,
      seasonPromotions: 2,
      seasonStarterApps: 30,
      seasonYouthWins: 4,
      seasonBreaches: 2,
    });
    const { service } = build(row);
    await service.rolloverSeason();

    // 2*20 + 30 + 4*5 - 2*10 = 70 points, i.e. +0.7 stars.
    expect(row.ratingPoints).toBe(370);
    expect(row.rating).toBe(4);
    expect(row.capacity).toBe(18);
    expect(row.seasonPromotions).toBe(0);
    expect(row.seasonStarterApps).toBe(0);
    expect(row.seasonYouthWins).toBe(0);
    expect(row.seasonBreaches).toBe(0);
    expect(row.lastRolledSeason).toBe(4);
    expect(row.seasonIntakeBonus).toBe(0);
  });

  it('breaks promises that missed their target and counts them as breaches', async () => {
    currentSeasonWeekMock.mockReturnValue({ season: 4, week: 1 });
    const row = academyRow({ seasonStarterApps: 0 });
    const promise = {
      type: 'appearances',
      target: 10,
      progress: 3,
      status: 'open',
      resolvedWeek: null,
    };
    const { service, promiseRepo } = build(row, [promise]);
    await service.rolloverSeason();

    expect(promise.status).toBe('broken');
    expect(promise.resolvedWeek).toBe(1);
    expect(promiseRepo.save).toHaveBeenCalledTimes(1);
    // 0 points earned, one breach: 300 -> 290.
    expect(row.ratingPoints).toBe(290);
  });

  it('skips an academy already rolled for the season', async () => {
    currentSeasonWeekMock.mockReturnValue({ season: 4, week: 1 });
    const row = academyRow({ lastRolledSeason: 4, seasonPromotions: 9 });
    const { service, academyRepo, txAcademyRepo } = build(row);
    await service.rolloverSeason();
    expect(academyRepo.find).toHaveBeenCalledTimes(1);
    expect(txAcademyRepo.findOne).not.toHaveBeenCalled();
    expect(row.seasonPromotions).toBe(9);
  });

  it('rolls the bumper-intake flag at the season boundary', async () => {
    currentSeasonWeekMock.mockReturnValue({ season: 4, week: 1 });
    rollIntakeBoomMock.mockReturnValue(true);
    const row = academyRow();
    const { service } = build(row);
    await service.rolloverSeason();
    expect(row.seasonIntakeBonus).toBe(1);
  });
});
