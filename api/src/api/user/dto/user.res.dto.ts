import {
  ClassField,
  NumberField,
  NumberFieldOptional,
  StringField,
  StringFieldOptional,
} from '@/decorators/field.decorators';
import { Exclude, Expose } from 'class-transformer';

@Exclude()
export class UserResDto {
  @StringField()
  @Expose()
  id: string;

  @StringField()
  @Expose()
  username: string;

  @StringFieldOptional({ nullable: true })
  @Expose()
  email?: string | null;

  @StringFieldOptional()
  @Expose()
  bio?: string;

  // Football Manager specific fields
  @StringFieldOptional()
  @Expose()
  nickname?: string;

  @StringFieldOptional()
  @Expose()
  avatar?: string;

  @NumberFieldOptional({ int: true })
  @Expose()
  teamId?: number;

  @StringFieldOptional()
  @Expose()
  teamName?: string;

  @NumberFieldOptional({ int: true })
  @Expose()
  leagueId?: number;

  @NumberField()
  @Expose()
  supporterLevel: number;

  /**
   * Locale the user registered from. Mirrors
   * `UserEntity.preferredLanguage`; the web `AuthContext` reads
   * this from the `/users/me` payload on every login and routes
   * the user to `/${preferredLanguage}/dashboard` instead of
   * back to whatever locale the URL happens to have when they
   * hit the login page. Defaults to `'en'` server-side, which
   * is also `next-intl`'s `defaultLocale` so the two never
   * disagree for pre-migration users.
   */
  @StringField()
  @Expose()
  preferredLanguage: string;

  /**
   * IANA timezone (e.g. `'Asia/Shanghai'`). The web client uses
   * this to format dates via `Intl.DateTimeFormat({ timeZone })`
   * — see `web/src/lib/format-datetime.ts`. The server never
   * uses this value to drive its own timestamps.
   */
  @StringField()
  @Expose()
  timezone: string;

  /** Persisted senior squad sort preference (e.g. `'shirtNumber:asc'`). */
  @StringFieldOptional({ nullable: true })
  @Expose()
  squadSort?: string | null;

  @ClassField(() => Date)
  @Expose()
  createdAt: Date;

  @ClassField(() => Date)
  @Expose()
  updatedAt: Date;
}
