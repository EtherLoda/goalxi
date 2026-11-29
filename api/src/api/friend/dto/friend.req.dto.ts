import { Uuid } from '@/common/types/common.type';
import { IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

export class SendFriendRequestDto {
  @IsUUID()
  targetUserId!: Uuid;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  note?: string;
}
