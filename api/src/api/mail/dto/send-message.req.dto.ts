import { IsString, MaxLength, MinLength } from 'class-validator';
import { MAIL_BODY_MAX_LENGTH } from '../mail.constants';

export class SendMessageReqDto {
  @IsString()
  @MinLength(1)
  @MaxLength(MAIL_BODY_MAX_LENGTH)
  body: string;
}
