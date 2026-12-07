import { NumberField } from '@/decorators/field.decorators';
import { IsOptional, Min } from 'class-validator';

export class CreateAuctionReqDto {
  @NumberField({ int: true })
  playerId: number;

  @NumberField({ int: true, min: 1 })
  startPrice: number;

  @NumberField({ int: true, min: 1 })
  buyoutPrice: number;

  @IsOptional()
  @Min(1)
  durationHours?: number;
}
