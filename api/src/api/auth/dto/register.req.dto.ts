import {
  EmailFieldOptional,
  PasswordField,
  StringField,
  StringFieldOptional,
} from '@/decorators/field.decorators';
import { Transform } from 'class-transformer';
import { Matches } from 'class-validator';

export class RegisterReqDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @StringField({ minLength: 6, maxLength: 20 })
  @Matches(/^[A-Za-z0-9]+$/, {
    message: 'Username must be 6–20 letters or numbers',
  })
  username!: string;

  /**
   * Optional contact email (no verification required). Empty strings are
   * normalized to `undefined` so blank inputs from forms are treated as omitted.
   */
  @Transform(({ value }) => {
    if (typeof value !== 'string') return value;
    const trimmed = value.trim();
    return trimmed === '' ? undefined : trimmed.toLowerCase();
  })
  @EmailFieldOptional({ nullable: true })
  email?: string | null;

  @PasswordField()
  password!: string;

  /**
   * User-supplied club name (4..24 chars, mirrors `UpdateTeamReqDto.name`).
   * Optional at the DTO level so headless scripts/tests can still omit it
   * (falling back to `DEFAULT_TEAM_NAME`), while the web form requires it.
   */
  @Transform(({ value }) => {
    if (typeof value !== 'string') return value;
    const trimmed = value.trim();
    return trimmed === '' ? undefined : trimmed;
  })
  @StringFieldOptional({ minLength: 4, maxLength: 24 })
  teamName?: string;

  /** ISO 3166-1 alpha-2 country code (currently China `'CN'`). */
  @Transform(({ value }) => {
    if (typeof value !== 'string') return value;
    const trimmed = value.trim().toUpperCase();
    return trimmed === '' ? undefined : trimmed;
  })
  @StringFieldOptional({ minLength: 2, maxLength: 2 })
  country?: string;

  /** Province / region within the club's country (locked after creation). */
  @Transform(({ value }) => {
    if (typeof value !== 'string') return value;
    const trimmed = value.trim();
    return trimmed === '' ? undefined : trimmed;
  })
  @StringFieldOptional({ minLength: 1, maxLength: 64 })
  province?: string;

  /** Optional club bio / introduction (max 2000 chars). */
  @Transform(({ value }) => {
    if (typeof value !== 'string') return value;
    const trimmed = value.trim();
    return trimmed === '' ? undefined : trimmed;
  })
  @StringFieldOptional({ maxLength: 2000 })
  bio?: string;

  /**
   * Locale the user is registering from (`en` / `zh`). Defaults to `'en'`
   * server-side.
   */
  @StringFieldOptional({ minLength: 2, maxLength: 8 })
  preferredLanguage?: string;
}
