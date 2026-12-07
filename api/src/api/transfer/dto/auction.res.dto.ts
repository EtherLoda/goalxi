import { PlayerResDto } from '@/api/player/dto/player.res.dto';
import { TeamResDto } from '@/api/team/dto/team.res.dto';
import {
  ClassField,
  EnumField,
  NumberField,
} from '@/decorators/field.decorators';
import { AuctionStatus, BidRecord } from '@goalxi/database';
import { Exclude, Expose, Type } from 'class-transformer';

@Exclude()
export class AuctionResDto {
  @NumberField({ int: true })
  @Expose()
  id: number;

  @ClassField(() => PlayerResDto)
  @Expose()
  player: PlayerResDto;

  @ClassField(() => TeamResDto)
  @Expose()
  team: TeamResDto;

  @NumberField()
  @Expose()
  startPrice: number;

  @NumberField()
  @Expose()
  buyoutPrice: number;

  @NumberField()
  @Expose()
  currentPrice: number;

  @ClassField(() => TeamResDto)
  @Expose()
  currentBidder?: TeamResDto;

  @ClassField(() => TeamResDto)
  @Expose()
  winner?: TeamResDto;

  @ClassField(() => Date)
  @Expose()
  startedAt: Date;

  @ClassField(() => Date)
  @Expose()
  expiresAt: Date;

  @ClassField(() => Date)
  @Expose()
  @Type(() => Date)
  endsAt?: Date;

  @Expose()
  @Type(() => Object)
  bidHistory: BidRecord[];

  @EnumField(() => AuctionStatus)
  @Expose()
  status: AuctionStatus;

  @ClassField(() => Date)
  @Expose()
  createdAt: Date;

  @ClassField(() => Date)
  @Expose()
  updatedAt: Date;
}
