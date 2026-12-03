import { Type } from 'class-transformer';
import { IsInt, IsOptional, Matches, Max, Min } from 'class-validator';
import {
  MAIL_MESSAGE_PAGE_MAX,
  MAIL_MESSAGE_PAGE_SIZE,
} from '../mail.constants';

export class GetThreadReqDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAIL_MESSAGE_PAGE_MAX)
  limit?: number = MAIL_MESSAGE_PAGE_SIZE;

  /** Return messages strictly older than this message id. */
  @IsOptional()
  @Matches(/^[1-9]\d*$/)
  before?: string;
}
