import {
  isTeamTacticCode,
  PlayerEntity,
  TacticsPresetEntity,
  TeamAcademyEntity,
  YouthPlayerEntity,
} from '@goalxi/database';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CreatePresetReqDto } from './dto/create-preset.req.dto';
import { PresetResDto } from './dto/preset.res.dto';
import { UpdatePresetReqDto } from './dto/update-preset.req.dto';
import { LineupValidator } from './validators/lineup.validator';

@Injectable()
export class PresetService {
  constructor(
    @InjectRepository(TacticsPresetEntity)
    private readonly presetRepository: Repository<TacticsPresetEntity>,
    @InjectRepository(PlayerEntity)
    private readonly playerRepository: Repository<PlayerEntity>,
    @Optional()
    @InjectRepository(TeamAcademyEntity)
    private readonly academyRepository?: Repository<TeamAcademyEntity>,
    @Optional()
    @InjectRepository(YouthPlayerEntity)
    private readonly youthPlayerRepository?: Repository<YouthPlayerEntity>,
  ) {}

  async findAll(teamId: number, isYouth = false): Promise<PresetResDto[]> {
    const presets = await this.presetRepository.find({
      where: { teamId, isYouth },
      order: { isDefault: 'DESC', createdAt: 'DESC' },
    });

    return presets.map((preset) => this.mapToResDto(preset));
  }

  private async loadSquadForValidation(
    teamId: number,
    isYouth: boolean,
  ): Promise<Array<{ id: number; isGoalkeeper: boolean }>> {
    if (!isYouth) {
      return this.playerRepository.find({
        where: { teamId },
        select: ['id', 'isGoalkeeper'],
      });
    }
    const academy = this.academyRepository
      ? await this.academyRepository.findOne({ where: { teamId } })
      : null;
    if (!academy) {
      throw new BadRequestException('Academy has not been founded yet');
    }
    if (!this.youthPlayerRepository) {
      return [];
    }
    return this.youthPlayerRepository.find({
      where: { academyId: academy.id },
      select: ['id', 'isGoalkeeper'],
    });
  }

  async findOne(teamId: number, presetId: number): Promise<PresetResDto> {
    const preset = await this.presetRepository.findOne({
      where: { id: presetId, teamId },
    });

    if (!preset) {
      throw new NotFoundException(`Preset with ID ${presetId} not found`);
    }

    return this.mapToResDto(preset);
  }

  async create(teamId: number, dto: CreatePresetReqDto): Promise<PresetResDto> {
    const isYouth = Boolean(dto.isYouth);

    // Validate lineup against senior roster or academy youth roster
    const teamPlayers = await this.loadSquadForValidation(teamId, isYouth);
    const teamPlayerIds = teamPlayers.map((p) => p.id);

    // Build the playerId -> isGoalkeeper map so the validator can reject a
    // non-GK player in the GK slot, GKs on the pitch, etc. Without this the
    // create path only ran the membership/slot checks and silently accepted
    // any player in the GK position.
    const playerRoles = new Map<string, boolean>();
    for (const p of teamPlayers) {
      playerRoles.set(String(p.id), p.isGoalkeeper);
    }

    const validation = LineupValidator.validate(
      dto.lineup,
      teamPlayerIds,
      playerRoles,
    );
    if (!validation.valid) {
      throw new BadRequestException(validation.errors.join(', '));
    }

    // Check name uniqueness within the same squad scope (senior vs youth)
    const existingPreset = await this.presetRepository.findOne({
      where: { teamId, isYouth, name: dto.name },
    });

    if (existingPreset) {
      throw new BadRequestException(
        `Preset with name "${dto.name}" already exists for this team`,
      );
    }

    // If isDefault is true, unset other defaults within the same squad scope
    if (dto.isDefault) {
      await this.presetRepository.update(
        { teamId, isYouth, isDefault: true },
        { isDefault: false },
      );
    }

    const normalisedLineup = this.normaliseLineup(dto.lineup);
    const preset = this.presetRepository.create({
      teamId,
      isYouth,
      name: dto.name,
      formation: dto.formation,
      // Persist into the v2 (int-keyed) columns. The legacy jsonb columns
      // are placeholders after the `TacticsPresetLineupToInt` migration and
      // don't hold valid player refs anymore.
      lineup: {} as Record<string, never>,
      lineupV2: normalisedLineup,
      instructions: dto.instructions || null,
      substitutions: null,
      substitutionsV2: this.normaliseSubstitutions(dto.substitutions),
      // The three tactical parameters. A preset is a complete tactical
      // snapshot, so unset dimensions fall back to the same defaults
      // `match_tactics` uses rather than to NULL.
      pitchWidth: dto.pitchWidth || 'balanced',
      defensiveLine: dto.defensiveLine || 'mid',
      teamTactic: dto.teamTactic ?? null,
      freeKickTakerId: this.normaliseSetPieceTaker(
        dto.freeKickTakerId,
        normalisedLineup,
      ),
      penaltyTakerId: this.normaliseSetPieceTaker(
        dto.penaltyTakerId,
        normalisedLineup,
      ),
      isDefault: dto.isDefault || false,
    } as Partial<TacticsPresetEntity>);

    const savedPreset = await this.presetRepository.save(
      preset as TacticsPresetEntity,
    );

    return this.mapToResDto(savedPreset as TacticsPresetEntity);
  }

