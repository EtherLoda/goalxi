import { GAME_SETTINGS, MatchAttitude, TeamTacticCode } from '@goalxi/database';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsEnum,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';
import { DefensiveLine, PitchWidth } from '../types/tactical-dimensions';
import { InstructionsDto } from './move-instruction.dto';
import { SubstitutionDto } from './substitution.dto';

export class SubmitTacticsReqDto {
  @IsString()
  formation!: string;

  // Player ids are int (post-PlayerIdToNumeric migration). The wire payload
  // is `Record<slot, int playerId>`; we keep `IsObject()` only and let the
  // values stay as their native JSON type rather than enforcing string here.
  @IsObject()
  lineup!: Record<string, number>;

  // Position moves (free — they do not consume a substitution slot).
  //
  // This used to be an opaque `Record<string, any>`. Typing the real shape
  // is what gives the three fields of a move a validator: `minute` inside
  // 1-120, `player` an int id, `position` a slot the engine can actually
  // place a player in. An unknown slot used to sail through and fold to
  // "no position" in the simulator, which contributes nothing to any lane
  // — a silent no-op the manager could never diagnose.
  @IsObject()
  @IsOptional()
  @ValidateNested()
  @Type(() => InstructionsDto)
  instructions?: InstructionsDto;

  // Cap the queued voluntary substitutions. `MATCH_MAX_SUBSTITUTIONS` is the
  // single source of truth (also enforced by the engine, which is the
  // backstop for tactics rows stored before this limit existed). Injury
  // replacements are made by the engine and do not count against the cap.
  @IsArray()
  @IsOptional()
  @ArrayMaxSize(GAME_SETTINGS.MATCH_MAX_SUBSTITUTIONS, {
    message: `substitutions must not contain more than ${GAME_SETTINGS.MATCH_MAX_SUBSTITUTIONS} entries (only voluntary substitutions count; injury replacements are handled by the engine)`,
  })
  @ValidateNested({ each: true })
  @Type(() => SubstitutionDto)
  substitutions?: SubstitutionDto[];

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @IsOptional()
  presetId?: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  teamId!: number;

  @IsEnum(PitchWidth)
  @IsOptional()
  pitchWidth?: PitchWidth;

  @IsEnum(DefensiveLine)
  @IsOptional()
  defensiveLine?: DefensiveLine;

  // Team tactic — a separate layer from the two dimensions above. `null`
  // (or omitting the field) means "no team tactic", which is the neutral
  // engine behaviour. `@IsOptional()` skips validation for both `undefined`
  // and `null`, so an explicit `null` clears a previously chosen tactic.
  //
  // Whether the submitted lineup actually satisfies the tactic's 4-slot
  // requirement is NOT checkable here (it depends on the lineup payload), so
  // the gate lives in `MatchService.submitTactics` right after lineup
  // validation.
  @IsEnum(TeamTacticCode)
  @IsOptional()
  teamTactic?: TeamTacticCode | null;

  /**
   * Match attitude ('relaxed' | 'normal' | 'all_out'). Competitive senior
   * matches only — friendlies and youth matches reject non-normal values.
   */
  @IsEnum(MatchAttitude)
  @IsOptional()
  matchAttitude?: MatchAttitude;

  @IsInt()
  @IsOptional()
  freeKickTakerId?: number | null;

  @IsInt()
  @IsOptional()
  penaltyTakerId?: number | null;
}
