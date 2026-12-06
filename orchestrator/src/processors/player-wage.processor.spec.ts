import { Job } from 'bullmq';
import { Repository } from 'typeorm';
import {
  calculatePlayerWageFromSkills,
  PlayerEntity,
  PlayerSkills,
  TeamEntity,
} from '@goalxi/database';
import { PlayerWageProcessor } from './player-wage.processor';
import { mockLogger } from '../test-utils/test-logger';

const SAMPLE_SKILLS: PlayerSkills = {
  physical: { pace: 11, strength: 9 },
  technical: { passing: 7, defending: 10, dribbling: 4, finishing: 6 },
  mental: { composure: 8, positioning: 12 },
  setPieces: { freeKicks: 6, penalties: 4 },
};

describe('PlayerWageProcessor', () => {
  const makeJob = (playerId: number) =>
    ({
      name: 'birthday-wage-update',
      data: { playerId },
    }) as unknown as Job<{ playerId: number }>;

  const createProcessor = (player: Partial<PlayerEntity> | null) => {
    const findOne = jest.fn().mockResolvedValue(player);
    const save = jest.fn().mockImplementation(async (p) => p);
    const processor = new PlayerWageProcessor(
      mockLogger as any,
      { findOne, save } as unknown as Repository<PlayerEntity>,
      {} as unknown as Repository<TeamEntity>,
    );
    return { processor, findOne, save };
  };

  it('applies fixed -10% wage discount on birthday for mother-club players', async () => {
    const player = {
      id: 1,
      name: 'Homegrown Star',
      teamId: 10,
      motherClubId: 10,
      isGoalkeeper: false,
      currentSkills: SAMPLE_SKILLS,
      currentWage: 2000,
      team: { id: 10, isBot: false },
    };
    const { processor, save } = createProcessor(player as any);

    await processor.process(makeJob(1));

    const expected = calculatePlayerWageFromSkills(SAMPLE_SKILLS, false, {
      isMotherClub: true,
    });
    expect(expected).toBe(11200);
    expect(player.currentWage).toBe(11200);
    expect(save).toHaveBeenCalledWith(player);
  });

  it('keeps standard skill wage unchanged for non-mother-club players', async () => {
    const player = {
      id: 2,
      name: 'Signed Star',
      teamId: 20,
      motherClubId: 10,
      isGoalkeeper: false,
      currentSkills: SAMPLE_SKILLS,
      currentWage: 2000,
      team: { id: 20, isBot: false },
    };
    const { processor, save } = createProcessor(player as any);

    await processor.process(makeJob(2));

    expect(player.currentWage).toBe(12500);
    expect(save).toHaveBeenCalledWith(player);
  });

  it('keeps standard skill wage unchanged for free agents', async () => {
    const player = {
      id: 3,
      name: 'Free Agent',
      teamId: null,
      motherClubId: 10,
      isGoalkeeper: false,
      currentSkills: SAMPLE_SKILLS,
      currentWage: 2000,
      team: null,
    };
    const { processor, save } = createProcessor(player as any);

    await processor.process(makeJob(3));

    expect(player.currentWage).toBe(12500);
    expect(save).toHaveBeenCalledWith(player);
  });
});
