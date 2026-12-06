import {
  PlayerEntity,
  TacticsPresetEntity,
  TeamAcademyEntity,
  TeamTacticCode,
  YouthPlayerEntity,
} from '@goalxi/database';
import { BadRequestException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { CreatePresetReqDto } from './dto/create-preset.req.dto';
import { PresetService } from './preset.service';
import { DefensiveLine, PitchWidth } from './types/tactical-dimensions';

describe('PresetService', () => {
  let service: PresetService;

  const mockPresetRepository = {
    find: jest.fn(),
    findOne: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
    update: jest.fn(),
    remove: jest.fn(),
  };

  const mockPlayerRepository = {
    find: jest.fn(),
  };

  const mockAcademyRepository = {
    findOne: jest.fn(),
  };

  const mockYouthPlayerRepository = {
    find: jest.fn(),
  };

  beforeEach(async () => {
    // Clear call history (implementations are re-installed per describe
    // block below) so `not.toHaveBeenCalled()` assertions are local to the
    // test that makes them.
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PresetService,
        {
          provide: getRepositoryToken(TacticsPresetEntity),
          useValue: mockPresetRepository,
        },
        {
          provide: getRepositoryToken(PlayerEntity),
          useValue: mockPlayerRepository,
        },
        {
          provide: getRepositoryToken(TeamAcademyEntity),
          useValue: mockAcademyRepository,
        },
        {
          provide: getRepositoryToken(YouthPlayerEntity),
          useValue: mockYouthPlayerRepository,
        },
      ],
    }).compile();

    service = module.get<PresetService>(PresetService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('create', () => {
    it('should create a preset', async () => {
      const teamId = 1;
      const dto: CreatePresetReqDto = {
        name: 'Preset 1',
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

      mockPresetRepository.findOne.mockResolvedValue(null); // No existing name
      mockPresetRepository.create.mockReturnValue({
        ...dto,
        id: 10,
        teamId,
      });
      mockPresetRepository.save.mockResolvedValue({
        ...dto,
        id: 10,
        teamId,
      });

      const result = await service.create(teamId, dto);
      expect(result.id).toBe(10);
    });

    it('should fail if name exists', async () => {
      const teamId = 1;
      const dto: CreatePresetReqDto = {
        name: 'Existing Name',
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

      mockPresetRepository.findOne.mockResolvedValue({ id: 99 });

      await expect(service.create(teamId, dto)).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe('tactical parameters', () => {
    // Families: CBL+CB → CB×2, LB+RB → FB×2, DMFL → DM, CML → CM,
    // CAML → AM, LW+RW → W×2, CF → CF. Satisfies 防守反击 and 双翼齐飞,
    // but NOT 中路渗透 (needs CM×2, has CM×1).
    const lineup = {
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
    };

    const roster = Object.entries(lineup).map(([slot, id]) => ({
      id,
      isGoalkeeper: slot === 'GK',
    }));

    beforeEach(() => {
      mockPlayerRepository.find.mockResolvedValue(roster);
      mockPresetRepository.findOne.mockResolvedValue(null);
      mockPresetRepository.create.mockImplementation(
        (payload: Record<string, unknown>) => ({ id: 10, ...payload }),
      );
      mockPresetRepository.save.mockImplementation(
        (payload: Record<string, unknown>) => Promise.resolve(payload),
      );
    });

    it('stores all three parameters when they are supplied', async () => {
      const dto: CreatePresetReqDto = {
        name: 'Wings',
        formation: '4-4-2',
        lineup,
        pitchWidth: PitchWidth.WIDE,
        defensiveLine: DefensiveLine.HIGH,
        teamTactic: TeamTacticCode.WINGS,
      };

      const result = await service.create(1, dto);

      expect(result.pitchWidth).toBe(PitchWidth.WIDE);
      expect(result.defensiveLine).toBe(DefensiveLine.HIGH);
      expect(result.teamTactic).toBe(TeamTacticCode.WINGS);
    });

    it('uses the neutral values when the parameters are omitted', async () => {
      const dto: CreatePresetReqDto = {
        name: 'Plain',
        formation: '4-4-2',
        lineup,
      };

      const result = await service.create(1, dto);

      expect(result.pitchWidth).toBe(PitchWidth.BALANCED);
      expect(result.defensiveLine).toBe(DefensiveLine.MID);
      expect(result.teamTactic).toBeNull();
    });

    it('allows any team tactic with any valid lineup (no 4-slot gate)', async () => {
      const dto: CreatePresetReqDto = {
        name: 'Flexible',
        formation: '4-4-2',
        lineup,
        teamTactic: TeamTacticCode.CENTRAL,
      };

      const result = await service.create(1, dto);
      expect(result.teamTactic).toBe(TeamTacticCode.CENTRAL);
      expect(mockPresetRepository.save).toHaveBeenCalled();
    });

    it('leaves stored parameters alone when an update omits them', async () => {
      mockPresetRepository.findOne.mockResolvedValue({
        id: 10,
        teamId: 1,
        name: 'Wings',
        isDefault: false,
        pitchWidth: PitchWidth.WIDE,
        defensiveLine: DefensiveLine.HIGH,
        teamTactic: TeamTacticCode.WINGS,
        lineupV2: lineup,
      });

      const result = await service.update(1, 10, {
        isDefault: false,
      });

      expect(result.pitchWidth).toBe(PitchWidth.WIDE);
      expect(result.defensiveLine).toBe(DefensiveLine.HIGH);
      expect(result.teamTactic).toBe(TeamTacticCode.WINGS);
    });

    it('clears the team tactic when null is sent explicitly', async () => {
      mockPresetRepository.findOne.mockResolvedValue({
        id: 10,
        teamId: 1,
        name: 'Wings',
        isDefault: false,
        pitchWidth: PitchWidth.WIDE,
        defensiveLine: DefensiveLine.HIGH,
        teamTactic: TeamTacticCode.WINGS,
        lineupV2: lineup,
      });

      const result = await service.update(1, 10, {
        teamTactic: null,
      });

      expect(result.teamTactic).toBeNull();
      // The other two survive a tactics-only edit.
      expect(result.pitchWidth).toBe(PitchWidth.WIDE);
    });

    it('allows updating the lineup freely while keeping the stored tactic', async () => {
      mockPresetRepository.findOne.mockResolvedValue({
        id: 10,
        teamId: 1,
        name: 'Wings',
        isDefault: false,
        pitchWidth: PitchWidth.BALANCED,
        defensiveLine: DefensiveLine.MID,
        teamTactic: TeamTacticCode.WINGS,
        lineupV2: lineup,
      });

      const wingless: Record<string, number> = { ...lineup };
      delete wingless['LW'];
      delete wingless['RW'];
      wingless['CM'] = 1012;
      wingless['CMR'] = 1013;

      mockPlayerRepository.find.mockResolvedValue([
        ...roster,
        { id: 1012, isGoalkeeper: false },
        { id: 1013, isGoalkeeper: false },
      ]);

      const result = await service.update(1, 10, { lineup: wingless });
      expect(result.teamTactic).toBe(TeamTacticCode.WINGS);
      expect(mockPresetRepository.save).toHaveBeenCalled();
    });
  });

  describe('delete', () => {
    it('should delete a preset', async () => {
      const teamId = 1;
      const presetId = 10;

      mockPresetRepository.findOne.mockResolvedValue({
        id: presetId,
        teamId,
        isDefault: false,
      });
      mockPresetRepository.remove.mockResolvedValue({});

      await service.delete(teamId, presetId);
      expect(mockPresetRepository.remove).toHaveBeenCalled();
    });

    it('should fail if preset is default', async () => {
      const teamId = 1;
      const presetId = 10;

      mockPresetRepository.findOne.mockResolvedValue({
        id: presetId,
        teamId,
        isDefault: true,
      });

      await expect(service.delete(teamId, presetId)).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe('youth preset isolation', () => {
    const youthLineup = {
      GK: 5001,
      CBL: 5002,
      CB: 5003,
      LB: 5004,
      RB: 5005,
      DMFL: 5006,
      CML: 5007,
      CAML: 5008,
      LW: 5009,
      RW: 5010,
      CF: 5011,
    };

    const youthRoster = Object.entries(youthLineup).map(([slot, id]) => ({
      id,
      isGoalkeeper: slot === 'GK',
    }));

    it('validates youth presets against youth_player and scopes default reset to isYouth=true', async () => {
      mockAcademyRepository.findOne.mockResolvedValue({ id: 77, teamId: 1 });
      mockYouthPlayerRepository.find.mockResolvedValue(youthRoster);
      mockPresetRepository.findOne.mockResolvedValue(null);
      mockPresetRepository.create.mockImplementation(
        (payload: Record<string, unknown>) => ({ id: 20, ...payload }),
      );
      mockPresetRepository.save.mockImplementation(
        (payload: Record<string, unknown>) => Promise.resolve(payload),
      );

      const created = await service.create(1, {
        name: 'Youth 4-4-2',
        formation: '4-4-2',
        lineup: youthLineup,
        isDefault: true,
        isYouth: true,
      });

      expect(created.isYouth).toBe(true);
      expect(mockPlayerRepository.find).not.toHaveBeenCalled();
      expect(mockYouthPlayerRepository.find).toHaveBeenCalledWith({
        where: { academyId: 77 },
        select: ['id', 'isGoalkeeper'],
      });
      expect(mockPresetRepository.update).toHaveBeenCalledWith(
        { teamId: 1, isYouth: true, isDefault: true },
        { isDefault: false },
      );
    });

    it('filters findAll by isYouth flag', async () => {
      mockPresetRepository.find.mockResolvedValue([]);
      await service.findAll(1, true);
      expect(mockPresetRepository.find).toHaveBeenCalledWith({
        where: { teamId: 1, isYouth: true },
        order: { isDefault: 'DESC', createdAt: 'DESC' },
      });
    });
  });
});
