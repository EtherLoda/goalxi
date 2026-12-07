import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PromotionRelegationService } from './promotion-relegation.service';
import {
  LeagueEntity,
  LeagueStandingEntity,
  TeamEntity,
  SeasonResultEntity,
  FanEntity,
} from '@goalxi/database';
import { LOGGER_SERVICE_PROVIDER } from '../test-utils/test-logger';

describe('PromotionRelegationService', () => {
  let service: PromotionRelegationService;
  let leagueRepository: jest.Mocked<Repository<LeagueEntity>>;
  let standingRepository: jest.Mocked<Repository<LeagueStandingEntity>>;
  let teamRepository: jest.Mocked<Repository<TeamEntity>>;
  let seasonResultRepository: jest.Mocked<Repository<SeasonResultEntity>>;
  let fanRepository: jest.Mocked<Repository<FanEntity>>;

  const mockLeagueRepository = {
    find: jest.fn(),
    findOne: jest.fn(),
  };

  const mockStandingRepository = {
    find: jest.fn(),
    findOne: jest.fn(),
  };

  const mockTeamRepository = {
    findOne: jest.fn(),
    save: jest.fn(),
  };

  const mockSeasonResultRepository = {
    findOne: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
  };

  const mockFanRepository = {
    findOne: jest.fn(),
    save: jest.fn(),
  };

  const TIER1_LEAGUE: Partial<LeagueEntity> = {
    id: 1,
    name: 'Tier 1 League',
    tier: 1,
    tierDivision: 1,
    maxTeams: 16,
    promotionSlots: 1,
    playoffSlots: 4,
    relegationSlots: 4,
  };

  const TIER2_LEAGUE_L1: Partial<LeagueEntity> = {
    id: 2,
    name: 'Tier 2 League L1',
    tier: 2,
    tierDivision: 1,
    maxTeams: 16,
    promotionSlots: 1,
    playoffSlots: 4,
    relegationSlots: 4,
  };

  const TIER2_LEAGUE_L2: Partial<LeagueEntity> = {
    id: 3,
    name: 'Tier 2 League L2',
    tier: 2,
    tierDivision: 2,
    maxTeams: 16,
    promotionSlots: 1,
    playoffSlots: 4,
    relegationSlots: 4,
  };

  const TIER3_LEAGUE: Partial<LeagueEntity> = {
    id: 4,
    name: 'Tier 3 League',
    tier: 3,
    tierDivision: 1,
    maxTeams: 16,
    promotionSlots: 1,
    playoffSlots: 4,
    relegationSlots: 4,
  };

  const createMockTeam = (id: number, name: string): Partial<TeamEntity> => ({
    id,
    name,
    leagueId: 999,
  });

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PromotionRelegationService,
        LOGGER_SERVICE_PROVIDER,
        {
          provide: getRepositoryToken(LeagueEntity),
          useValue: mockLeagueRepository,
        },
        {
          provide: getRepositoryToken(LeagueStandingEntity),
          useValue: mockStandingRepository,
        },
        {
          provide: getRepositoryToken(TeamEntity),
          useValue: mockTeamRepository,
        },
        {
          provide: getRepositoryToken(SeasonResultEntity),
          useValue: mockSeasonResultRepository,
        },
        {
          provide: getRepositoryToken(FanEntity),
          useValue: mockFanRepository,
        },
      ],
    }).compile();

    service = module.get<PromotionRelegationService>(
      PromotionRelegationService,
    );
    leagueRepository = module.get(getRepositoryToken(LeagueEntity));
    standingRepository = module.get(getRepositoryToken(LeagueStandingEntity));
    teamRepository = module.get(getRepositoryToken(TeamEntity));
    seasonResultRepository = module.get(getRepositoryToken(SeasonResultEntity));
    fanRepository = module.get(getRepositoryToken(FanEntity));

    // Reset all mocks
    jest.clearAllMocks();

    // Default: no fan row exists. swapTeamLeague should treat that
    // as "skip reward" — same as production. Individual tests that
    // want to exercise the reward path override this.
    mockFanRepository.findOne.mockResolvedValue(null);
  });

  describe('processAllTiers', () => {
    it('should process leagues from highest to lowest tier', async () => {
      // Setup: Two tier leagues (L1 has child L2_L1, L2_L1 has no children)
      mockLeagueRepository.find
        .mockResolvedValueOnce([
          TIER1_LEAGUE as LeagueEntity,
          TIER2_LEAGUE_L1 as LeagueEntity,
        ])
        // Children of TIER1_LEAGUE
        .mockResolvedValueOnce([TIER2_LEAGUE_L1 as LeagueEntity])
        // Children of TIER2_LEAGUE_L1 (bottom tier in this fixture)
        .mockResolvedValueOnce([]);

      // T1 standings: positions 13-16 (relegate)
      const t1Standing13 = {
        teamId: 13,
        position: 13,
        team: createMockTeam(13, 'T1 13th'),
      };
      mockStandingRepository.find.mockResolvedValueOnce([t1Standing13] as any);
      mockStandingRepository.findOne.mockResolvedValueOnce({
        teamId: 201,
        position: 1,
        team: createMockTeam(201, 'T2 Champion'),
      } as any);

      mockTeamRepository.findOne
        .mockResolvedValueOnce({ ...createMockTeam(13, 'T1 13th'), leagueId: 1 } as TeamEntity)
        .mockResolvedValueOnce({ ...createMockTeam(201, 'T2 Champion'), leagueId: 2 } as TeamEntity);
      mockTeamRepository.save.mockResolvedValue({} as TeamEntity);
      mockSeasonResultRepository.findOne.mockResolvedValue(null);
      mockSeasonResultRepository.create.mockReturnValue(
        {} as SeasonResultEntity,
      );
      mockSeasonResultRepository.save.mockResolvedValue(
        {} as SeasonResultEntity,
      );

      await service.processAllTiers(1);

      // Verify child champion lookup explicitly loads the `team` relation!
      expect(mockStandingRepository.findOne).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { leagueId: TIER2_LEAGUE_L1.id, season: 1, position: 1 },
          relations: ['team'],
        }),
      );
      // Both teams swapped once (no double swap from upward pass)
      expect(mockTeamRepository.save).toHaveBeenCalledTimes(2);
    });
  });

  describe('swapTeamLeague', () => {
    it('REGRESSION: a second call is a no-op (a swap is not commutative)', async () => {
      // `processAllTiers` — the direct path's only caller — has no
      // idempotency latch (unlike the playoff path's
      // `match.playoff_swapped_at`). It reads `standing.position`, which
      // the swap never mutates, so a second run re-reads identical
      // positions and re-executes identical swaps.
      //
      // That is reachable: `SeasonTransitionService
      // .checkAndProcessSeasonStart` logs-and-rethrows, so a failure in a
      // later step (e.g. schedule generation hitting a league that
      // drifted to an odd team count) makes the next tick re-run
      // promotions — and UN-SWAP every pair, returning each team to the
      // league it was trying to leave.
      //
      // Idempotency comes from current membership rather than a marker
      // column: a leg whose team already sits in its target league is
      // skipped, so on a re-run BOTH legs no-op.
      const upperTeam = {
        ...createMockTeam(101, 'Upper Team'),
        leagueId: 1,
      } as TeamEntity;
      const lowerTeam = {
        ...createMockTeam(102, 'Lower Team'),
        leagueId: 2,
      } as TeamEntity;

      mockTeamRepository.findOne
        .mockResolvedValueOnce(upperTeam)
        .mockResolvedValueOnce(lowerTeam)
        // Second call: the rows now read back post-swap.
        .mockResolvedValueOnce({
          ...upperTeam,
          leagueId: 2,
        } as TeamEntity)
        .mockResolvedValueOnce({
          ...lowerTeam,
          leagueId: 1,
        } as TeamEntity);
      mockTeamRepository.save.mockResolvedValue({} as TeamEntity);
      const fanSpy = jest
        .spyOn(
          service as unknown as {
            applyFanRewardForTierChange: (
              id: string,
              dir: string,
            ) => Promise<void>;
          },
          'applyFanRewardForTierChange',
        )
        .mockResolvedValue(undefined);

      await service.swapTeamLeague(
        101,
        102,
        1,
        2,
      );
      expect(mockTeamRepository.save).toHaveBeenCalledTimes(2);

      // Re-run: both teams are already in their target leagues.
      mockTeamRepository.save.mockClear();
      await service.swapTeamLeague(
        101,
        102,
        1,
        2,
      );

      expect(mockTeamRepository.save).not.toHaveBeenCalled();
      // The tier-change fan reward is not paid again either.
      expect(fanSpy).toHaveBeenCalledTimes(2);
    });

    it('should swap leagueIds when lowerTeamId is provided', async () => {
      const upperTeam = createMockTeam(
        101,
        'Upper Team',
      ) as TeamEntity;
      const lowerTeam = createMockTeam(
        102,
        'Lower Team',
      ) as TeamEntity;

      mockTeamRepository.findOne
        .mockResolvedValueOnce(upperTeam)
        .mockResolvedValueOnce(lowerTeam);
      mockTeamRepository.save.mockResolvedValue({} as TeamEntity);

      await service.swapTeamLeague(
        101,
        102,
        1,
        2,
      );

      // Upper team should move to lower league
      expect(mockTeamRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 101,
          leagueId: 2,
        }),
      );

      // Lower team should move to upper league
      expect(mockTeamRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 102,
          leagueId: 1,
        }),
      );
    });

    it('should only update upper team when lowerTeamId is null', async () => {
      const upperTeam = createMockTeam(
        101,
        'Upper Team',
      ) as TeamEntity;

      mockTeamRepository.findOne.mockResolvedValue(upperTeam);
      mockTeamRepository.save.mockResolvedValue({} as TeamEntity);

      await service.swapTeamLeague(
        101,
        null,
        1,
        2,
      );

      // Should only be called once (for upper team)
      expect(mockTeamRepository.save).toHaveBeenCalledTimes(1);
      expect(mockTeamRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 101,
          leagueId: 2,
        }),
      );
    });

    it('applies the relegation reward to the upper team when it has a FanEntity', async () => {
      // The `upperTeamId` argument is the *relegated* team (moves to
      // the lower league). The fan reward path should fire for them.
      const upperTeam = createMockTeam(
        201,
        'Relegated FC',
      ) as TeamEntity;
      const fan = {
        teamId: 201,
        totalFans: 10_000,
        fanEmotion: 50,
        recentForm: 'WWDLL',
      } as FanEntity;

      mockTeamRepository.findOne.mockResolvedValue(upperTeam);
      mockTeamRepository.save.mockResolvedValue({} as TeamEntity);
      mockFanRepository.findOne.mockResolvedValue(fan);
      mockFanRepository.save.mockResolvedValue(fan);

      await service.swapTeamLeague(
        201,
        null,
        1,
        2,
      );

      // Relegation: -10% fans, emotion reset to neutral (50), recentForm cleared.
      expect(fan.totalFans).toBe(9_000);
      expect(fan.fanEmotion).toBe(50);
      expect(fan.seasonExpectation).toBe(4);
      expect(fan.recentForm).toBe('');
      expect(mockFanRepository.save).toHaveBeenCalledWith(fan);
    });

    it('applies the promotion reward to the lower team when both teams swap', async () => {
      // The `lowerTeamId` argument is the *promoted* team (moves to
      // the upper league). The fan reward path should fire for them
      // while the upper team gets the relegation reward.
      const upperTeam = createMockTeam(
        201,
        'Relegated FC',
      ) as TeamEntity;
      const lowerTeam = createMockTeam(
        202,
        'Promoted FC',
      ) as TeamEntity;
      const upperFan = {
        teamId: 201,
        totalFans: 20_000,
        fanEmotion: 80,
        recentForm: 'LLDLW',
      } as FanEntity;
      const lowerFan = {
        teamId: 202,
        totalFans: 5_000,
        fanEmotion: 60,
        recentForm: 'WWWWW',
      } as FanEntity;

      mockTeamRepository.findOne
        .mockResolvedValueOnce(upperTeam)
        .mockResolvedValueOnce(lowerTeam);
      mockTeamRepository.save.mockResolvedValue({} as TeamEntity);
      mockFanRepository.findOne
        .mockResolvedValueOnce(upperFan)
        .mockResolvedValueOnce(lowerFan);
      mockFanRepository.save.mockResolvedValue({} as FanEntity);

      await service.swapTeamLeague(
        201,
        202,
        1,
        2,
      );

      // Relegated team: -10% / reset to 50 / E4 / cleared
      expect(upperFan.totalFans).toBe(18_000);
      expect(upperFan.fanEmotion).toBe(50);
      expect(upperFan.seasonExpectation).toBe(4);
      // Promoted team: +10% / reset to 50 / E2 / cleared
      expect(lowerFan.totalFans).toBe(5_500);
      expect(lowerFan.fanEmotion).toBe(50);
      expect(lowerFan.seasonExpectation).toBe(2);
      expect(upperFan.recentForm).toBe('');
      expect(lowerFan.recentForm).toBe('');

      // Both fan rows are persisted.
      expect(mockFanRepository.save).toHaveBeenCalledTimes(2);
    });

    it('skips the fan reward when the team has no FanEntity row (no throw, no log noise beyond debug)', async () => {
      // The default `mockFanRepository.findOne.mockResolvedValue(null)`
      // in beforeEach already covers this — we just assert the team
      // save still happens and the fan repo is left alone.
      const upperTeam = createMockTeam(
        201,
        'Relegated FC',
      ) as TeamEntity;

      mockTeamRepository.findOne.mockResolvedValue(upperTeam);
      mockTeamRepository.save.mockResolvedValue({} as TeamEntity);

      await service.swapTeamLeague(
        201,
        null,
        1,
        2,
      );

      // Team save happened.
      expect(mockTeamRepository.save).toHaveBeenCalledTimes(1);
      // Fan save was NOT attempted (findOne returned null).
      expect(mockFanRepository.save).not.toHaveBeenCalled();
    });
  });

  describe('processLeaguePromotions', () => {
    it('REGRESSION: swaps upper #13..#16 with each child league #1 (loading team relation) via parentLeagueId only', async () => {
      const t1Standings = [
        { teamId: 13, position: 13, team: createMockTeam(13, 'T1 13th') },
        { teamId: 14, position: 14, team: createMockTeam(14, 'T1 14th') },
      ];
      mockLeagueRepository.find.mockResolvedValueOnce([
        TIER2_LEAGUE_L1 as LeagueEntity,
        TIER2_LEAGUE_L2 as LeagueEntity,
      ]);
      mockStandingRepository.find.mockResolvedValueOnce(t1Standings as any);

      mockStandingRepository.findOne
        .mockResolvedValueOnce({
          teamId: 201,
          position: 1,
          team: createMockTeam(201, 'L2-D1 Champ'),
        } as any)
        .mockResolvedValueOnce({
          teamId: 202,
          position: 1,
          team: createMockTeam(202, 'L2-D2 Champ'),
        } as any);

      mockTeamRepository.findOne
        .mockResolvedValueOnce({ ...createMockTeam(13, 'T1 13th'), leagueId: 1 })
        .mockResolvedValueOnce({ ...createMockTeam(201, 'L2-D1 Champ'), leagueId: 2 })
        .mockResolvedValueOnce({ ...createMockTeam(14, 'T1 14th'), leagueId: 1 })
        .mockResolvedValueOnce({ ...createMockTeam(202, 'L2-D2 Champ'), leagueId: 3 });
      mockTeamRepository.save.mockResolvedValue({} as TeamEntity);
      mockSeasonResultRepository.findOne.mockResolvedValue(null);
      mockSeasonResultRepository.create.mockImplementation((x) => x as SeasonResultEntity);
      mockSeasonResultRepository.save.mockResolvedValue({} as SeasonResultEntity);

      await service.processLeaguePromotions(TIER1_LEAGUE as LeagueEntity, 1);

      // Must NOT query getUpperLeague
      expect(mockLeagueRepository.findOne).not.toHaveBeenCalled();
      // Both child champion lookups pass `relations: ['team']`
      expect(mockStandingRepository.findOne).toHaveBeenNthCalledWith(1, {
        where: { leagueId: 2, season: 1, position: 1 },
        relations: ['team'],
      });
      expect(mockStandingRepository.findOne).toHaveBeenNthCalledWith(2, {
        where: { leagueId: 3, season: 1, position: 1 },
        relations: ['team'],
      });
      // All 4 teams moved to their exact destinations
      expect(mockTeamRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({ id: 13, leagueId: 2 }),
      );
      expect(mockTeamRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({ id: 201, leagueId: 1 }),
      );
      expect(mockTeamRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({ id: 14, leagueId: 3 }),
      );
      expect(mockTeamRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({ id: 202, leagueId: 1 }),
      );
    });

    it('is a no-op for bottom-tier leagues (no child leagues)', async () => {
      mockLeagueRepository.find.mockResolvedValueOnce([]);

      await service.processLeaguePromotions(TIER3_LEAGUE as LeagueEntity, 1);

      expect(mockStandingRepository.find).not.toHaveBeenCalled();
      expect(mockTeamRepository.save).not.toHaveBeenCalled();
    });

    it('should skip if no standings found for a parent league', async () => {
      mockLeagueRepository.find.mockResolvedValueOnce([
        TIER2_LEAGUE_L1 as LeagueEntity,
      ]);
      mockStandingRepository.find.mockResolvedValueOnce([]);

      await service.processLeaguePromotions(TIER1_LEAGUE as LeagueEntity, 1);

      expect(mockTeamRepository.save).not.toHaveBeenCalled();
    });
  });

  describe('processPlayoffResultsAndExecuteSwaps', () => {
    it('should not swap when the upper team won (stays in upper league)', async () => {
      const upperTeam = createMockTeam(101, 'Upper') as TeamEntity;
      const lowerTeam = createMockTeam(102, 'Lower') as TeamEntity;
      const upperLeague = {
        id: 1,
        name: 'Upper League',
      } as LeagueEntity;
      const lowerLeague = {
        id: 2,
        name: 'Lower League',
      } as LeagueEntity;

      await service.processPlayoffResultsAndExecuteSwaps([
        {
          upperTeam,
          lowerTeam,
          upperLeague,
          lowerLeague,
          upperWon: true,
        },
      ]);

      // The only way to keep the upper team in the upper league
      // when the playoff says "swap" is to do nothing. So no save,
      // no log noise beyond the stay-in-place info.
      expect(mockTeamRepository.save).not.toHaveBeenCalled();
      expect(mockTeamRepository.findOne).not.toHaveBeenCalled();
    });

    it('should swap leagueIds when the lower team won the playoff', async () => {
      const upperTeam = createMockTeam(101, 'Upper FC') as TeamEntity;
      const lowerTeam = createMockTeam(102, 'Lower FC') as TeamEntity;
      const upperLeague = {
        id: 1,
        name: 'Premier',
      } as LeagueEntity;
      const lowerLeague = {
        id: 2,
        name: 'Championship',
      } as LeagueEntity;

      mockTeamRepository.findOne
        .mockResolvedValueOnce({ ...upperTeam } as TeamEntity)
        .mockResolvedValueOnce({ ...lowerTeam } as TeamEntity);
      mockTeamRepository.save.mockResolvedValue({} as TeamEntity);

      await service.processPlayoffResultsAndExecuteSwaps([
        {
          upperTeam,
          lowerTeam,
          upperLeague,
          lowerLeague,
          upperWon: false,
        },
      ]);

      // Upper team is relegated to the lower league.
      expect(mockTeamRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 101,
          leagueId: 2,
        }),
      );
      // Lower team is promoted to the upper league.
      expect(mockTeamRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 102,
          leagueId: 1,
        }),
      );
    });

    it('should handle a mix of won and lost playoffs in one batch', async () => {
      const upperA = createMockTeam(501, 'A Upper') as TeamEntity;
      const lowerA = createMockTeam(502, 'A Lower') as TeamEntity;
      const upperB = createMockTeam(503, 'B Upper') as TeamEntity;
      const lowerB = createMockTeam(504, 'B Lower') as TeamEntity;
      const leagueA = { id: 1, name: 'L1' } as LeagueEntity;
      const leagueB = { id: 2, name: 'L2' } as LeagueEntity;

      // Only the "lower wins" playoff needs team fetches.
      mockTeamRepository.findOne
        .mockResolvedValueOnce({ ...upperB } as TeamEntity)
        .mockResolvedValueOnce({ ...lowerB } as TeamEntity);
      mockTeamRepository.save.mockResolvedValue({} as TeamEntity);

      await service.processPlayoffResultsAndExecuteSwaps([
        // A: upper wins → no swap
        {
          upperTeam: upperA,
          lowerTeam: lowerA,
          upperLeague: leagueA,
          lowerLeague: leagueB,
          upperWon: true,
        },
        // B: lower wins → swap
        {
          upperTeam: upperB,
          lowerTeam: lowerB,
          upperLeague: leagueA,
          lowerLeague: leagueB,
          upperWon: false,
        },
      ]);

      // Exactly the swap-pair was saved (2 saves).
      const saved = mockTeamRepository.save.mock.calls.map((c) => c[0]);
      const savedIds = saved.map((s: TeamEntity) => s.id);
      expect(savedIds).toEqual(expect.arrayContaining([503, 504]));
      expect(savedIds).not.toContain(501);
      expect(savedIds).not.toContain(502);
    });

    it('should be a no-op for an empty playoff list', async () => {
      await service.processPlayoffResultsAndExecuteSwaps([]);

      expect(mockTeamRepository.save).not.toHaveBeenCalled();
      expect(mockTeamRepository.findOne).not.toHaveBeenCalled();
    });
  });
});
