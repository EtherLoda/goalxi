import {
  stripPlayerFromTacticsRecord,
  stripPlayerFromTeamTactics,
} from './tactics-player-cleanup';
import { MatchTacticsEntity } from '../entities/match-tactics.entity';
import { TacticsPresetEntity } from '../entities/tactics-preset.entity';

describe('tactics-player-cleanup', () => {
  describe('stripPlayerFromTacticsRecord', () => {
    it('removes the departed player from lineup, bench, subs, moves, and set-piece takers', () => {
      const record: any = {
        lineupV2: { GK: 1, CB: 42, ST: 9, BENCH_CF: 42, BENCH_CM: 15 },
        substitutionsV2: [
          { minute: 60, out: 42, in: 15 },
          { minute: 70, out: 9, in: 42 },
          { minute: 80, out: 9, in: 15 },
        ],
        instructions: {
          moves: [
            { minute: 45, player: 42, position: 'CM' },
            { minute: 50, player: 9, position: 'LW' },
          ],
          tacticChanges: [{ minute: 70, defensiveLine: 'high' }],
        },
        freeKickTakerId: 42,
        penaltyTakerId: 42,
      };

      const changed = stripPlayerFromTacticsRecord(record, 42);

      expect(changed).toBe(true);
      expect(record.lineupV2).toEqual({ GK: 1, ST: 9, BENCH_CM: 15 });
      expect(record.substitutionsV2).toEqual([{ minute: 80, out: 9, in: 15 }]);
      expect(record.instructions).toEqual({
        moves: [{ minute: 50, player: 9, position: 'LW' }],
        tacticChanges: [{ minute: 70, defensiveLine: 'high' }],
      });
      expect(record.freeKickTakerId).toBeNull();
      expect(record.penaltyTakerId).toBeNull();
    });

    it('returns false and leaves record untouched when player is absent', () => {
      const record: any = {
        lineupV2: { GK: 1, ST: 9 },
        substitutionsV2: [{ minute: 80, out: 9, in: 15 }],
        instructions: { moves: [{ minute: 50, player: 9, position: 'LW' }] },
        freeKickTakerId: 9,
        penaltyTakerId: 9,
      };

      expect(stripPlayerFromTacticsRecord(record, 999)).toBe(false);
      expect(record.lineupV2).toEqual({ GK: 1, ST: 9 });
    });
  });

  describe('stripPlayerFromTeamTactics', () => {
    it('updates both presets and unlocked upcoming match_tactics rows', async () => {
      const preset = {
        id: 1,
        teamId: 10,
        isYouth: false,
        lineupV2: { GK: 1, ST: 42 },
        freeKickTakerId: 42,
      };
      const upcomingMatchTactics = {
        id: 2,
        matchId: 500,
        teamId: 10,
        lineupV2: { GK: 1, BENCH_CF: 42 },
        penaltyTakerId: 42,
      };

      const presetRepo = {
        find: jest.fn().mockResolvedValue([preset]),
        save: jest.fn().mockResolvedValue(preset),
      };
      const qb = {
        innerJoin: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getMany: jest.fn().mockResolvedValue([upcomingMatchTactics]),
      };
      const matchTacticsRepo = {
        createQueryBuilder: jest.fn().mockReturnValue(qb),
        save: jest.fn().mockResolvedValue(upcomingMatchTactics),
      };
      const manager = {
        getRepository: jest.fn((entity: unknown) => {
          if (entity === TacticsPresetEntity) return presetRepo;
          if (entity === MatchTacticsEntity) return matchTacticsRepo;
          return null;
        }),
      } as any;

      const result = await stripPlayerFromTeamTactics(manager, 10, 42, false);

      expect(result).toEqual({ presetsUpdated: 1, matchesUpdated: 1 });
      expect(presetRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ lineupV2: { GK: 1 }, freeKickTakerId: null }),
      );
      expect(matchTacticsRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ lineupV2: { GK: 1 }, penaltyTakerId: null }),
      );
    });
  });
});
