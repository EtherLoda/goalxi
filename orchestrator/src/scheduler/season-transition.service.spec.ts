import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { SeasonTransitionService } from './season-transition.service';
import { PromotionRelegationService } from './promotion-relegation.service';
import { PlayoffService } from './playoff.service';
import { SeasonSchedulerService } from './season-scheduler.service';
import { LeagueStandingService } from './league-standing.service';
import { SeasonArchiveService } from '../services/season-archive.service';
import { FinanceSeasonSummaryService } from '../services/finance-season-summary.service';
import { LOGGER_SERVICE_PROVIDER } from '../test-utils/test-logger';
import {
  GAME_SETTINGS,
  MatchEntity,
  MatchStatus,
  MatchType,
  TeamEntity,
  LeagueEntity,
} from '@goalxi/database';
import { cronLockPassThrough } from '../test-utils/cron-lock-mock';

/** Last week of the regular season; the one the playoff trigger waits on. */
const PLAYOFF_TRIGGER_WEEK = GAME_SETTINGS.SEASON_LENGTH_WEEKS - 1;
/** The week the playoffs themselves are stamped with. */
const SEASON_LAST_WEEK = GAME_SETTINGS.SEASON_LENGTH_WEEKS;

describe('SeasonTransitionService', () => {
  let service: SeasonTransitionService;
  let matchRepository: jest.Mocked<Repository<MatchEntity>>;
  let promotionService: jest.Mocked<PromotionRelegationService>;
  let playoffService: jest.Mocked<PlayoffService>;
  let seasonSchedulerService: jest.Mocked<SeasonSchedulerService>;
  let leagueStandingService: jest.Mocked<LeagueStandingService>;
  let seasonArchiveService: jest.Mocked<SeasonArchiveService>;

  // Pin both `now` and `gameStart` to a known pair so the
  // shared `currentSeasonWeek(now, gameStart)` helper produces
  // a deterministic (season, week). Tests cover:
  //   gameStart 2025-01-01 00:00 UTC, 1 game-week = 7 real-days,
  //   week is 1-indexed.
  //
  // Instants are built by `atWeek(season, week)` from
  // `SEASON_LENGTH_WEEKS` rather than hardcoded. The previous version
  // spelled out calendar dates (2025-04-09 for "week 15", 2025-04-23 for
  // "week 1 of season 2") that were only valid while a season was 16
  // weeks; changing the season length moved every one of them to a
  // different week and broke the suite for reasons unrelated to the
  // gates under test.
  const GAME_START_ISO = '2025-01-01T00:00:00.000Z';

  // UTC noon on the test day — any time within the same
  // date works because `currentSeasonWeek` only cares about
  // the date delta.
  /**
   * UTC noon on the first day of a given (season, week), derived from
   * the game anchor and `SEASON_LENGTH_WEEKS`.
   *
   * This replaced an `atDay('2025-04-09')`-style helper keyed on literal
   * calendar dates that were only correct while a season was 16 weeks.
   * When the season length changed, every one of those instants silently
   * resolved to a different week and the suite failed for reasons that had
   * nothing to do with the gates under test. Deriving the instant keeps
   * these tests about the gates rather than about the calendar.
   */
  const atWeek = (season: number, week: number): Date => {
    const weeksElapsed =
      (season - 1) * GAME_SETTINGS.SEASON_LENGTH_WEEKS + (week - 1);
    return new Date(
      new Date(GAME_START_ISO).getTime() +
        weeksElapsed * 7 * 24 * 60 * 60 * 1000,
    );
  };

  /**
   * A specific weekday inside a given (season, week).
   *
   * `jsDay` uses `Date.getUTCDay()` convention: 0 = Sunday … 6 = Saturday.
   * The swap cron fires on the SUNDAY of the playoff week while the season
   * number still refers to the season that just finished, so pinning it
   * with `atWeek` alone (which lands on the Monday) would test the wrong
   * day.
   */
  const atWeekday = (season: number, week: number, jsDay: number): Date => {
    const monday = atWeek(season, week);
    return new Date(monday.getTime() + ((jsDay + 6) % 7) * 86_400_000);
  };

  /** Sunday of the playoff week — when `processPlayoffResultsAndSwap` runs. */
  const atSwapTime = (season: number) => atWeekday(season, SEASON_LAST_WEEK, 0);

  const pinClockTo = (gameStart: Date, now: Date) => {
    jest.useFakeTimers().setSystemTime(now);
    (service as { gameStart: Date }).gameStart = gameStart;
  };

  const mockMatchRepository = {
    find: jest.fn(),
    findOne: jest.fn(),
    count: jest.fn(),
    update: jest.fn(),
    manager: {
      getRepository: jest.fn().mockReturnValue({
        findOne: jest
          .fn()
          .mockResolvedValue({ id: 11, name: 'Lower League' }),
      }),
    },
  };

  const mockPromotionService = {
    processAllTiers: jest.fn(),
    swapTeamLeague: jest.fn(),
  };

  const mockPlayoffService = {
    generateAllPlayoffMatches: jest.fn(),
  };

  const mockSeasonSchedulerService = {
    generateNextSeasonSchedule: jest.fn(),
  };

  const mockLeagueStandingService = {
    archiveSeasonFinalStandings: jest.fn(),
    initNewSeasonStandings: jest.fn(),
  };

  const mockFinanceSeasonSummaryService = {
    generateForCompletedSeasons: jest.fn().mockResolvedValue(0),
  };

  const mockSeasonArchiveService = {
    archiveSeason: jest.fn().mockResolvedValue({
      season: 1,
      seasonResultCount: 0,
      playerStatsCount: 0,
      transactionCount: 0,
      playerEventCount: 0,
    }),
  };

  const createMockMatch = (
    overrides?: Partial<MatchEntity>,
  ): Partial<MatchEntity> => ({
    id: 100,
    homeTeamId: 1,
    awayTeamId: 2,
    leagueId: 10,
    season: 1,
    week: PLAYOFF_TRIGGER_WEEK,
    scheduledAt: new Date(),
    status: MatchStatus.COMPLETED,
    type: MatchType.LEAGUE,
    homeScore: 2,
    awayScore: 1,
    homeTeam: { id: 1, name: 'Home Team' } as TeamEntity,
    awayTeam: { id: 2, name: 'Away Team' } as TeamEntity,
    league: { id: 10, name: 'Test League' } as LeagueEntity,
    lowerLeagueId: 11,
    ...overrides,
  });

  beforeEach(async () => {
    // Default: no env var, service will compute `now` as gameStart
    // for the constructor call. Tests override per-case via pinClockTo.
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        cronLockPassThrough,
        SeasonTransitionService,
        LOGGER_SERVICE_PROVIDER,
        {
          provide: getRepositoryToken(MatchEntity),
          useValue: mockMatchRepository,
        },
        {
          provide: PromotionRelegationService,
          useValue: mockPromotionService,
        },
        {
          provide: PlayoffService,
          useValue: mockPlayoffService,
        },
        {
          provide: SeasonSchedulerService,
          useValue: mockSeasonSchedulerService,
        },
        {
          provide: LeagueStandingService,
          useValue: mockLeagueStandingService,
        },
        {
          provide: SeasonArchiveService,
          useValue: mockSeasonArchiveService,
        },
        {
          provide: FinanceSeasonSummaryService,
          useValue: mockFinanceSeasonSummaryService,
        },
      ],
    }).compile();

    service = module.get<SeasonTransitionService>(SeasonTransitionService);
    matchRepository = module.get(getRepositoryToken(MatchEntity));
    promotionService = module.get(PromotionRelegationService);
    playoffService = module.get(PlayoffService);
    seasonSchedulerService = module.get(SeasonSchedulerService);
    leagueStandingService = module.get(LeagueStandingService);
    seasonArchiveService = module.get(SeasonArchiveService);

    jest.clearAllMocks();
    // `clearAllMocks` resets calls but NOT the `mockResolvedValueOnce`
    // queue, so once-values set by one test leak into the next. Tests
    // below use once-chains heavily on `count` and `find`; reset them
    // explicitly and re-seed sane defaults.
    mockMatchRepository.count.mockReset();
    mockMatchRepository.count.mockResolvedValue(0);
    mockMatchRepository.find.mockReset();
    mockMatchRepository.find.mockResolvedValue([]);
    // Default: every matchRepository.update succeeds. Tests that
    // want to assert on the "stamped the latch" path override per-call.
    mockMatchRepository.update.mockResolvedValue({
      affected: 1,
      raw: [],
      generatedMaps: [],
    });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  describe('checkAndGeneratePlayoffs', () => {
    it('should not trigger playoffs when not in the final week', async () => {
      // 2025-01-29 is week 5 of season 1
      pinClockTo(new Date(GAME_START_ISO), atWeek(1, 5));

      await service.checkAndGeneratePlayoffs();

      expect(
        mockPlayoffService.generateAllPlayoffMatches,
      ).not.toHaveBeenCalled();
    });

    it('REGRESSION: does not attempt playoff generation during week 15 itself', async () => {
      // The FIRST day of the last regular week. The cron fires on
      // Mondays, and `currentSeasonWeek` is anchored so that week N
      // BEGINS on a Monday — so this Monday is the very start of
      // week 15, whose fixtures are played that week (Wed + Sat).
      //
      // The old gate was `week === 15` + "all week-15 matches
      // complete", evaluated on this exact tick. Zero week-15 matches
      // had been played yet, so the completeness check was always
      // false, the cron returned, and by the next Monday the week was
      // already 16 — making the gate unreachable forever. No playoff
      // was ever generated, so positions 9-12 never changed league.
      //
      // Now the gate is `week === 16` (the start of the final week),
      // so during week 15 we must not even query for completeness.
      pinClockTo(new Date(GAME_START_ISO), atWeek(1, PLAYOFF_TRIGGER_WEEK));

      await service.checkAndGeneratePlayoffs();

      expect(mockMatchRepository.count).not.toHaveBeenCalled();
      expect(
        mockPlayoffService.generateAllPlayoffMatches,
      ).not.toHaveBeenCalled();
    });

    it('should not trigger playoffs when the regular season (week 15) is not complete', async () => {
      // the final week of the season of season 1 — the week after the
      // regular season's last matchday.
      pinClockTo(new Date(GAME_START_ISO), atWeek(1, SEASON_LAST_WEEK));
      mockMatchRepository.count
        .mockResolvedValueOnce(30) // total
        .mockResolvedValueOnce(20); // completed 20/30

      await service.checkAndGeneratePlayoffs();

      expect(
        mockPlayoffService.generateAllPlayoffMatches,
      ).not.toHaveBeenCalled();
    });

    it('should trigger playoffs on the first Monday of the final week', async () => {
      // the final week of the season of season 1 — by now week 15 is done.
      pinClockTo(new Date(GAME_START_ISO), atWeek(1, SEASON_LAST_WEEK));
      mockMatchRepository.count
        .mockResolvedValueOnce(30) // total for week 15
        .mockResolvedValueOnce(30); // completed 30/30

      mockPlayoffService.generateAllPlayoffMatches.mockResolvedValue([]);

      await service.checkAndGeneratePlayoffs();

      expect(mockPlayoffService.generateAllPlayoffMatches).toHaveBeenCalledWith(
        1,
      );
      // Completeness must be checked against week 15, not week 16 —
      // the final week's own matches have not been played either.
      expect(mockMatchRepository.count).toHaveBeenCalledWith({
        where: {
          isYouth: false,
          season: 1,
          week: PLAYOFF_TRIGGER_WEEK,
          type: MatchType.LEAGUE,
        },
      });
    });
  });

  describe('checkAndProcessSeasonStart', () => {
    it('should not process outside the final (playoff) week', async () => {
      // 2025-01-29 is week 5 of season 1
      pinClockTo(new Date(GAME_START_ISO), atWeek(1, 5));

      await service.checkAndProcessSeasonStart();

      expect(mockPromotionService.processAllTiers).not.toHaveBeenCalled();
      expect(
        mockLeagueStandingService.initNewSeasonStandings,
      ).not.toHaveBeenCalled();
    });

    it('REGRESSION: skips Season 1 Week 1 (opening day has no completed predecessor)', async () => {
      // Season 1 Week 1 — bootstrap already initialized Season 1;
      // firing promotion/relegation or generating Season 2 here was a critical bug.
      pinClockTo(new Date(GAME_START_ISO), atWeek(1, 1));

      await service.checkAndProcessSeasonStart();

      expect(mockPromotionService.processAllTiers).not.toHaveBeenCalled();
      expect(mockSeasonArchiveService.archiveSeason).not.toHaveBeenCalled();
      expect(
        mockLeagueStandingService.initNewSeasonStandings,
      ).not.toHaveBeenCalled();
      expect(
        mockSeasonSchedulerService.generateNextSeasonSchedule,
      ).not.toHaveBeenCalled();
      expect(
        mockFinanceSeasonSummaryService.generateForCompletedSeasons,
      ).not.toHaveBeenCalled();
    });

    it('defers season closeout if playoff matches are not all complete', async () => {
      pinClockTo(new Date(GAME_START_ISO), atSwapTime(1));

      // 4 total playoffs, only 2 completed
      mockMatchRepository.count
        .mockResolvedValueOnce(4)
        .mockResolvedValueOnce(2);

      await service.checkAndProcessSeasonStart();

      expect(mockPromotionService.processAllTiers).not.toHaveBeenCalled();
      expect(mockSeasonArchiveService.archiveSeason).not.toHaveBeenCalled();
      expect(
        mockLeagueStandingService.initNewSeasonStandings,
      ).not.toHaveBeenCalled();
    });

    it('processes Season 1 closeout -> Season 2 setup on playoff-week Sunday before Season 2 starts', async () => {
      // Playoff-week Sunday (`week === SEASON_LAST_WEEK`): all playoffs are
      // complete and Season 2 starts the next day (Monday 00:00 UTC).
      pinClockTo(new Date(GAME_START_ISO), atSwapTime(1));

      // All 4 playoffs completed
      mockMatchRepository.count
        .mockResolvedValueOnce(4)
        .mockResolvedValueOnce(4);
      mockPromotionService.processAllTiers.mockResolvedValue(undefined);
      mockSeasonArchiveService.archiveSeason.mockResolvedValue({
        season: 1,
        seasonResultCount: 16,
        playerStatsCount: 100,
        transactionCount: 200,
        playerEventCount: 50,
      });
      mockLeagueStandingService.initNewSeasonStandings.mockResolvedValue(
        undefined,
      );
      mockSeasonSchedulerService.generateNextSeasonSchedule.mockResolvedValue(
        [],
      );

      await service.checkAndProcessSeasonStart();

      expect(mockPromotionService.processAllTiers).toHaveBeenCalledWith(1);
      expect(mockSeasonArchiveService.archiveSeason).toHaveBeenCalledWith(1);
      expect(
        mockLeagueStandingService.initNewSeasonStandings,
      ).toHaveBeenCalledWith(2);
      expect(
        mockSeasonSchedulerService.generateNextSeasonSchedule,
      ).toHaveBeenCalledWith(1);
      expect(
        mockFinanceSeasonSummaryService.generateForCompletedSeasons,
      ).toHaveBeenCalledWith(1);

      // Step 0 IS a playoff query for the finished season (Season 1):
      // `checkAndProcessSeasonStart` re-invokes `processAfterPlayoffsComplete`
      // so a failed 00:00 swap retries BEFORE the rest of the ladder commits.
      expect(mockMatchRepository.find).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            season: 1,
            type: MatchType.PLAYOFF,
            playoffSwappedAt: expect.anything(),
          }),
        }),
      );
    });

    it('REGRESSION: retries an un-swapped playoff before committing the ladder', async () => {
      // The 00:00 Sunday swap is the primary path; 00:30 step 0 is what stops
      // a 00:00 failure from dropping the 9-12 promotion entirely.
      pinClockTo(new Date(GAME_START_ISO), atSwapTime(1));

      mockMatchRepository.count
        .mockResolvedValueOnce(1)
        .mockResolvedValueOnce(1);
      mockPromotionService.processAllTiers.mockResolvedValue(undefined);
      mockSeasonArchiveService.archiveSeason.mockResolvedValue({
        seasonResultCount: 0,
        playerStatsCount: 0,
        transactionCount: 0,
        playerEventCount: 0,
      });
      mockLeagueStandingService.initNewSeasonStandings.mockResolvedValue(
        undefined,
      );
      mockSeasonSchedulerService.generateNextSeasonSchedule.mockResolvedValue(
        [],
      );

      // The 00:00 swap never ran, so there is still an un-swapped
      // completed playoff waiting.
      const homeTeam = { id: 1, name: 'Upper FC' } as any;
      const awayTeam = { id: 2, name: 'Lower FC' } as any;
      mockMatchRepository.find.mockResolvedValue([
        {
          id: 201,
          season: 1,
          week: SEASON_LAST_WEEK,
          type: MatchType.PLAYOFF,
          status: MatchStatus.COMPLETED,
          homeScore: 0,
          awayScore: 2,
          lowerLeagueId: 11,
          homeTeam,
          awayTeam,
          league: { id: 10, name: 'Upper League' },
        } as any,
      ]);
      mockPromotionService.swapTeamLeague.mockResolvedValue(undefined);

      await service.checkAndProcessSeasonStart();

      // The swap ran …
      expect(mockPromotionService.swapTeamLeague).toHaveBeenCalledTimes(1);
      // … and it ran BEFORE the ladder committed.
      const swapOrder =
        mockPromotionService.swapTeamLeague.mock.invocationCallOrder[0];
      const tierOrder =
        mockPromotionService.processAllTiers.mock.invocationCallOrder[0];
      expect({ swapBeforeLadder: swapOrder < tierOrder }).toEqual({
        swapBeforeLadder: true,
      });

      // The latch is stamped so a re-run does not swap twice.
      expect(mockMatchRepository.update).toHaveBeenCalledWith(
        expect.objectContaining({ id: In([201]) }),
        expect.objectContaining({ playoffSwappedAt: expect.any(Date) }),
      );
    });

    it('REGRESSION: refuses to swap or stamp a tied playoff match', async () => {
      mockMatchRepository.find.mockResolvedValue([
        {
          id: 202,
          season: 1,
          week: SEASON_LAST_WEEK,
          type: MatchType.PLAYOFF,
          status: MatchStatus.COMPLETED,
          homeScore: 1,
          awayScore: 1,
          lowerLeagueId: 11,
          homeTeam: { id: 1, name: 'Upper FC' },
          awayTeam: { id: 2, name: 'Lower FC' },
          league: { id: 10, name: 'Upper League' },
        } as any,
      ]);

      await service.processAfterPlayoffsComplete(1);

      expect(mockPromotionService.swapTeamLeague).not.toHaveBeenCalled();
      expect(mockMatchRepository.update).not.toHaveBeenCalled();
    });
  });

  describe('processPlayoffResultsAndSwap', () => {
    it('does not run outside week 1', async () => {
      // 2025-01-29 is week 5 of season 1
      pinClockTo(new Date(GAME_START_ISO), atWeek(1, 5));

      await service.processPlayoffResultsAndSwap();

      // No playoff-completion probe, no swap.
      expect(mockMatchRepository.count).not.toHaveBeenCalled();
      expect(mockMatchRepository.find).not.toHaveBeenCalled();
      expect(mockPromotionService.swapTeamLeague).not.toHaveBeenCalled();
    });

    it('REGRESSION: does no swap work on the Monday of the playoff week — the playoffs have not been played yet', async () => {
      // Playoffs are GENERATED on the Monday that starts the playoff week
      // and PLAYED that Wednesday. A swap gated on that Monday fires
      // before a single playoff has been played, and
      // `areAllPlayoffsCompleted` returns true vacuously (0 playoffs
      // found) so `processAfterPlayoffsComplete` silently no-ops —
      // positions 9-12 never change league. That was the original bug
      // (`week === 16` on the Monday week 16 began).
      //
      // The swap now runs on the SUNDAY of the same week, two days after
      // the playoffs are played. This test pins that the Monday is still
      // too early.
      pinClockTo(new Date(GAME_START_ISO), atWeek(1, SEASON_LAST_WEEK));

      // The realistic Monday state: the playoffs were generated on this
      // very tick, so `total > 0`, and none have been played yet.
      //
      // Note this test previously passed for the wrong reason — it relied
      // on the old `week === 1` gate returning early, and left `count` at
      // its default of 0. With the gate now on the playoff week, a zero
      // total makes `areAllPlayoffsCompleted` return TRUE vacuously, which
      // is the very bug class this guards against. Mocking the real
      // Monday state is what makes it a test of the completeness check.
      mockMatchRepository.count
        .mockResolvedValueOnce(4) // total playoffs, just generated
        .mockResolvedValueOnce(0); // none completed yet
      mockMatchRepository.find.mockResolvedValue([]);

      await service.processPlayoffResultsAndSwap();

      expect(mockMatchRepository.find).not.toHaveBeenCalled();
      expect(mockPromotionService.swapTeamLeague).not.toHaveBeenCalled();
    });

    it('treats a zero playoff count as vacuously complete', async () => {
      // The trap in `areAllPlayoffsCompleted`: no playoffs means "nothing
      // to swap", which must NOT be reported as "all swapped" by a
      // separate path. Documented here so the behaviour is a decision
      // rather than an accident.
      pinClockTo(new Date(GAME_START_ISO), atSwapTime(1));
      mockMatchRepository.count
        .mockResolvedValueOnce(0) // no playoffs at all (single-tier league)
        .mockResolvedValueOnce(0);
      mockMatchRepository.find.mockResolvedValue([]);

      await service.processPlayoffResultsAndSwap();

      // It proceeds, and finds nothing to swap.
      expect(mockMatchRepository.find).toHaveBeenCalledTimes(1);
      expect(mockPromotionService.swapTeamLeague).not.toHaveBeenCalled();
    });

    it('runs on the Sunday of the playoff week and names that same season', async () => {
      // The reason the swap moved off the Monday of week 1: from there the
      // season number has already rolled over, so the handler had to
      // subtract one to name the season it was actually swapping. Firing
      // on the Sunday of the playoff week removes the fudge entirely.
      pinClockTo(new Date(GAME_START_ISO), atSwapTime(1));

      // areAllPlayoffsCompleted: 4 total, 4 completed
      mockMatchRepository.count
        .mockResolvedValueOnce(4)
        .mockResolvedValueOnce(4);
      mockMatchRepository.find.mockResolvedValue([]);

      await service.processPlayoffResultsAndSwap();

      expect(mockMatchRepository.find).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ season: 1 }),
        }),
      );
    });

    it('does not fire a week early, when the regular season is still running', async () => {
      pinClockTo(new Date(GAME_START_ISO), atWeek(1, PLAYOFF_TRIGGER_WEEK));

      await service.processPlayoffResultsAndSwap();

      expect(mockMatchRepository.count).not.toHaveBeenCalled();
      expect(mockPromotionService.swapTeamLeague).not.toHaveBeenCalled();
    });

    it('processes un-swapped playoffs for the season that just ended', async () => {
      // week 1 of season 2 — 4 days after the
      // week-16 playoffs were played.
      pinClockTo(new Date(GAME_START_ISO), atSwapTime(1));
      mockMatchRepository.count
        .mockResolvedValueOnce(84) // total playoffs
        .mockResolvedValueOnce(84); // all completed
      mockMatchRepository.find.mockResolvedValue([]);

      await service.processPlayoffResultsAndSwap();

      // The playoffs being swapped belong to season 1, not season 2.
      expect(mockMatchRepository.find).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ season: 1 }),
        }),
      );
    });

    it("skips when the ended season's playoffs are not all complete yet", async () => {
      // week 1 of season 2
      pinClockTo(new Date(GAME_START_ISO), atSwapTime(1));
      // areAllPlayoffsCompleted: total 4, completed 2 → not done
      mockMatchRepository.count
        .mockResolvedValueOnce(4) // total playoffs
        .mockResolvedValueOnce(2); // completed

      await service.processPlayoffResultsAndSwap();

      expect(mockMatchRepository.find).not.toHaveBeenCalled();
      expect(mockPromotionService.swapTeamLeague).not.toHaveBeenCalled();
    });

    it('runs the swap when all playoffs are complete', async () => {
      // week 1 of season 2
      pinClockTo(new Date(GAME_START_ISO), atSwapTime(1));
      // areAllPlayoffsCompleted: 2 total, 2 completed → done
      mockMatchRepository.count
        .mockResolvedValueOnce(2) // total playoffs
        .mockResolvedValueOnce(2); // completed

      // The swap iterates COMPLETED PLAYOFF matches.
      mockMatchRepository.find.mockResolvedValue([]);

      await service.processPlayoffResultsAndSwap();

      // The single PLAYOFF query was issued; with an empty result,
      // no swapTeamLeague calls happen.
      expect(mockMatchRepository.find).toHaveBeenCalledTimes(1);
      expect(mockPromotionService.swapTeamLeague).not.toHaveBeenCalled();
    });

    it('triggers swapTeamLeague when a lower-league team wins a playoff', async () => {
      // week 1 of season 2
      pinClockTo(new Date(GAME_START_ISO), atSwapTime(1));
      mockMatchRepository.count
        .mockResolvedValueOnce(1) // total
        .mockResolvedValueOnce(1); // completed

      const lowerLeague = { id: 11 } as any;
      const homeTeam = { id: 1, name: 'Upper FC' } as any;
      const awayTeam = { id: 2, name: 'Lower FC' } as any;
      mockMatchRepository.find.mockResolvedValue([
        {
          id: 201,
          week: SEASON_LAST_WEEK,
          type: MatchType.PLAYOFF,
          status: MatchStatus.COMPLETED,
          homeScore: 0,
          awayScore: 2,
          lowerLeagueId: lowerLeague.id,
          homeTeam,
          awayTeam,
          league: { id: 10, name: 'Upper League' },
        } as any,
      ]);
      mockPromotionService.swapTeamLeague.mockResolvedValue(undefined);

      await service.processPlayoffResultsAndSwap();

      // The lower team won → the swap fires.
      expect(mockPromotionService.swapTeamLeague).toHaveBeenCalledWith(
        homeTeam.id,
        awayTeam.id,
        10,
        lowerLeague.id,
      );
      // And the latch is stamped so a re-run is a no-op.
      expect(mockMatchRepository.update).toHaveBeenCalledWith(
        { id: In([201]) },
        expect.objectContaining({ playoffSwappedAt: expect.any(Date) }),
      );
    });
  });

  describe('processAfterPlayoffsComplete', () => {
    it('is a no-op when no un-swapped playoff rows exist (idempotent re-run)', async () => {
      // First call already stamped everything; second call sees an
      // empty result. Without the latch this is the path that used
      // to double-swap every promoted/relegated pair.
      mockMatchRepository.find.mockResolvedValue([]);

      await service.processAfterPlayoffsComplete(1);

      expect(mockPromotionService.swapTeamLeague).not.toHaveBeenCalled();
      // No candidates → no latch-stamp either.
      expect(mockMatchRepository.update).not.toHaveBeenCalled();
    });

    it('does not call swapTeamLeague when the home (upper) team won', async () => {
      mockMatchRepository.find.mockResolvedValue([
        {
          id: 202,
          week: SEASON_LAST_WEEK,
          type: MatchType.PLAYOFF,
          status: MatchStatus.COMPLETED,
          homeScore: 3,
          awayScore: 1,
          lowerLeagueId: 11,
          homeTeam: { id: 1, name: 'Upper FC' } as any,
          awayTeam: { id: 2, name: 'Lower FC' } as any,
          league: {
            id: 10,
            name: 'Upper League',
          } as any,
        } as any,
      ]);

      await service.processAfterPlayoffsComplete(1);

      // Upper team won → no swap; the team stays put.
      expect(mockPromotionService.swapTeamLeague).not.toHaveBeenCalled();
      // But the row is still stamped so we don't re-process it
      // on the next cron tick.
      expect(mockMatchRepository.update).toHaveBeenCalledTimes(1);
    });

    it('swaps and stamps when the away (lower) team won', async () => {
      mockMatchRepository.find.mockResolvedValue([
        {
          id: 203,
          week: SEASON_LAST_WEEK,
          type: MatchType.PLAYOFF,
          status: MatchStatus.COMPLETED,
          homeScore: 0,
          awayScore: 2,
          lowerLeagueId: 11,
          homeTeam: { id: 1, name: 'Upper FC' } as any,
          awayTeam: { id: 2, name: 'Lower FC' } as any,
          league: {
            id: 10,
            name: 'Upper League',
          } as any,
        } as any,
      ]);
      mockPromotionService.swapTeamLeague.mockResolvedValue(undefined);

      await service.processAfterPlayoffsComplete(1);

      expect(mockPromotionService.swapTeamLeague).toHaveBeenCalledWith(
        1,
        2,
        10,
        11,
      );
      expect(mockMatchRepository.update).toHaveBeenCalledTimes(1);
    });

    it('skips rows with no lowerLeagueId (the candidate filter)', async () => {
      // A finished playoff that doesn't carry a lowerLeagueId (e.g.
      // single-tier league, or a cup tie that isn't actually a
      // promotion/relegation match). It still gets the latch stamp
      // so the next tick skips it, but no swap is needed.
      mockMatchRepository.find.mockResolvedValue([
        {
          id: 204,
          week: SEASON_LAST_WEEK,
          type: MatchType.PLAYOFF,
          status: MatchStatus.COMPLETED,
          homeScore: 2,
          awayScore: 1,
          lowerLeagueId: null,
          homeTeam: { id: 1, name: 'A' } as any,
          awayTeam: { id: 2, name: 'B' } as any,
          league: { id: 10, name: 'L' } as any,
        } as any,
      ]);

      await service.processAfterPlayoffsComplete(1);

      expect(mockPromotionService.swapTeamLeague).not.toHaveBeenCalled();
      // Still stamped — we processed the row, just nothing moved.
      expect(mockMatchRepository.update).toHaveBeenCalledTimes(1);
    });

    it('batches the latch-stamp into a single update call across many matches', async () => {
      mockMatchRepository.find.mockResolvedValue([
        {
          id: 301,
          week: SEASON_LAST_WEEK,
          type: MatchType.PLAYOFF,
          status: MatchStatus.COMPLETED,
          homeScore: 3,
          awayScore: 0,
          lowerLeagueId: 11,
          homeTeam: { id: 401 } as any,
          awayTeam: { id: 402 } as any,
          league: { id: 10 } as any,
        } as any,
        {
          id: 302,
          week: SEASON_LAST_WEEK,
          type: MatchType.PLAYOFF,
          status: MatchStatus.COMPLETED,
          homeScore: 0,
          awayScore: 4,
          lowerLeagueId: 11,
          homeTeam: { id: 403 } as any,
          awayTeam: { id: 404 } as any,
          league: { id: 10 } as any,
        } as any,
      ]);
      mockPromotionService.swapTeamLeague.mockResolvedValue(undefined);

      await service.processAfterPlayoffsComplete(1);

      // One swap (only the away-won row), but a single batched
      // update stamps both rows.
      expect(mockPromotionService.swapTeamLeague).toHaveBeenCalledTimes(1);
      expect(mockMatchRepository.update).toHaveBeenCalledTimes(1);
    });
  });

  describe('generatePlayoffs', () => {
    it('should call playoff service to generate matches', async () => {
      mockPlayoffService.generateAllPlayoffMatches.mockResolvedValue([
        createMockMatch({ week: SEASON_LAST_WEEK, type: MatchType.PLAYOFF }),
      ] as any);

      await service.generatePlayoffs(1);

      expect(mockPlayoffService.generateAllPlayoffMatches).toHaveBeenCalledWith(
        1,
      );
    });
  });

  describe('areAllWeekMatchesCompleted', () => {
    it('should return true when all matches are completed', async () => {
      mockMatchRepository.count
        .mockResolvedValueOnce(30) // total
        .mockResolvedValueOnce(30); // completed

      const result = await (service as any).areAllWeekMatchesCompleted(1, 15);

      expect(result).toBe(true);
    });

    it('should return false when some matches are not completed', async () => {
      mockMatchRepository.count
        .mockResolvedValueOnce(30) // total
        .mockResolvedValueOnce(25); // completed

      const result = await (service as any).areAllWeekMatchesCompleted(1, 15);

      expect(result).toBe(false);
    });

    it('should return false when no matches exist', async () => {
      mockMatchRepository.count.mockResolvedValueOnce(0);

      const result = await (service as any).areAllWeekMatchesCompleted(1, 15);

      expect(result).toBe(false);
    });
  });

  describe('updateStaySeasonExpectations', () => {
    it('updates staying human clubs only and skips promoted/relegated and BOT clubs', async () => {
      const fanStay = {
        teamId: 1,
        seasonsInTier: 1,
        seasonExpectation: 1,
        fanEmotion: 18,
        recentForm: 'LLLLL',
      };
      const fanChamp = {
        teamId: 2,
        seasonsInTier: 3,
        seasonExpectation: 3,
        fanEmotion: 96,
        recentForm: 'WWWWW',
      };
      const fanMoved = {
        teamId: 3,
        seasonsInTier: 1,
        seasonExpectation: 2,
        fanEmotion: 50,
        recentForm: '',
      };

      const standingRepo = {
        find: jest.fn().mockResolvedValue([
          {
            teamId: 1,
            leagueId: 41,
            position: 11,
            team: { id: 1, isBot: false, leagueId: 41 },
          },
          {
            teamId: 2,
            leagueId: 1,
            position: 1,
            team: { id: 2, isBot: false, leagueId: 1 },
          },
          {
            teamId: 3,
            leagueId: 41,
            position: 1,
            team: { id: 3, isBot: false, leagueId: 31 }, // promoted!
          },
          {
            teamId: 4,
            leagueId: 41,
            position: 8,
            team: { id: 4, isBot: true, leagueId: 41 },
          },
        ]),
      };
      const fanRepo = {
        find: jest.fn().mockResolvedValue([fanStay, fanChamp]),
        save: jest.fn().mockImplementation(async (rows) => rows),
      };

      (service as any).standingRepository = standingRepo;
      (service as any).fanRepository = fanRepo;

      await (service as any).updateStaySeasonExpectations(1);

      expect(fanRepo.save).toHaveBeenCalledTimes(1);
      expect(fanStay.seasonsInTier).toBe(2);
      expect(fanStay.seasonExpectation).toBe(2);
      expect(fanStay.fanEmotion).toBe(50);
      expect(fanStay.recentForm).toBe('');
      expect(fanChamp.seasonsInTier).toBe(4);
      expect(fanChamp.seasonExpectation).toBe(7);
      expect(fanChamp.fanEmotion).toBe(50);
      expect(fanChamp.recentForm).toBe('');
      // Promoted club was not touched by stay rollover
      expect(fanMoved.seasonsInTier).toBe(1);
      expect(fanMoved.seasonExpectation).toBe(2);
    });
  });
});
