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
    seasonIntakeBonus: 0,
    lastRolledSeason: 0,
    ...overrides,
  };
}

function build(row: ReturnType<typeof academyRow>) {
  const txAcademyRepo = {
    findOne: jest.fn().mockResolvedValue(row),
    save: jest.fn(async (value: any) => value),
  };
  const academyRepo = {
    find: jest.fn().mockResolvedValue([row]),
    save: txAcademyRepo.save,
    manager: {
      transaction: jest.fn(async (cb: any) =>
        cb({
          getRepository: () => txAcademyRepo,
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
  return { service, academyRepo, txAcademyRepo, cronLock };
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

  it('resets the season counters but leaves the rating alone', async () => {
    currentSeasonWeekMock.mockReturnValue({ season: 4, week: 1 });
    const row = academyRow({
      ratingPoints: 300,
      seasonPromotions: 2,
      seasonStarterApps: 30,
      seasonYouthWins: 4,
    });
    const { service } = build(row);
    await service.rolloverSeason();

    // The rating moves weekly now; the rollover must not touch it.
    expect(row.ratingPoints).toBe(300);
    expect(row.rating).toBe(3);
    expect(row.capacity).toBe(16);
    expect(row.seasonPromotions).toBe(0);
    expect(row.seasonStarterApps).toBe(0);
    expect(row.seasonYouthWins).toBe(0);
    expect(row.lastRolledSeason).toBe(4);
    expect(row.seasonIntakeBonus).toBe(0);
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
