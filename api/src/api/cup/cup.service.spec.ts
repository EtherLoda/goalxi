import {
  CupBracketSlotEntity,
  CupEntity,
  CupRoundEntity,
  TeamEntity,
} from '@goalxi/database';
import { NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { CupService } from './cup.service';

/**
 * Smoke spec for the cup API service. The interesting logic
 * lives in `findBracket` (slot pairing + team batch fetch),
 * so we focus the cases there. The other endpoints are
 * thin pass-throughs to the repository.
 */
describe('CupService', () => {
  let service: CupService;
  let cupRepo: { findOne: jest.Mock; createQueryBuilder: jest.Mock };
  let roundRepo: { find: jest.Mock };
  let slotRepo: { find: jest.Mock };
  let teamRepo: { find: jest.Mock };

  beforeEach(async () => {
    cupRepo = {
      findOne: jest.fn(),
      createQueryBuilder: jest.fn(() => ({
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        getMany: jest.fn().mockResolvedValue([]),
      })),
    };
    roundRepo = { find: jest.fn() };
    slotRepo = { find: jest.fn() };
    teamRepo = { find: jest.fn() };
    const module = await Test.createTestingModule({
      providers: [
        CupService,
        { provide: getRepositoryToken(CupEntity), useValue: cupRepo },
        { provide: getRepositoryToken(CupRoundEntity), useValue: roundRepo },
        {
          provide: getRepositoryToken(CupBracketSlotEntity),
          useValue: slotRepo,
        },
        { provide: getRepositoryToken(TeamEntity), useValue: teamRepo },
      ],
    }).compile();
    service = module.get(CupService);
  });

  describe('findOne', () => {
    it('throws NotFoundException when the cup is missing', async () => {
      cupRepo.findOne.mockResolvedValue(null);
      await expect(service.findOne(999)).rejects.toThrow(NotFoundException);
    });

    it('returns the cup when found', async () => {
      const cup = {
        id: 1,
        season: 1,
        type: 'NATIONAL',
        name: 'National Cup 1',
        status: 'in_progress',
        prizeCurrency: 'CNY',
        prizePool: '0',
        createdAt: new Date('2026-09-01T00:00:00Z'),
        updatedAt: new Date('2026-09-01T00:00:00Z'),
      } as CupEntity;
      cupRepo.findOne.mockResolvedValue(cup);
      const result = await service.findOne(1);
      expect(result.id).toBe(1);
      expect(result.season).toBe(1);
    });
  });

  describe('findBracket', () => {
    const buildCup = (): CupEntity =>
      ({
        id: 1,
        season: 1,
        type: 'NATIONAL',
        name: 'National Cup 1',
        status: 'in_progress',
        prizeCurrency: 'CNY',
        prizePool: '0',
        createdAt: new Date('2026-09-01T00:00:00Z'),
        updatedAt: new Date('2026-09-01T00:00:00Z'),
      }) as CupEntity;

    it('returns the cup + 0 rounds when the cup has no rounds yet', async () => {
      const cup = buildCup();
      cupRepo.findOne.mockResolvedValue(cup);
      roundRepo.find.mockResolvedValue([]);
      slotRepo.find.mockResolvedValue([]);

      const bracket = await service.findBracket(1);
      expect(bracket.cup.id).toBe(1);
      expect(bracket.rounds).toEqual([]);
    });

    it('pairs 2 slots into 1 match (non-bye case)', async () => {
      const cup = buildCup();
      const round = {
        id: 10,
        cupId: 1,
        roundNumber: 0,
        roundName: 'Pre-Qualifying',
        kind: 'qualifying',
        status: 'in_progress',
        scheduledAt: new Date('2026-09-16T06:00:00Z'),
        slotCount: 2,
      } as CupRoundEntity;
      const slots = [
        {
          id: 100,
          cupId: 1,
          roundId: 10,
          roundNumber: 0,
          slotIndex: 0,
          homeTeamId: 1001,
          awayTeamId: null,
          matchId: 501,
          winnerTeamId: null,
          isBye: false,
        } as CupBracketSlotEntity,
        {
          id: 101,
          cupId: 1,
          roundId: 10,
          roundNumber: 0,
          slotIndex: 1,
          homeTeamId: null,
          awayTeamId: 1002,
          matchId: 501,
          winnerTeamId: null,
          isBye: false,
        } as CupBracketSlotEntity,
      ];
      const teams = [
        { id: 1001, name: 'Team A' } as TeamEntity,
        { id: 1002, name: 'Team B' } as TeamEntity,
      ];
      cupRepo.findOne.mockResolvedValue(cup);
      roundRepo.find.mockResolvedValue([round]);
      slotRepo.find.mockResolvedValue(slots);
      teamRepo.find.mockResolvedValue(teams);

      const bracket = await service.findBracket(1);
      expect(bracket.rounds).toHaveLength(1);
      const matches = bracket.rounds[0].matches;
      expect(matches).toHaveLength(1);
      expect(matches[0].matchId).toBe(501);
      expect(matches[0].homeTeam?.id).toBe(1001);
      expect(matches[0].awayTeam?.id).toBe(1002);
    });

    it('skips the second-slot perspective of the same match', async () => {
      const cup = buildCup();
      const round = {
        id: 10,
        cupId: 1,
        roundNumber: 0,
        kind: 'qualifying',
        status: 'in_progress',
        scheduledAt: null,
        slotCount: 2,
      } as CupRoundEntity;
      const slots = [
        {
          id: 100,
          cupId: 1,
          roundId: 10,
          roundNumber: 0,
          slotIndex: 0,
          homeTeamId: 1,
          awayTeamId: null,
          matchId: 501,
          winnerTeamId: null,
          isBye: false,
        } as CupBracketSlotEntity,
        {
          id: 101,
          cupId: 1,
          roundId: 10,
          roundNumber: 0,
          slotIndex: 1,
          homeTeamId: null,
          awayTeamId: 2,
          matchId: 501,
          winnerTeamId: null,
          isBye: false,
        } as CupBracketSlotEntity,
        {
          id: 102,
          cupId: 1,
          roundId: 10,
          roundNumber: 0,
          slotIndex: 2,
          homeTeamId: 3,
          awayTeamId: null,
          matchId: 502,
          winnerTeamId: null,
          isBye: false,
        } as CupBracketSlotEntity,
        {
          id: 103,
          cupId: 1,
          roundId: 10,
          roundNumber: 0,
          slotIndex: 3,
          homeTeamId: null,
          awayTeamId: 4,
          matchId: 502,
          winnerTeamId: null,
          isBye: false,
        } as CupBracketSlotEntity,
      ];
      const teams = [
        { id: 1, name: 'TA' } as TeamEntity,
        { id: 2, name: 'TB' } as TeamEntity,
        { id: 3, name: 'TC' } as TeamEntity,
        { id: 4, name: 'TD' } as TeamEntity,
      ];
      cupRepo.findOne.mockResolvedValue(cup);
      roundRepo.find.mockResolvedValue([round]);
      slotRepo.find.mockResolvedValue(slots);
      teamRepo.find.mockResolvedValue(teams);

      const bracket = await service.findBracket(1);
      expect(bracket.rounds[0].matches).toHaveLength(2);
    });

    it('renders a bye as a single-slot match with isBye=true', async () => {
      const cup = buildCup();
      const round = {
        id: 10,
        cupId: 1,
        roundNumber: 0,
        kind: 'qualifying',
        status: 'in_progress',
        scheduledAt: null,
        slotCount: 1,
      } as CupRoundEntity;
      const slots = [
        {
          id: 100,
          cupId: 1,
          roundId: 10,
          roundNumber: 0,
          slotIndex: 0,
          homeTeamId: 99,
          awayTeamId: null,
          matchId: null,
          winnerTeamId: 99,
          isBye: true,
        } as CupBracketSlotEntity,
      ];
      const teams = [{ id: 99, name: 'Team X' } as TeamEntity];
      cupRepo.findOne.mockResolvedValue(cup);
      roundRepo.find.mockResolvedValue([round]);
      slotRepo.find.mockResolvedValue(slots);
      teamRepo.find.mockResolvedValue(teams);

      const bracket = await service.findBracket(1);
      const matches = bracket.rounds[0].matches;
      expect(matches).toHaveLength(1);
      expect(matches[0].isBye).toBe(true);
      expect(matches[0].homeTeam?.id).toBe(99);
      expect(matches[0].awayTeam).toBeNull();
      expect(matches[0].winnerTeamId).toBe(99);
    });
  });
});
