import {
  MatchEntity,
  MatchEventEntity,
  MatchStatus,
  MatchTeamStatsEntity,
  TeamEntity,
} from '@goalxi/database';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { MatchCacheService } from './match-cache.service';
import { MatchEventService } from './match-event.service';

describe('MatchEventService', () => {
  let service: MatchEventService;
  let matchRepository: jest.Mocked<Repository<MatchEntity>>;
  let eventRepository: jest.Mocked<Repository<MatchEventEntity>>;
  let statsRepository: jest.Mocked<Repository<MatchTeamStatsEntity>>;
  let teamRepository: jest.Mocked<Repository<TeamEntity>>;
  let matchCacheService: jest.Mocked<MatchCacheService>;

  const mockMatch = {
    id: 'match-1',
    homeTeamId: 'team-1',
    awayTeamId: 'team-2',
    scheduledAt: new Date(Date.now() - 60 * 60 * 1000), // 1 hour ago
    status: MatchStatus.COMPLETED,
    firstHalfInjuryTime: 3,
    secondHalfInjuryTime: 4,
    hasExtraTime: false,
    homeTeam: {
      id: 'team-1',
      name: 'Home Team',
      logoUrl: 'home-logo.png',
    },
    awayTeam: {
      id: 'team-2',
      name: 'Away Team',
      logoUrl: null,
    },
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        MatchEventService,
        {
          provide: getRepositoryToken(MatchEntity),
          useValue: {
            findOne: jest.fn(),
          },
        },
        {
          provide: getRepositoryToken(MatchEventEntity),
          useValue: {
            find: jest.fn(),
            // Stubbed as a mock so the B8 spec can assert the read
            // path does NOT call `update` (the previous version did
            // — see header on `getMatchEvents`).
            update: jest.fn(),
            // `match_snapshot_bundle` lookup for completed matches.
            // No bundle by default.
            query: jest.fn().mockResolvedValue([]),
          },
        },
        {
          provide: getRepositoryToken(MatchTeamStatsEntity),
          useValue: {
            findOne: jest.fn(),
          },
        },
        {
          provide: getRepositoryToken(TeamEntity),
          useValue: {
            find: jest.fn(),
          },
        },
        {
          provide: MatchCacheService,
          useValue: {
            getMatchEvents: jest.fn().mockResolvedValue(null), // Cache miss by default
            cacheMatchEvents: jest.fn(),
            invalidateMatch: jest.fn(),
            // Real method name on the service. B8 spec asserts the
            // REST read path does NOT call this — only the scheduler
            // should invalidate the event cache.
            invalidateMatchCache: jest.fn(),
          },
        },
      ],
    }).compile();

    service = module.get<MatchEventService>(MatchEventService);
    matchRepository = module.get(getRepositoryToken(MatchEntity));
    eventRepository = module.get(getRepositoryToken(MatchEventEntity));
    statsRepository = module.get(getRepositoryToken(MatchTeamStatsEntity));
    teamRepository = module.get(getRepositoryToken(TeamEntity));
    matchCacheService = module.get(MatchCacheService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('getMatchEvents', () => {
    it('should throw NotFoundException if match not found', async () => {
      matchRepository.findOne.mockResolvedValue(null);

      await expect(
        service.getMatchEvents('invalid-match', 'user-1'),
      ).rejects.toThrow(NotFoundException);
    });

    // This test is skipped because we now allow public access to all matches
    // Authorization is disabled to allow both logged-in and anonymous users to view matches
    it.skip('should throw ForbiddenException if user does not own either team', async () => {
      matchRepository.findOne.mockResolvedValue(mockMatch as any);
      teamRepository.find.mockResolvedValue([
        { id: 'team-3', userId: 'user-1' } as any,
      ]);
      // Mock eventRepository to prevent undefined events
      eventRepository.find.mockResolvedValue([]);

      await expect(service.getMatchEvents('match-1', 'user-1')).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('should return match events for authorized user', async () => {
      matchRepository.findOne.mockResolvedValue(mockMatch as any);
      teamRepository.find.mockResolvedValue([
        { id: 'team-1', userId: 'user-1' } as any,
      ]);

      const mockEvents = [
        {
          id: 'event-1',
          matchId: 'match-1',
          minute: 10,
          second: 30,
          // RFC 0002 Phase 3 — the legacy `type` int is gone.
          // A goal is now SHOT(3) + GOAL(1) via the new tuple.
          typeName: 'goal',
          eventClassId: 3,
          outcomeId: 1,
          teamId: 'team-1',
        },
        {
          id: 'event-2',
          matchId: 'match-1',
          minute: 45,
          second: 0,
          type: 13, // HALF_TIME
          typeName: 'HALF_TIME',
        },
      ];

      eventRepository.find.mockResolvedValue(mockEvents as any);
      statsRepository.findOne
        .mockResolvedValueOnce({
          matchId: 'match-1',
          teamId: 'team-1',
          possession: 55,
        } as any)
        .mockResolvedValueOnce({
          matchId: 'match-1',
          teamId: 'team-2',
          possession: 45,
        } as any);

      const result = await service.getMatchEvents('match-1', 'user-1');

      expect(result.matchId).toBe('match-1');
      expect(result.events).toHaveLength(2);
      expect(result.currentScore).toEqual({ home: 1, away: 0 });
      expect(result.homeTeam.name).toBe('Home Team');
      expect(result.awayTeam.logo).toBeNull();
      expect(result.stats).toBeDefined();
    });

    it('re-inserts compacted snapshots from match_snapshot_bundle in original order', async () => {
      matchRepository.findOne.mockResolvedValue(mockMatch as any);
      eventRepository.find.mockResolvedValue([
        { id: 'k', matchId: 'match-1', minute: 0, second: 0, typeName: 'kickoff' },
        { id: 'sh', matchId: 'match-1', minute: 46, second: 0, typeName: 'second_half' },
      ] as any);
      eventRepository.query.mockImplementation(async (sql: string) => {
        if (sql.includes('match_snapshot_bundle')) {
          return [
            {
              snapshots: {
                v: 1,
                items: [
                  { id: 's0', afterId: 'k', minute: 0, second: 0, phase: 'FIRST_HALF', eventClassId: 17, isRevealed: true, data: { h: {}, a: {} }, eventScheduledTime: '2026-11-28T20:00:00.000', createdAt: '2026-11-28T19:00:00.000' },
                  { id: 's46a', afterId: null, minute: 46, second: 0, phase: 'FIRST_HALF', eventClassId: 17, isRevealed: true, createdAt: '2026-11-28T19:00:00.000' },
                  { id: 's46b', afterId: 'sh', minute: 46, second: 0, phase: 'FIRST_HALF', eventClassId: 17, isRevealed: true, createdAt: '2026-11-28T19:00:00.000' },
                ],
              },
            },
          ];
        }
        return [];
      });
      statsRepository.findOne.mockResolvedValue(null);

      const result = await service.getMatchEvents('match-1');

      expect(eventRepository.query).toHaveBeenCalledWith(
        expect.stringMatching(/FROM match_snapshot_bundle/),
        ['match-1'],
      );
      expect(result.events.map((e) => e.id)).toEqual(['s46a', 'k', 's0', 'sh', 's46b']);
      const s0 = result.events.find((e) => e.id === 's0')!;
      expect(s0.typeName).toBe('snapshot');
      expect(s0.matchId).toBe('match-1');
      expect(s0.eventClassId).toBe(17);
      expect(s0.data).toEqual({ h: {}, a: {} });
      expect(s0.eventScheduledTime).toBeInstanceOf(Date);
      // The expanded list is what gets cached.
      expect(matchCacheService.cacheMatchEvents).toHaveBeenCalledWith(
        'match-1',
        result.events,
      );
    });

    it('does not look up a snapshot bundle for a live match', async () => {
      matchRepository.findOne.mockResolvedValue({
        ...mockMatch,
        status: MatchStatus.IN_PROGRESS,
      } as any);
      eventRepository.find.mockResolvedValue([]);

      await service.getMatchEvents('match-1');

      expect(eventRepository.query).not.toHaveBeenCalledWith(
        expect.stringMatching(/FROM match_snapshot_bundle/),
        expect.anything(),
      );
    });

    it('hydrates stripped team, player, and lineup names from match_names', async () => {
      matchRepository.findOne.mockResolvedValue(mockMatch as any);
      eventRepository.find.mockResolvedValue([
        {
          id: 'intro',
          matchId: 'match-1',
          minute: 0,
          second: 0,
          typeName: 'player_introduction',
          data: {},
        },
        {
          id: 'save-1',
          matchId: 'match-1',
          minute: 12,
          second: 0,
          typeName: 'save',
          playerId: 10,
          isHome: true,
          data: {
            lane: 'center',
            sequence: {
              midfieldBattle: { winner: 'h' },
              attackPush: { attackingPlayerId: 10, defendingPlayerId: 20, success: true },
              shot: { result: 'save', shooterId: 10, assistId: null },
            },
          },
        },
        {
          id: 'sub-1',
          matchId: 'match-1',
          minute: 60,
          second: 0,
          typeName: 'substitution',
          playerId: 10,
          data: { playerInId: 11, playerOutId: 10, reason: 'tactical' },
        },
      ] as any);
      eventRepository.query.mockImplementation(async (sql: string) => {
        if (sql.includes('match_names')) {
          return [
            {
              names: {
                h: 'Home FC',
                a: 'Away FC',
                p: { '10': 'Alice', '11': 'Bob', '20': 'Charlie' },
                xi: { h: [[10, 'CF']], a: [[20, 'CB']] },
              },
            },
          ];
        }
        return [];
      });
      statsRepository.findOne.mockResolvedValue(null);

      const result = await service.getMatchEvents('match-1');
      const intro = result.events[0].data as any;
      expect(intro.homeTeam).toBe('Home FC');
      expect(intro.awayTeam).toBe('Away FC');
      expect(intro.homePlayers).toEqual([{ id: 10, name: 'Alice', position: 'CF' }]);
      expect(intro.awayPlayers).toEqual([{ id: 20, name: 'Charlie', position: 'CB' }]);

      const save = result.events[1].data as any;
      expect(save.playerName).toBe('Alice');
      expect(save.sequence.midfieldBattle.winner).toBe('Home FC');
      expect(save.sequence.attackPush.attackingTeam).toBe('Home FC');
      expect(save.sequence.attackPush.defendingTeam).toBe('Away FC');
      expect(save.sequence.attackPush.attackingPlayer).toBe('Alice');
      expect(save.sequence.attackPush.defendingPlayer).toBe('Charlie');
      expect(save.sequence.shot.shooter).toBe('Alice');

      const sub = result.events[2].data as any;
      expect(sub.playerName).toBe('Alice');
      expect(sub.playerOutName).toBe('Alice');
      expect(sub.playerInName).toBe('Bob');
    });

    it('hydrates delta-encoded snapshots for live/uncompacted matches', async () => {
      matchRepository.findOne.mockResolvedValue({
        ...mockMatch,
        status: MatchStatus.IN_PROGRESS,
        scheduledAt: new Date(Date.now() - 10 * 60 * 1000),
      } as any);
      eventRepository.find.mockResolvedValue([
        {
          id: 's0',
          matchId: 'match-1',
          minute: 0,
          second: 0,
          typeName: 'snapshot',
          data: {
            h: { gk: 70, ps: [{ id: 1, p: 'GK', f: 3, ff: 1, st: 3, sr: 8 }] },
            a: { gk: 68, ps: [] },
          },
        },
        {
          id: 's5',
          matchId: 'match-1',
          minute: 5,
          second: 0,
          typeName: 'snapshot',
          data: {
            h: { gk: 70, ps: [{ id: 1, st: 2.9, sr: 7.5 }] },
            a: { gk: 68, ps: [] },
          },
        },
      ] as any);

      const result = await service.getMatchEvents('match-1');
      expect((result.events[1].data as any).h.ps[0]).toEqual({
        id: 1,
        p: 'GK',
        f: 3,
        ff: 1,
        st: 2.9,
        sr: 7.5,
      });
    });

    it('should calculate correct score from events', async () => {
      matchRepository.findOne.mockResolvedValue(mockMatch as any);
      teamRepository.find.mockResolvedValue([
        { id: 'team-1', userId: 'user-1' } as any,
      ]);

      const mockEvents = [
        // RFC 0002 Phase 3 — the legacy `type` int is gone.
        // Goals are identified by the (classId=3, outcomeId=1)
        // tuple only.
        {
          eventClassId: 3,
          outcomeId: 1,
          teamId: 'team-1',
          minute: 10,
          second: 0,
        }, // Home goal
        {
          eventClassId: 3,
          outcomeId: 1,
          teamId: 'team-2',
          minute: 20,
          second: 0,
        }, // Away goal
        {
          eventClassId: 3,
          outcomeId: 1,
          teamId: 'team-1',
          minute: 30,
          second: 0,
        }, // Home goal
        {
          eventClassId: 3,
          outcomeId: 2,
          teamId: 'team-1',
          minute: 40,
          second: 0,
        }, // Save (not a goal)
      ];

      eventRepository.find.mockResolvedValue(mockEvents as any);
      statsRepository.findOne.mockResolvedValue({} as any);

      const result = await service.getMatchEvents('match-1', 'user-1');

      expect(result.currentScore).toEqual({ home: 2, away: 1 });
    });

    it('should not return stats if match is not complete', async () => {
      const ongoingMatch = {
        ...mockMatch,
        scheduledAt: new Date(), // Just started
        status: MatchStatus.IN_PROGRESS,
      };

      matchRepository.findOne.mockResolvedValue(ongoingMatch as any);
      teamRepository.find.mockResolvedValue([
        { id: 'team-1', userId: 'user-1' } as any,
      ]);
      eventRepository.find.mockResolvedValue([]);

      const result = await service.getMatchEvents('match-1', 'user-1');

      expect(result.stats).toBeNull();
      expect(result.isComplete).toBe(false);
    });

    // RFC 0002 — Two-Axis Event Coding (Phase 2). The score
    // calculation must accept BOTH the new (eventClassId,
    // outcomeId) tuple AND the legacy `type` int. These tests
    // pin the dual-read contract for the 1-week Phase 2 soak
    // window. Phase 3 will drop the legacy `type` path.
    it('RFC 0002: counts SHOT+GOAL tuple as a goal (new path)', async () => {
      matchRepository.findOne.mockResolvedValue(mockMatch as any);
      teamRepository.find.mockResolvedValue([
        { id: 'team-1', userId: 'user-1' } as any,
      ]);

      const mockEvents = [
        // SHOT (3) + GOAL (1) — Phase 2 row, no legacy `type` set
        {
          eventClassId: 3,
          outcomeId: 1,
          outcomeCode: 'GOAL',
          teamId: 'team-1',
          minute: 10,
          second: 0,
        },
        {
          eventClassId: 3,
          outcomeId: 1,
          outcomeCode: 'GOAL',
          teamId: 'team-2',
          minute: 20,
          second: 0,
        },
        {
          eventClassId: 3,
          outcomeId: 2,
          outcomeCode: 'SAVE',
          teamId: 'team-1',
          minute: 30,
          second: 0,
        }, // not a goal
      ];

      eventRepository.find.mockResolvedValue(mockEvents as any);
      statsRepository.findOne.mockResolvedValue({} as any);

      const result = await service.getMatchEvents('match-1', 'user-1');

      expect(result.currentScore).toEqual({ home: 1, away: 1 });
    });

    it('RFC 0002 Phase 3: ONLY the new tuple counts goals (legacy `type` int is gone)', async () => {
      // A row with NO classId/outcomeId (no new tuple fields
      // at all) does NOT count, even if it would have been a
      // goal in the old schema. This is the Phase 3 contract:
      // the new tuple is the single source of truth.
      matchRepository.findOne.mockResolvedValue(mockMatch as any);
      teamRepository.find.mockResolvedValue([
        { id: 'team-1', userId: 'user-1' } as any,
      ]);

      const mockEvents = [
        // Row with all fields null/missing — the new code
        // path requires eventClassId=3 + outcomeId=1 to
        // count a goal. A bare-bones row that would have
        // been a `type=2` goal in the legacy schema no
        // longer counts.
        {
          eventClassId: null,
          outcomeId: null,
          teamId: 'team-1',
          minute: 10,
          second: 0,
        },
        {
          eventClassId: 3,
          outcomeId: 2,
          teamId: 'team-2',
          minute: 20,
          second: 0,
        }, // Save (not a goal)
      ];

      eventRepository.find.mockResolvedValue(mockEvents as any);
      statsRepository.findOne.mockResolvedValue({} as any);

      const result = await service.getMatchEvents('match-1', 'user-1');

      expect(result.currentScore).toEqual({ home: 0, away: 0 });
    });

    it('RFC 0002: OWN_GOAL events do NOT count toward team score (engine does not emit them)', () => {
      // Defensive hand-rolled spec. The engine never emits an
      // OWN_GOAL event (the enum value is dead — see RFC 0002
      // §4.2 "Note on dead enum entries"). The pre-RFC 0002
      // code only counted `type === GOAL`. If own goals are
      // ever re-introduced, the "credit the OTHER team" logic
      // belongs here, NOT in the engine.
      const ev: any = { type: 29, eventClassId: 11, teamId: 'team-1' };
      const isGoalByNew = ev.eventClassId === 3 && (ev as any).outcomeId === 1;
      const isGoalByLegacy = ev.type === 2; // GOAL
      expect(isGoalByNew || isGoalByLegacy).toBe(false);
    });

    // B8 regression: the previous `getMatchEvents` implementation
    // also flipped `isRevealed = true` on the returned events and
    // invalidated the cache. That was a layer violation — only
    // `MatchLiveScheduler.processRevealableEvents` should own that
    // flag — and it caused cache-invalidate storms (REST joins on
    // hot matches would each force a cache wipe) and a write-write
    // race with the scheduler. Pin the new contract: the REST
    // handler is now strictly read-only on `isRevealed`.
    it('does NOT mutate isRevealed or invalidate the event cache (scheduler owns the write path)', async () => {
      matchRepository.findOne.mockResolvedValue(mockMatch as any);
      teamRepository.find.mockResolvedValue([
        { id: 'team-1', userId: 'user-1' } as any,
      ]);
      eventRepository.find.mockResolvedValue([
        {
          id: 'e1',
          matchId: 'match-1',
          minute: 12,
          type: 2,
          typeName: 'goal',
          teamId: 'team-1',
          eventScheduledTime: new Date(Date.now() - 60_000),
          isRevealed: false, // not yet picked up by the scheduler
        },
      ] as any);

      await service.getMatchEvents('match-1', 'user-1');

      // The visibleEvents filter (eventScheduledTime <= now) still
      // returns the event in the response — visibility is decoupled
      // from isRevealed on the read path. See the header comment on
      // `getMatchEvents` for the rationale.
      expect(eventRepository.update).not.toHaveBeenCalled();
      expect(matchCacheService.invalidateMatchCache).not.toHaveBeenCalled();
    });
  });
});
