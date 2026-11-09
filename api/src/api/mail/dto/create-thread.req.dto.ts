import { IsString, IsUUID, MaxLength, MinLength } from 'class-validator';
import {
  MAIL_BODY_MAX_LENGTH,
  MAIL_SUBJECT_MAX_LENGTH,
} from '../mail.constants';

export class CreateThreadReqDto {
  @IsUUID()
  recipientId: string;

  @IsString()
  @MinLength(1)
  @MaxLength(MAIL_SUBJECT_MAX_LENGTH)
  subject: string;

  @IsString()
  @MinLength(1)
  @MaxLength(MAIL_BODY_MAX_LENGTH)
  body: string;
}
