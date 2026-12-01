import {
  StringField,
  StringFieldOptional,
} from '@/decorators/field.decorators';
import { Transform } from 'class-transformer';

/**
 * Accepts either `account` (preferred: username or email) or legacy `email`
 * (also accepts username or email for backward compatibility).
 */
export class LoginReqDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @StringFieldOptional({ minLength: 1, maxLength: 100 })
  account?: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @StringFieldOptional({ minLength: 1, maxLength: 100 })
  email?: string;

  @StringField({ minLength: 1, maxLength: 128 })
  password!: string;
}
