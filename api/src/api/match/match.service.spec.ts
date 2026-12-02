import {
  CupBracketSlotEntity,
  MatchEntity,
  MatchEventEntity,
  MatchTacticsEntity,
  MatchTeamStatsEntity,
  MatchType,
  PlayerEntity,
  TacticsPresetEntity,
  TeamEntity,
  TeamTacticCode,
} from '@goalxi/database';
import { getQueueToken } from '@nestjs/bullmq';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { ClsService } from 'nestjs-cls';
import { DataSource } from 'typeorm';
import { CreateMatchReqDto } from './dto/create-match.req.dto';
import { SubmitTacticsReqDto } from './dto/submit-tactics.req.dto';
import { MatchService } from './match.service';
import { DefensiveLine, EventCondition } from './types/tactical-dimensions';

describe('MatchService', () => {
  let service: MatchService;

  const mockMatchRepository = {
    createQueryBuilder: jest.fn(() => ({
      leftJoinAndSelect: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      skip: jest.fn().mockReturnThis(),
      take: jest.fn().mockReturnThis(),
      getManyAndCount: jest.fn().mockResolvedValue([[], 0]),
    })),
    findOne: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
    remove: jest.fn(),
  };

  const mockTacticsRepository = {
    findOne: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
  };

  const mockPresetRepository = {
    findOne: jest.fn(),
  };

  const mockTeamRepository = {
    findOne: jest.fn(),
  };

  const mockPlayerRepository = {
    find: jest.fn(),
  };

  const mockEventRepository = {
    create: jest.fn(),
    save: jest.fn(),
  };

  const mockStatsRepository = {
    create: jest.fn(),
    save: jest.fn(),
  };

  // CupBracketSlotRepository is only touched by `findOne` when
  // `match.type === MatchType.CUP`. Most tests exercise the
  // create / submitTactics / validateTeamOwnership paths which
  // never reach the slot lookup, so the default is `jest.fn()`
  // that returns null. Tests that exercise the cup-match path
  // (see below) override the per-test return value.
  const mockCupSlotRepository = {
    findOne: jest.fn().mockResolvedValue(null),
  };

  const mockDataSource = {
    transaction: jest.fn((callback) =>
      callback({
        save: jest.fn(),
        create: jest.fn((entity, data) => data),
      }),
    ),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        MatchService,
        {
          provide: getRepositoryToken(MatchEntity),
          useValue: mockMatchRepository,
        },
        {
          provide: getRepositoryToken(MatchTacticsEntity),
          useValue: mockTacticsRepository,
        },
        {
          provide: getRepositoryToken(TacticsPresetEntity),
          useValue: mockPresetRepository,
        },
        {
          provide: getRepositoryToken(TeamEntity),
          useValue: mockTeamRepository,
        },
        {
          provide: getRepositoryToken(PlayerEntity),
          useValue: mockPlayerRepository,
        },
        {
          provide: getRepositoryToken(MatchEventEntity),
          useValue: mockEventRepository,
        },
        {
          provide: getRepositoryToken(MatchTeamStatsEntity),
          useValue: mockStatsRepository,
        },
        {
          provide: getRepositoryToken(CupBracketSlotEntity),
          useValue: mockCupSlotRepository,
        },
        {
          provide: DataSource,
          useValue: mockDataSource,
        },
        {
          provide: ClsService,
          useValue: {
            get: jest.fn(),
            set: jest.fn(),
          },
        },
        {
          provide: 'CACHE_MANAGER',
          useValue: {
            get: jest.fn(),
            set: jest.fn(),
            del: jest.fn(),
          },
        },
        {
          provide: getQueueToken('match-simulation'),
          useValue: {
            add: jest.fn(),
          },
        },
      ],
    }).compile();

    service = module.get<MatchService>(MatchService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('create', () => {
    it('should create a match', async () => {
      const dto: CreateMatchReqDto = {
        leagueId: 'league-id',
        season: 1,
        week: 1,
        homeTeamId: 'home-id',
        awayTeamId: 'away-id',
        scheduledAt: new Date(Date.now() + 86400000).toISOString(),
        type: MatchType.LEAGUE,
      };

      mockTeamRepository.findOne.mockResolvedValue({ id: 'team-id' });
      mockMatchRepository.create.mockReturnValue({ ...dto, id: 'match-id' });
      mockMatchRepository.save.mockResolvedValue({ ...dto, id: 'match-id' });
      mockMatchRepository.findOne.mockResolvedValue({
        ...dto,
        id: 'match-id',
        homeTeam: { id: 'home-id', name: 'Home' },
        awayTeam: { id: 'away-id', name: 'Away' },
      });

      const result = await service.create(dto);
      expect(result.id).toBe('match-id');
    });

    it('should fail if teams are same', async () => {
      const dto: CreateMatchReqDto = {
        leagueId: 'league-id',
        season: 1,
        week: 1,
        homeTeamId: 'same-id',
        awayTeamId: 'same-id',
        scheduledAt: new Date().toISOString(),
      };

      await expect(service.create(dto)).rejects.toThrow(BadRequestException);
    });
  });

  describe('submitTactics', () => {
    it('should submit tactics', async () => {
      const matchId = 'match-id';
      const teamId = 'team-id';
      const dto: SubmitTacticsReqDto = {
        teamId: 'team-id',
        formation: '4-4-2',
        lineup: {
          GK: 1001,
          CBL: 1002,
          CB: 1003,
          LB: 1004,
          RB: 1005,
          DMFL: 1006,
          CML: 1007,
          CAML: 1008,
          LW: 1009,
          RW: 1010,
          CF: 1011,
        },
      };

      mockMatchRepository.findOne.mockResolvedValue({
        id: matchId,
        homeTeamId: teamId,
        awayTeamId: 'other-id',
        scheduledAt: new Date(Date.now() + 86400000), // Future
        tacticsLocked: false, // Tactics not locked yet
      });

      mockPlayerRepository.find.mockResolvedValue([
        { id: 1001, isGoalkeeper: true },
        { id: 1002, isGoalkeeper: false },
        { id: 1003, isGoalkeeper: false },
        { id: 1004, isGoalkeeper: false },
        { id: 1005, isGoalkeeper: false },
        { id: 1006, isGoalkeeper: false },
        { id: 1007, isGoalkeeper: false },
        { id: 1008, isGoalkeeper: false },
        { id: 1009, isGoalkeeper: false },
        { id: 1010, isGoalkeeper: false },
        { id: 1011, isGoalkeeper: false },
      ]);

      mockTacticsRepository.findOne.mockResolvedValue(null);
      mockTacticsRepository.create.mockReturnValue({
        ...dto,
        id: 'tactics-id',
      });
      mockTacticsRepository.save.mockResolvedValue({
        ...dto,
        id: 'tactics-id',
      });

      const result = await service.submitTactics(matchId, teamId, dto);
      expect(result.formation).toBe('4-4-2');
    });

    it('allows submitting tactics with a currently suspended player so managers can plan future matches', async () => {
      const matchId = 'match-id';
      const teamId = 'team-id';
      const dto: SubmitTacticsReqDto = {
        teamId,
        formation: '4-4-2',
        lineup: {
          GK: 1001,
          LB: 1002,
          CBL: 1003,
          CBR: 1004,
          RB: 1005,
          LM: 1006,
          CML: 1007,
          CMR: 1008,
          RM: 1009,
          CFL: 1010,
          CFR: 1011,
        },
      };

      mockMatchRepository.findOne.mockResolvedValue({
        id: matchId,
        homeTeamId: teamId,
        awayTeamId: 'other-team',
        type: MatchType.LEAGUE,
        isYouth: false,
        tacticsLocked: false,
        scheduledAt: new Date(Date.now() + 3600000),
      });
      mockPlayerRepository.find.mockResolvedValue([
        { id: 1001, isGoalkeeper: true, name: 'GK', suspendedMatches: 0 },
        { id: 1002, isGoalkeeper: false, name: 'Banned Defender', suspendedMatches: 1 },
        { id: 1003, isGoalkeeper: false, name: 'P3', suspendedMatches: 0 },
        { id: 1004, isGoalkeeper: false, name: 'P4', suspendedMatches: 0 },
        { id: 1005, isGoalkeeper: false, name: 'P5', suspendedMatches: 0 },
        { id: 1006, isGoalkeeper: false, name: 'P6', suspendedMatches: 0 },
        { id: 1007, isGoalkeeper: false, name: 'P7', suspendedMatches: 0 },
        { id: 1008, isGoalkeeper: false, name: 'P8', suspendedMatches: 0 },
        { id: 1009, isGoalkeeper: false, name: 'P9', suspendedMatches: 0 },
        { id: 1010, isGoalkeeper: false, name: 'P10', suspendedMatches: 0 },
        { id: 1011, isGoalkeeper: false, name: 'P11', suspendedMatches: 0 },
      ]);
      mockTacticsRepository.findOne.mockResolvedValue(null);
      mockTacticsRepository.create.mockImplementation((v: any) => v);
      mockTacticsRepository.save.mockImplementation((v: any) =>
        Promise.resolve({ id: 'tactics-suspended-1', ...v }),
      );

      const result = await service.submitTactics(matchId, teamId, dto);
      expect(result.formation).toBe('4-4-2');
    });

    // ── Team tactic (five global tactics) ──────────────────────────────
    // The tactic's 4-slot requirement is a HARD gate: a lineup either
    // supports it or the submit is rejected, there is no half-strength
    // version. These four tests pin the gate, the "omitted keeps the old
    // value" rule, and the "explicit null clears" rule.
    const tacticLineup = (
      overrides: Record<string, number | undefined> = {},
    ) => {
      const base: Record<string, number | undefined> = {
        GK: 1001,
        CBL: 1002,
        CB: 1003,
        CBR: 1004,
        LB: 1005,
        RB: 1006,
        CML: 1007,
        CM: 1008,
        CMR: 1009,
        CAM: 1010,
        CF: 1011,
      };
      const merged = { ...base, ...overrides };
      const out: Record<string, number> = {};
      for (const [slot, id] of Object.entries(merged)) {
        if (typeof id === 'number') out[slot] = id;
      }
      return out;
    };

    const stubPlayers = (count = 11) =>
      Array.from({ length: count }, (_, i) => ({
        id: 1001 + i,
        isGoalkeeper: i === 0,
      }));

    const stubFutureMatch = (teamId: string) =>
      mockMatchRepository.findOne.mockResolvedValue({
        id: 'match-id',
        homeTeamId: teamId,
        awayTeamId: 'other-id',
        scheduledAt: new Date(Date.now() + 86400000),
        tacticsLocked: false,
      });

    it('rejects a team tactic the lineup cannot satisfy', async () => {
      const teamId = 'team-id';
      stubFutureMatch(teamId);
      mockPlayerRepository.find.mockResolvedValue(stubPlayers());
      mockTacticsRepository.findOne.mockResolvedValue(null);
      mockTacticsRepository.save.mockClear();

      // Wing play needs 2 wingers + 2 full-backs; this lineup has the
      // full-backs but puts nobody on the wing.
      await expect(
        service.submitTactics('match-id', teamId, {
          teamId,
          formation: '4-4-2',
          lineup: tacticLineup(),
          teamTactic: TeamTacticCode.WINGS,
        }),
      ).rejects.toThrow(BadRequestException);

      expect(mockTacticsRepository.save).not.toHaveBeenCalled();
    });

    it('accepts a team tactic the lineup satisfies and persists it', async () => {
      const teamId = 'team-id';
      stubFutureMatch(teamId);
      mockPlayerRepository.find.mockResolvedValue(stubPlayers());
      mockTacticsRepository.findOne.mockResolvedValue(null);
      mockTacticsRepository.create.mockImplementation((row: unknown) => row);
      mockTacticsRepository.save.mockImplementation((row: unknown) =>
        Promise.resolve({ ...(row as object), id: 'tactics-id' }),
      );

      await service.submitTactics('match-id', teamId, {
        teamId,
        formation: '4-4-2',
        // LM/RM count as wingers, LB/RB as full-backs → 2 + 2.
        lineup: tacticLineup({
          CAM: undefined,
          CF: undefined,
          LM: 1010,
          RM: 1011,
        }),
        teamTactic: TeamTacticCode.WINGS,
      });

      const saved = mockTacticsRepository.save.mock.calls[0][0] as {
        teamTactic?: string;
      };
      expect(saved.teamTactic).toBe(TeamTacticCode.WINGS);
    });

    it('keeps the current team tactic when the field is omitted', async () => {
      const teamId = 'team-id';
      stubFutureMatch(teamId);
      mockPlayerRepository.find.mockResolvedValue(stubPlayers());
      const existing = {
        id: 'tactics-id',
        matchId: 'match-id',
        teamId,
        formation: '4-4-2',
        lineup: {},
        lineupV2: tacticLineup(),
        teamTactic: TeamTacticCode.CENTRAL,
      };
      mockTacticsRepository.findOne.mockResolvedValue(existing);
      mockTacticsRepository.save.mockImplementation((row: unknown) =>
        Promise.resolve(row),
      );

      const result = await service.submitTactics('match-id', teamId, {
        teamId,
        formation: '4-4-2',
        lineup: tacticLineup(),
      });

      expect(result.teamTactic).toBe(TeamTacticCode.CENTRAL);
    });

    it('clears the team tactic when null is sent explicitly', async () => {
      const teamId = 'team-id';
      stubFutureMatch(teamId);
      mockPlayerRepository.find.mockResolvedValue(stubPlayers());
      const existing = {
        id: 'tactics-id',
        matchId: 'match-id',
        teamId,
        formation: '4-4-2',
        lineup: {},
        lineupV2: tacticLineup(),
        teamTactic: TeamTacticCode.CENTRAL,
      };
      mockTacticsRepository.findOne.mockResolvedValue(existing);
      mockTacticsRepository.save.mockImplementation((row: unknown) =>
        Promise.resolve(row),
      );

      const result = await service.submitTactics('match-id', teamId, {
        teamId,
        formation: '4-4-2',
        lineup: tacticLineup(),
        teamTactic: null,
      });

      expect(result.teamTactic).toBeNull();
    });

    it('applies all four tactical parameters from the preset', async () => {
      const teamId = 'team-id';
      stubFutureMatch(teamId);
      mockPlayerRepository.find.mockResolvedValue(stubPlayers());
      mockTacticsRepository.findOne.mockResolvedValue(null);
      mockTacticsRepository.create.mockImplementation((row: unknown) => row);
      mockTacticsRepository.save.mockImplementation((row: unknown) =>
        Promise.resolve({ ...(row as object), id: 'tactics-id' }),
      );
      mockPresetRepository.findOne.mockResolvedValue({
        id: 'preset-id',
        teamId,
        formation: '4-4-2',
        lineup: tacticLineup({
          CAM: undefined,
          CF: undefined,
          LM: 1010,
          RM: 1011,
        }),
        instructions: null,
        substitutions: null,
        pitchWidth: 'wide',
        defensiveLine: 'high',
        teamTactic: TeamTacticCode.WINGS,
      });

      const result = await service.submitTactics('match-id', teamId, {
        teamId,
        formation: '4-4-2',
        presetId: 'preset-id',
        // LM/RM count as wingers, LB/RB as full-backs → 双翼齐飞 is legal.
        lineup: tacticLineup({
          CAM: undefined,
          CF: undefined,
          LM: 1010,
          RM: 1011,
        }),
      });

      // A preset is a complete tactical snapshot, not just a lineup.
      expect(result.pitchWidth).toBe('wide');
      expect(result.defensiveLine).toBe('high');
      expect(result.teamTactic).toBe(TeamTacticCode.WINGS);
    });

    it('lets an explicit request field win over the preset', async () => {
      const teamId = 'team-id';
      stubFutureMatch(teamId);
      mockPlayerRepository.find.mockResolvedValue(stubPlayers());
      mockTacticsRepository.findOne.mockResolvedValue(null);
      mockTacticsRepository.create.mockImplementation((row: unknown) => row);
      mockTacticsRepository.save.mockImplementation((row: unknown) =>
        Promise.resolve({ ...(row as object), id: 'tactics-id' }),
      );
      mockPresetRepository.findOne.mockResolvedValue({
        id: 'preset-id',
        teamId,
        formation: '4-4-2',
        lineup: tacticLineup(),
        instructions: null,
        substitutions: null,
        pitchWidth: 'wide',
        defensiveLine: 'high',
        teamTactic: null,
      });

      const result = await service.submitTactics('match-id', teamId, {
        teamId,
        formation: '4-4-2',
        presetId: 'preset-id',
        lineup: tacticLineup(),
        defensiveLine: DefensiveLine.LOW,
      });

      // Only the defensive line was overridden; the other two still come from
      // the preset, so a per-match tweak doesn't silently drop the rest.
      expect(result.defensiveLine).toBe('low');
      expect(result.pitchWidth).toBe('wide');
    });

    it('clears the team tactic when the applied preset carries none', async () => {
      const teamId = 'team-id';
      stubFutureMatch(teamId);
      mockPlayerRepository.find.mockResolvedValue(stubPlayers());
      const existing = {
        id: 'tactics-id',
        matchId: 'match-id',
        teamId,
        formation: '4-4-2',
        lineup: {},
        lineupV2: tacticLineup(),
        teamTactic: TeamTacticCode.CENTRAL,
        pitchWidth: 'balanced',
        defensiveLine: 'mid',
      };
      mockTacticsRepository.findOne.mockResolvedValue(existing);
      mockTacticsRepository.save.mockImplementation((row: unknown) =>
        Promise.resolve(row),
      );
      mockPresetRepository.findOne.mockResolvedValue({
        id: 'preset-id',
        teamId,
        formation: '4-4-2',
        lineup: tacticLineup(),
        instructions: null,
        substitutions: null,
        pitchWidth: 'narrow',
        defensiveLine: 'low',
        teamTactic: null,
      });

      const result = await service.submitTactics('match-id', teamId, {
        teamId,
        formation: '4-4-2',
        presetId: 'preset-id',
        lineup: tacticLineup(),
      });

      // A preset without a tactic means "no tactic", not "keep the old one".
      expect(result.teamTactic).toBeNull();
      expect(result.pitchWidth).toBe('narrow');
    });

    // ── Trigger conditions on queued instructions ─────────────────────
    // A regression here is invisible in the request: the editor shows
    // 「领先时」, the engine receives no `condition`, `shouldFire` falls
    // back to `always`, and every queued substitution/move fires no
    // matter the score. The one documented cause was `whitelist: true`
    // on the global ValidationPipe stripping `condition` because
    // `SubstitutionDto` did not declare it. This test is the guard:
    // whatever the transport does, the value must reach the SQL row.
    it('persists the trigger condition on substitutions and moves', async () => {
      const teamId = 'team-id';
      stubFutureMatch(teamId);
      mockPlayerRepository.find.mockResolvedValue(stubPlayers(12));
      mockTacticsRepository.findOne.mockResolvedValue(null);
      mockTacticsRepository.create.mockImplementation((row: unknown) => row);
      mockTacticsRepository.save.mockClear();
      mockTacticsRepository.save.mockImplementation((row: unknown) =>
        Promise.resolve({ ...(row as object), id: 'tactics-id' }),
      );

      await service.submitTactics('match-id', teamId, {
        teamId,
        formation: '4-4-2',
        lineup: tacticLineup(),
        substitutions: [
          { minute: 60, out: 1007, in: 1012, condition: EventCondition.LEADING },
        ],
        instructions: {
          moves: [
            {
              minute: 70,
              player: 1008,
              position: 'CAM',
              condition: EventCondition.TRAILING,
            },
          ],
        },
      });

      const saved = mockTacticsRepository.save.mock.calls[0][0] as {
        substitutionsV2: Array<{ condition?: string }>;
        instructions: { moves: Array<{ condition?: string }> };
      };
      expect(saved.substitutionsV2[0].condition).toBe('leading');
      expect(saved.instructions.moves[0].condition).toBe('trailing');
    });

    it('should fail if deadline passed', async () => {
      const matchId = 'match-id';
      const teamId = 'team-id';
      const dto: SubmitTacticsReqDto = {
        teamId: 'team-id',
        formation: '4-4-2',
        lineup: {},
      };

      mockMatchRepository.findOne.mockResolvedValue({
        id: matchId,
        homeTeamId: teamId,
        scheduledAt: new Date(Date.now() - 1000), // Past (deadline passed)
        tacticsLocked: false,
      });

      await expect(service.submitTactics(matchId, teamId, dto)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('should fail if tactics are locked', async () => {
      const matchId = 'match-id';
      const teamId = 'team-id';
      const dto: SubmitTacticsReqDto = {
        teamId: 'team-id',
        formation: '4-4-2',
        lineup: {},
      };

      mockMatchRepository.findOne.mockResolvedValue({
        id: matchId,
        homeTeamId: teamId,
        scheduledAt: new Date(Date.now() + 86400000), // Future
        tacticsLocked: true, // Tactics already locked
      });

      await expect(service.submitTactics(matchId, teamId, dto)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('should fail if deadline is exactly at current time', async () => {
      const matchId = 'match-id';
      const teamId = 'team-id';
      const dto: SubmitTacticsReqDto = {
        teamId: 'team-id',
        formation: '4-4-2',
        lineup: {},
      };

      // Set scheduledAt to exactly 30 minutes from now (deadline is now)
      const scheduledAt = new Date(Date.now() + 30 * 60 * 1000);
      mockMatchRepository.findOne.mockResolvedValue({
        id: matchId,
        homeTeamId: teamId,
        scheduledAt,
        tacticsLocked: false,
      });

      await expect(service.submitTactics(matchId, teamId, dto)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('should succeed if deadline is in the future', async () => {
      const matchId = 'match-id';
      const teamId = 'team-id';
      const dto: SubmitTacticsReqDto = {
        teamId: 'team-id',
        formation: '4-4-2',
        lineup: {
          GK: 1001,
          CBL: 1002,
          CB: 1003,
          LB: 1004,
          RB: 1005,
          DMFL: 1006,
          CML: 1007,
          CAML: 1008,
          LW: 1009,
          RW: 1010,
          CF: 1011,
        },
      };

      // Set scheduledAt to 31 minutes from now (deadline is 1 minute from now)
      const scheduledAt = new Date(Date.now() + 31 * 60 * 1000);
      mockMatchRepository.findOne.mockResolvedValue({
        id: matchId,
        homeTeamId: teamId,
        awayTeamId: 'other-id',
        scheduledAt,
        tacticsLocked: false,
      });

      mockPlayerRepository.find.mockResolvedValue([
        { id: 1001, isGoalkeeper: true },
        { id: 1002, isGoalkeeper: false },
        { id: 1003, isGoalkeeper: false },
        { id: 1004, isGoalkeeper: false },
        { id: 1005, isGoalkeeper: false },
        { id: 1006, isGoalkeeper: false },
        { id: 1007, isGoalkeeper: false },
        { id: 1008, isGoalkeeper: false },
        { id: 1009, isGoalkeeper: false },
        { id: 1010, isGoalkeeper: false },
        { id: 1011, isGoalkeeper: false },
      ]);

      mockTacticsRepository.findOne.mockResolvedValue(null);
      mockTacticsRepository.create.mockReturnValue({
        ...dto,
        id: 'tactics-id',
      });
      mockTacticsRepository.save.mockResolvedValue({
        ...dto,
        id: 'tactics-id',
      });

      const result = await service.submitTactics(matchId, teamId, dto);
      expect(result.formation).toBe('4-4-2');
    });

    /**
     * Regression: tactical event conditions (always / leading / trailing
     * / tied / notLeading / notTrailing) used to be silently stripped by
     * the global ValidationPipe because `SubstitutionDto` had no
     * `condition` field, which made every sub fire regardless of score.
     * The engine's `shouldFire` now receives the right gate. This test
     * pins the wire-to-DB contract:
     *   wire { condition: 'trailing' } → substitutionsV2[0].condition === 'trailing'
     * and also pins the forwarder's allowlist (unknown values are dropped
     * so a future typo / stale FE build can't poison the row).
     */
    it('should forward substitution condition to substitutionsV2', async () => {
      const matchId = 'match-id';
      const teamId = 'team-id';
      const dto: SubmitTacticsReqDto = {
        teamId,
        formation: '4-3-3',
        lineup: {
          GK: 1001,
          CBL: 1002,
          CBR: 1003,
          LB: 1004,
          RB: 1005,
          CML: 1006,
          CMR: 1007,
          LW: 1008,
          RW: 1009,
          CF: 1010,
        },
        substitutions: [
          { minute: 60, out: 1006, in: 1011, condition: 'trailing' as any },
          { minute: 75, out: 1008, in: 1012 }, // no condition → always
          { minute: 80, out: 1010, in: 1013, condition: 'leading' as any },
        ],
      };

      mockMatchRepository.findOne.mockResolvedValue({
        id: matchId,
        homeTeamId: teamId,
        scheduledAt: new Date(Date.now() + 31 * 60 * 1000),
        tacticsLocked: false,
      });

      mockPlayerRepository.find.mockResolvedValue(
        Array.from({ length: 13 }, (_, i) => ({
          id: 1001 + i,
          isGoalkeeper: i === 0,
        })),
      );
      mockTacticsRepository.findOne.mockResolvedValue(null);
      // Reset create/save mocks so the previous "should succeed" test's
      // `mockResolvedValue({...dto, id: 'tactics-id'})` doesn't shadow
      // this test's payload. `mock.calls` is also reset so the index
      // `[0]` below reads this test's save call only.
      mockTacticsRepository.create.mockReset();
      mockTacticsRepository.save.mockReset();
      mockTacticsRepository.create.mockImplementation((payload) => ({
        ...payload,
        id: 'tactics-id',
      }));
      mockTacticsRepository.save.mockImplementation(async (payload) => payload);

      await service.submitTactics(matchId, teamId, dto);

      // The save call is the source of truth — verify what landed in the row.
      const saved = mockTacticsRepository.save.mock.calls[0][0] as {
        substitutionsV2: Array<{
          minute: number;
          out: number;
          in: number;
          condition?: string;
        }>;
      };
      expect(saved.substitutionsV2).toEqual([
        { minute: 60, out: 1006, in: 1011, condition: 'trailing' },
        { minute: 75, out: 1008, in: 1012 }, // condition dropped — equivalent to 'always'
        { minute: 80, out: 1010, in: 1013, condition: 'leading' },
      ]);
    });

    /**
     * Unknown condition values are NOT forwarded — defensive against a
     * future FE build that ships a typo, or an old client that still
     * sends a name we renamed. The engine treats `undefined` as `always`,
     * which is the safe default.
     */
    it('should drop unknown substitution conditions instead of persisting them', async () => {
      const matchId = 'match-id';
      const teamId = 'team-id';
      const dto: SubmitTacticsReqDto = {
        teamId,
        formation: '4-3-3',
        lineup: {
          GK: 1001,
          CBL: 1002,
          CBR: 1003,
          LB: 1004,
          RB: 1005,
          CML: 1006,
          CMR: 1007,
          LW: 1008,
          RW: 1009,
          CF: 1010,
        },
        substitutions: [
          // Bypasses DTO validation only if the wire payload were tampered
          // with directly. The service-layer gate is the last line of
          // defence; the DTO would normally reject this in production.
          { minute: 60, out: 1006, in: 1011, condition: 'winning' as any },
        ],
      };

      mockMatchRepository.findOne.mockResolvedValue({
        id: matchId,
        homeTeamId: teamId,
        scheduledAt: new Date(Date.now() + 31 * 60 * 1000),
        tacticsLocked: false,
      });
      mockPlayerRepository.find.mockResolvedValue(
        Array.from({ length: 12 }, (_, i) => ({
          id: 1001 + i,
          isGoalkeeper: i === 0,
        })),
      );
      mockTacticsRepository.findOne.mockResolvedValue(null);
      mockTacticsRepository.create.mockReset();
      mockTacticsRepository.save.mockReset();
      mockTacticsRepository.create.mockImplementation((payload) => ({
        ...payload,
        id: 'tactics-id',
      }));
      mockTacticsRepository.save.mockImplementation(async (payload) => payload);

      await service.submitTactics(matchId, teamId, dto);

      const saved = mockTacticsRepository.save.mock.calls[0][0] as {
        substitutionsV2: Array<{ condition?: string }>;
      };
      expect(saved.substitutionsV2?.[0].condition).toBeUndefined();
    });
  });

  describe('validateTeamOwnership', () => {
    it('should return true if user owns team', async () => {
      mockTeamRepository.findOne.mockResolvedValue({
        id: 'team-id',
        userId: 'user-id',
      });
      const result = await service.validateTeamOwnership('user-id', 'team-id');
      expect(result).toBe(true);
    });

    it('should throw ForbiddenException if user does not own team', async () => {
      mockTeamRepository.findOne.mockResolvedValue(null);
      await expect(
        service.validateTeamOwnership('user-id', 'team-id'),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  /**
   * Source-level tripwire. The `findAll` QueryBuilder
   * MUST `leftJoinAndSelect('match.stadium', 'stadium')`,
   * because `mapToResDto` reads `match.stadium?.name` to
   * produce the FE's `venue` field. Pre-fix, `findAll`
   * only joined `homeTeam` / `awayTeam` / `league` and
   * the dashboard's "next match" card always rendered
   * "TBD" even when `match.stadiumId` was populated by
   * the schedule generator (commit `79ee912`).
   *
   * The behavioural path is covered by the live
   * integration test (`pnpm --filter api test:e2e`
   * with a real DB); the source-level check below
   * pins the contract so a future "let me drop an
   * unused join" simplification doesn't silently
   * bring back the TBD bug.
   */
  describe('source-level: findAll joins match.stadium (venue field)', () => {
    it('findAll QueryBuilder must leftJoinAndSelect match.stadium', () => {
      const fs = require('fs');
      const path = require('path');
      const source = fs.readFileSync(
        path.join(__dirname, 'match.service.ts'),
        'utf8',
      );
      // Strip comments so a docstring explaining the
      // join (e.g. "the FE's venue field is non-null
      // because of this join") doesn't trip the test
      // on its own prose.
      const code = source
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/.*$/gm, '');
      // Find the `findAll` method body. The simplest
      // marker is the QueryBuilder construction; assert
      // that within ~5 lines of `createQueryBuilder('match')`,
      // a `leftJoinAndSelect('match.stadium'` exists.
      const qbIdx = code.indexOf("createQueryBuilder('match')");
      expect(qbIdx).toBeGreaterThan(-1);
      // Look at the next 1500 chars of code (enough to
      // cover all the joins + filters).
      const slice = code.slice(qbIdx, qbIdx + 1500);
      expect(slice).toMatch(/leftJoinAndSelect\(\s*['"]match\.stadium['"]/);
    });
  });

  /**
   * Source-level tripwire. Every `matchId` / `id` path
   * param on `MatchController` must be wrapped with
   * `ParseUUIDPipe`. Pre-fix, a non-uuid value
   * (`"synthetic-id"` from a Playwright test placeholder
   * URL `/en/matches/synthetic-id/tactics`) was passed
   * straight to the SQL query, which PG rejected with
   * `invalid input syntax for type uuid` and a 500.
   *
   * The fix uses Nest's built-in `ParseUUIDPipe` so a
   * non-uuid param returns 400 BEFORE the SQL query.
   * That's both the correct HTTP code and what the FE
   * test expects ("the page will fail to load and
   * show error state, which is OK" — see
   * `web/test/tactics-editor.spec.ts:81`).
   *
   * Source-level because the alternative is a full
   * e2e stack (the controller, the routing, the pipe)
   * which the unit suite doesn't exercise; the contract
   * is "every matchId-param endpoint is parseUUID'd"
   * and a regex check on the file pins it.
   */
  describe('source-level: matchId / id params are ParseUUIDPipe-validated', () => {
    it('every @Param with matchId or id name is wrapped in ParseUUIDPipe', () => {
      const fs = require('fs');
      const path = require('path');
      const source = fs.readFileSync(
        path.join(__dirname, 'match.controller.ts'),
        'utf8',
      );
      // Strip comments so a docstring example
      // ("@Param('id') id: string") doesn't trip the
      // test on its own prose.
      const code = source
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/.*$/gm, '');

      // Each `@Param('matchId'...)` or `@Param('id'...)`
      // param must include `ParseUUIDPipe` as the second
      // argument. We assert this for every match.
      // The regex looks for `@Param('matchId', ParseUUIDPipe)`
      // or `@Param('id', ParseUUIDPipe)`. The decorator
      // might wrap multi-line; we collapse whitespace
      // to be regex-safe.
      const normalised = code.replace(/\s+/g, ' ');

      // Find every `@Param('matchId'...)` and `@Param('id'...)`
      // occurrence and assert the pipe is there.
      const paramRegex = /@Param\(\s*['"](matchId|id)['"]\s*,?\s*([^)]*)\)/g;
      const matches = [...normalised.matchAll(paramRegex)];
      expect(matches.length).toBeGreaterThan(0);
      for (const m of matches) {
        const argList = m[2].trim();
        expect(argList).toMatch(/ParseUUIDPipe/);
      }
    });
  });

  describe('morale, matchAttitude & 7-tier fanExpectation', () => {
    it('rejects non-normal matchAttitude on friendly or youth matches', async () => {
      const friendlyMatch = {
        id: 'm-friendly',
        type: MatchType.FRIENDLY,
        isYouth: false,
        status: 'scheduled',
        scheduledAt: new Date(Date.now() + 3_600_000 * 4),
        homeTeamId: 'team-1',
        awayTeamId: 'team-2',
      } as unknown as MatchEntity;
      mockMatchRepository.findOne.mockResolvedValueOnce(friendlyMatch);
      mockTeamRepository.findOne.mockResolvedValueOnce({
        id: 'team-1',
        userId: 'user-1',
      });

      const dto = {
        teamId: 'team-1',
        formation: '4-4-2',
        lineup: { GK: 1 },
        matchAttitude: 'all_out',
      } as unknown as SubmitTacticsReqDto;

      await expect(
        service.submitTactics('m-friendly', 'team-1', dto),
      ).rejects.toThrow(BadRequestException);
    });

    it('includes rounded powerRating, floors moraleLevel, and never exposes matchAttitude or raw float morale', () => {
      const baseMatch = {
        id: 'm-1',
        type: MatchType.LEAGUE,
        isYouth: false,
        status: 'scheduled',
        scheduledAt: new Date(),
        homeTeamId: 't-1',
        awayTeamId: 't-2',
        homeTeam: {
          id: 't-1',
          name: 'Home',
          morale: 7.89,
          rosterPower: 620,
          perfDelta: 20,
        },
        awayTeam: {
          id: 't-2',
          name: 'Away',
          morale: 4.95,
          rosterPower: 500,
          perfDelta: 0,
        },
      } as unknown as MatchEntity;

      const preMatchDto = (service as any).mapToResDto(baseMatch);
      expect(preMatchDto.homeTeam.moraleLevel).toBe(7);
      expect(preMatchDto.awayTeam.moraleLevel).toBe(4);
      expect(preMatchDto.homeTeam.powerRating).toBe(640);
      expect(preMatchDto.awayTeam.powerRating).toBe(500);
      expect((preMatchDto.homeTeam as any).morale).toBeUndefined();
      expect((preMatchDto.homeTeam as any).rosterPower).toBeUndefined();
      expect(preMatchDto.homeFanExpectation).toBeDefined();
      expect(preMatchDto.awayFanExpectation).toBeDefined();
      expect((preMatchDto as any).homeMatchAttitude).toBeUndefined();
      expect((preMatchDto as any).awayMatchAttitude).toBeUndefined();

      const completedDto = (service as any).mapToResDto({
        ...baseMatch,
        status: 'completed',
      });
      expect((completedDto as any).homeMatchAttitude).toBeUndefined();
      expect((completedDto as any).awayMatchAttitude).toBeUndefined();
    });
  });
});
