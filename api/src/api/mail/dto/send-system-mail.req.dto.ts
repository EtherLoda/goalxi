import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';
import {
  MAIL_ADMIN_MAX_RECIPIENTS,
  MAIL_BODY_MAX_LENGTH,
  MAIL_SUBJECT_MAX_LENGTH,
} from '../mail.constants';

export class SendSystemMailReqDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAIL_ADMIN_MAX_RECIPIENTS)
  @IsUUID(undefined, { each: true })
  userIds: string[];

  @IsString()
  @MinLength(1)
  @MaxLength(MAIL_SUBJECT_MAX_LENGTH)
  subject: string;

  @IsString()
  @MinLength(1)
  @MaxLength(MAIL_BODY_MAX_LENGTH)
  body: string;

  /** Optional idempotency key; the server appends `:<recipientId>`. */
  @IsOptional()
  @IsString()
  @MaxLength(160)
  dedupeKey?: string;
}
