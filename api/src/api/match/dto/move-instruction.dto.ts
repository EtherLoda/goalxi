import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { IsKnownPositionSlot } from '../../../decorators/is-known-position-slot.decorator';
import {
  DefensiveLine,
  EventCondition,
  PitchWidth,
} from '../types/tactical-dimensions';

/**
 * Upper bound on queued position moves.
 *
 * Moves are free — they do not consume the three voluntary substitution
 * slots — so nothing about the *game* caps them. This cap exists for the
 * processor: `MatchEngine.applyInstructionsForTeam` scans the instruction
 * list at every unlock point, and an unbounded array from a hand-crafted
 * request would buy a large constant factor for nothing. Two moves per
 * pitch slot is far more than any real plan (one initial shuffle plus a
 * second adjustment after a red card).
 */
export const MAX_POSITION_MOVES = 24;

/**
 * Upper bound on queued in-match tactical dimension adjustments
 * (defensive line / pitch width). Free (no substitution slot used); cap
 * protects the per-minute scan against abusive payloads.
 */
export const MAX_TACTIC_CHANGES = 10;

/**
 * "At minute N, put player P at slot S — but only if condition C holds."
 *
 * A move is the free sibling of a substitution: it changes where an
 * existing on-pitch player stands, so it never touches the bench and
 * never spends one of `MATCH_MAX_SUBSTITUTIONS`. The engine applies it
 * at the first key moment at or after `minute` where `condition` is
 * satisfied, or at minute 90 if the condition never comes true.
 */
export class MoveInstructionDto {
  @IsInt()
  @Min(1)
  @Max(120)
  minute!: number;

  // Player ids are int (post-PlayerIdToNumeric migration).
  @IsInt()
  @Min(1)
  player!: number;

  // Target slot. Validated against the shared position-family table so a
  // typo (`CBX`) is a 422 here rather than a silent no-op in the engine,
  // which would fold an unknown slot to "no position" and contribute
  // nothing to any lane.
  @IsString()
  @IsKnownPositionSlot()
  position!: string;

  // Same trigger vocabulary as `SubstitutionDto.condition`. Omitted means
  // "no condition" — apply at `minute`.
  @IsEnum(EventCondition)
  @IsOptional()
  condition?: EventCondition;
}

/**
 * "At or after minute N, once condition C holds, switch defensive line
 * and/or pitch width."
 *
 * At least one of `defensiveLine` or `pitchWidth` must be supplied — a
 * row with neither would be a silent no-op. Both use the same enum values
 * as the top-level match tactics dimensions, and `condition` shares the
 * exact `EventCondition` vocabulary with substitutions and moves.
 */
export class TacticChangeInstructionDto {
  @IsInt()
  @Min(1)
  @Max(120)
  minute!: number;

  @ValidateIf(
    (o: TacticChangeInstructionDto) =>
      o.defensiveLine !== undefined || o.pitchWidth === undefined,
  )
  @IsEnum(DefensiveLine)
  defensiveLine?: DefensiveLine;

  @ValidateIf(
    (o: TacticChangeInstructionDto) =>
      o.pitchWidth !== undefined || o.defensiveLine === undefined,
  )
  @IsEnum(PitchWidth)
  pitchWidth?: PitchWidth;

  @IsEnum(EventCondition)
  @IsOptional()
  condition?: EventCondition;
}

/**
 * The `instructions` payload. Keeping the object shape (rather than
 * accepting a bare array) is what lets `moves` and `tacticChanges` stay
 * separate typed collections alongside `substitutions` at the storage
 * layer.
 */
export class InstructionsDto {
  @IsArray()
  @IsOptional()
  @ArrayMaxSize(MAX_POSITION_MOVES, {
    message: `instructions.moves must not contain more than ${MAX_POSITION_MOVES} entries`,
  })
  @ValidateNested({ each: true })
  @Type(() => MoveInstructionDto)
  moves?: MoveInstructionDto[];

  @IsArray()
  @IsOptional()
  @ArrayMaxSize(MAX_TACTIC_CHANGES, {
    message: `instructions.tacticChanges must not contain more than ${MAX_TACTIC_CHANGES} entries`,
  })
  @ValidateNested({ each: true })
  @Type(() => TacticChangeInstructionDto)
  tacticChanges?: TacticChangeInstructionDto[];
}