  async update(
    teamId: number,
    presetId: number,
    dto: UpdatePresetReqDto,
  ): Promise<PresetResDto> {
    const preset = await this.presetRepository.findOne({
      where: { id: presetId, teamId },
    });

    if (!preset) {
      throw new NotFoundException(`Preset with ID ${presetId} not found`);
    }

    const isYouth = Boolean(preset.isYouth);

    // Validate lineup if provided
    if (dto.lineup) {
      const teamPlayers = await this.loadSquadForValidation(teamId, isYouth);
      const teamPlayerIds = teamPlayers.map((p) => p.id);

      // Build the playerId -> isGoalkeeper map so the validator can catch
      // GK-on-outfield-slot and outfield-in-GK mistakes.
      const playerRoles = new Map<string, boolean>();
      for (const p of teamPlayers) {
        playerRoles.set(String(p.id), p.isGoalkeeper);
      }

      const validation = LineupValidator.validate(
        dto.lineup,
        teamPlayerIds,
        playerRoles,
      );
      if (!validation.valid) {
        throw new BadRequestException(validation.errors.join(', '));
      }
    }

    // Check name uniqueness if name is being changed (within same squad scope)
    if (dto.name && dto.name !== preset.name) {
      const existingPreset = await this.presetRepository.findOne({
        where: { teamId, isYouth, name: dto.name },
      });

      if (existingPreset) {
        throw new BadRequestException(
          `Preset with name "${dto.name}" already exists for this team`,
        );
      }
    }

    // If isDefault is being set to true, unset other defaults in the same scope
    if (dto.isDefault && !preset.isDefault) {
      await this.presetRepository.update(
        { teamId, isYouth, isDefault: true },
        { isDefault: false },
      );
    }

    Object.assign(preset, dto);
    preset.isYouth = isYouth;
    // Re-apply v2 normalisation on every update so the int-keyed columns
    // stay in sync regardless of what `Object.assign` wrote to the legacy
    // placeholder columns. This keeps `create` and `update` symmetric.
    if (dto.lineup) {
      preset.lineup = {} as Record<string, never>;
      preset.lineupV2 = this.normaliseLineup(dto.lineup);
    }
    if (dto.substitutions) {
      preset.substitutions = null;
      preset.substitutionsV2 = this.normaliseSubstitutions(dto.substitutions);
    }
    // The three tactical parameters. Explicit per-field guards rather than
    // relying on `Object.assign`: an absent key must leave the stored value
    // alone, and only `teamTactic` treats `null` as a value.
    if (dto.pitchWidth) preset.pitchWidth = dto.pitchWidth;
    if (dto.defensiveLine) preset.defensiveLine = dto.defensiveLine;
    if (dto.teamTactic !== undefined) preset.teamTactic = dto.teamTactic;
    const effectiveLineup = preset.lineupV2 ?? this.normaliseLineup(dto.lineup);
    if (dto.freeKickTakerId !== undefined) {
      preset.freeKickTakerId = this.normaliseSetPieceTaker(
        dto.freeKickTakerId,
        effectiveLineup,
      );
    } else {
      preset.freeKickTakerId = this.normaliseSetPieceTaker(
        preset.freeKickTakerId,
        effectiveLineup,
      );
    }
    if (dto.penaltyTakerId !== undefined) {
      preset.penaltyTakerId = this.normaliseSetPieceTaker(
        dto.penaltyTakerId,
        effectiveLineup,
      );
    } else {
      preset.penaltyTakerId = this.normaliseSetPieceTaker(
        preset.penaltyTakerId,
        effectiveLineup,
      );
    }

    const updatedPreset = await this.presetRepository.save(preset);

    return this.mapToResDto(updatedPreset);
  }

