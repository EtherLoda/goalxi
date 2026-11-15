import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ConditionProcessor } from './condition.processor';
import { LOGGER_SERVICE_PROVIDER } from '../test-utils/test-logger';
import { PlayerEntity, TeamEntity, Uuid } from '@goalxi/database';

describe('ConditionProcessor', () => {
  let processor: ConditionProcessor;
  let teamRepo: jest.Mocked<Repository<TeamEntity>>;
  let playerRepo: jest.Mocked<Repository<PlayerEntity>>;

  const mockTeamRepo = { find: jest.fn() };
  const mockPlayerRepo = { update: jest.fn() };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ConditionProcessor,
        LOGGER_SERVICE_PROVIDER,
        { provide: getRepositoryToken(TeamEntity), useValue: mockTeamRepo },
        { provide: getRepositoryToken(PlayerEntity), useValue: mockPlayerRepo },
      ],
    }).compile();

    processor = module.get<ConditionProcessor>(ConditionProcessor);
    teamRepo = module.get(getRepositoryToken(TeamEntity));
    playerRepo = module.get(getRepositoryToken(PlayerEntity));

    jest.clearAllMocks();
    mockTeamRepo.find.mockResolvedValue([]);
    mockPlayerRepo.update.mockResolvedValue({ affected: 0 } as any);
  });

  it('resets matchMinutes for every team with one UPDATE per team', async () => {
    mockTeamRepo.find.mockResolvedValueOnce([
      { id: 'bot' as Uuid, isBot: true } as TeamEntity,
      { id: 'real' as Uuid, isBot: false } as TeamEntity,
    ]);
    mockPlayerRepo.update
      .mockResolvedValueOnce({ affected: 18 } as any)
      .mockResolvedValueOnce({ affected: 16 } as any);

    const result = await processor.process({ id: 'job-1' } as any);

    expect(mockPlayerRepo.update).toHaveBeenCalledTimes(2);
    expect(mockPlayerRepo.update).toHaveBeenNthCalledWith(
      1,
      { teamId: 'bot', matchMinutes: expect.anything() },
      { matchMinutes: 0 },
    );
    expect(mockPlayerRepo.update).toHaveBeenNthCalledWith(
      2,
      { teamId: 'real', matchMinutes: expect.anything() },
      { matchMinutes: 0 },
    );
    expect(result).toMatchObject({
      teamsProcessed: 2,
      playersProcessed: 34,
    });
  });

  it('does not touch form or stamina — it only closes the minutes window', async () => {
    mockTeamRepo.find.mockResolvedValueOnce([
      { id: 'real' as Uuid, isBot: false } as TeamEntity,
    ]);
    mockPlayerRepo.update.mockResolvedValueOnce({ affected: 20 } as any);

    await processor.process({ id: 'job-2' } as any);

    const updatePayload = mockPlayerRepo.update.mock.calls[0][1];
    expect(updatePayload).toEqual({ matchMinutes: 0 });
  });

  it('returns zero for an empty world', async () => {
    const result = await processor.process({ id: 'job-3' } as any);

    expect(mockPlayerRepo.update).not.toHaveBeenCalled();
    expect(result).toMatchObject({ teamsProcessed: 0, playersProcessed: 0 });
  });

  it('surfaces a database failure so BullMQ can retry the job', async () => {
    mockTeamRepo.find.mockResolvedValueOnce([
      { id: 'A' as Uuid, isBot: false } as TeamEntity,
    ]);
    mockPlayerRepo.update.mockRejectedValueOnce(
      new Error('simulated DB failure'),
    );

    await expect(processor.process({ id: 'job-4' } as any)).rejects.toThrow(
      /simulated DB failure/,
    );
  });
});
