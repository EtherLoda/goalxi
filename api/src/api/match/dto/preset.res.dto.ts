import { TeamTacticCode } from '@goalxi/database';
import { DefensiveLine, PitchWidth } from '../types/tactical-dimensions';
import { SubstitutionDto } from './substitution.dto';

export class PresetResDto {
  id!: number;
  teamId!: number;
  name!: string;
  isDefault!: boolean;
  isYouth!: boolean;
  formation!: string;
  // Player ids are int (post-PlayerIdToNumeric migration). See
  // TacticsResDto.lineup for the legacy/v2 column story.
  lineup!: Record<string, number>;
  instructions!: Record<string, any> | null;
  substitutions!: SubstitutionDto[] | null;
  pitchWidth!: PitchWidth;
  defensiveLine!: DefensiveLine;
  /** `null` = this preset carries no team tactic (a real choice, not a gap). */
  teamTactic!: TeamTacticCode | null;
  freeKickTakerId!: number | null;
  penaltyTakerId!: number | null;
  createdAt!: Date;
  updatedAt!: Date;
}
