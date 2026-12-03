import {
  BooleanFieldOptional,
  NumberFieldOptional,
  StringField,
  StringFieldOptional,
} from '@/decorators/field.decorators';
import { IsInt, IsOptional, Min } from 'class-validator';

export class CreatePlayerReqDto {
  @StringField()
  name!: string;

  @NumberFieldOptional({ int: true, min: 1 })
  teamId?: number;

  /** Absolute game-day on which the player was created. Default: today. */
  @IsOptional()
  @IsInt()
  @Min(0)
  createdDay?: number;

  @StringFieldOptional({ minLength: 2, maxLength: 2 })
  nationality?: string;

  @NumberFieldOptional({ int: true, min: 15, max: 45 })
  age?: number;

  @StringFieldOptional()
  position?: string;

  @BooleanFieldOptional()
  isGoalkeeper?: boolean;

  @IsOptional()
  attributes?: Record<string, any>;

  @NumberFieldOptional({ int: true, min: 0, max: 100 })
  potentialAbility?: number;
}