  async delete(teamId: number, presetId: number): Promise<void> {
    const preset = await this.presetRepository.findOne({
      where: { id: presetId, teamId },
    });

    if (!preset) {
      throw new NotFoundException(`Preset with ID ${presetId} not found`);
    }

    // Cannot delete default preset
    if (preset.isDefault) {
      throw new BadRequestException(
        'Cannot delete default preset. Set another preset as default first.',
      );
    }

    await this.presetRepository.remove(preset);
  }

  private mapToResDto(preset: TacticsPresetEntity): PresetResDto {
    // Same v2-with-legacy-fallback policy as MatchService.mapTacticsToResDto:
    // prefer the int-keyed v2 columns; fall back to the legacy jsonb only
    // for rows that somehow predate the migration (none should exist after
    // `TacticsPresetLineupToInt` ran, but keep the guard for safety).
    const lineup =
      preset.lineupV2 && Object.keys(preset.lineupV2).length > 0
        ? preset.lineupV2
        : ((preset.lineup as Record<string, number>) ?? {});

    const substitutions =
      preset.substitutionsV2 && preset.substitutionsV2.length > 0
        ? preset.substitutionsV2
        : ((preset.substitutions as Array<{
            minute: number;
            out: number;
            in: number;
          }> | null) ?? null);

    return {
      id: preset.id,
      teamId: preset.teamId,
      name: preset.name,
      isDefault: preset.isDefault,
      isYouth: Boolean(preset.isYouth),
      formation: preset.formation,
      lineup,
      instructions: preset.instructions,
      substitutions,
      pitchWidth: preset.pitchWidth as PresetResDto['pitchWidth'],
      defensiveLine: preset.defensiveLine as PresetResDto['defensiveLine'],
      // Unknown codes (e.g. a tactic later removed from the enum) read as
      // "no tactic" rather than being handed to a client that cannot type
      // them — the engine resolves them to the neutral style anyway.
      teamTactic: isTeamTacticCode(preset.teamTactic)
        ? preset.teamTactic
        : null,
      freeKickTakerId: preset.freeKickTakerId ?? null,
      penaltyTakerId: preset.penaltyTakerId ?? null,
      createdAt: preset.createdAt,
      updatedAt: preset.updatedAt,
    };
  }

  /**
   * Coerce wire `lineup` (slot → playerId) into the int-keyed shape that
   * `tactics_preset.lineupV2` expects. Mirrors MatchService.normaliseLineup.
   */
  private normaliseLineup(
    lineup: Record<string, string | number | null | undefined> | undefined,
  ): Record<string, number> {
    if (!lineup) return {};
    const out: Record<string, number> = {};
    for (const [slot, raw] of Object.entries(lineup)) {
      if (raw === null || raw === undefined || raw === '') continue;
      const id =
        typeof raw === 'number' ? raw : Number.parseInt(String(raw), 10);
      if (Number.isFinite(id)) out[slot] = id;
    }
    return out;
  }

  private normaliseSetPieceTaker(
    rawId: number | null | undefined,
    lineupV2: Record<string, number>,
  ): number | null {
    if (rawId === null || rawId === undefined) return null;
    const id = Number(rawId);
    if (!Number.isInteger(id)) return null;
    for (const [slot, pid] of Object.entries(lineupV2)) {
      if (slot !== 'GK' && !slot.startsWith('BENCH_') && pid === id) {
        return id;
      }
    }
    return null;
  }

  private normaliseSubstitutions(
    substitutions:
      | Array<{
          minute: number;
          out: string | number;
          in: string | number;
          condition?: string;
        }>
      | null
      | undefined,
  ):
    | Array<{ minute: number; out: number; in: number; condition?: string }>
    | undefined {
    if (!substitutions || substitutions.length === 0) return undefined;
    return substitutions.map((s) => ({
      minute: Number(s.minute),
      out:
        typeof s.out === 'number' ? s.out : Number.parseInt(String(s.out), 10),
      in: typeof s.in === 'number' ? s.in : Number.parseInt(String(s.in), 10),
      // Same condition-forwarding policy as MatchService. The DTO
      // already validates with @IsEnum(EventCondition); here we just
      // gate on the known set so a stale value can't poison the row.
      ...(s.condition &&
      [
        'always',
        'leading',
        'trailing',
        'tied',
        'notLeading',
        'notTrailing',
      ].includes(s.condition)
        ? { condition: s.condition }
        : {}),
    }));
  }
}
