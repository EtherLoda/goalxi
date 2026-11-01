import { TeamResDto } from '@/api/team/dto/team.res.dto';
import {
  ClassField,
  DateField,
  EnumField,
  NumberField,
  StringField,
} from '@/decorators/field.decorators';
import { Exclude, Expose } from 'class-transformer';

/**
 * What a league feed item is about.
 *
 * Only transfers for now: the wording lives in `web/messages/*` so it can be
 * written — and linked — per locale, which means the API only has to ship the
 * facts. Match results used to live here too, but the league page already
 * prints this matchday and the next one right above the feed.
 */
export enum LeagueNewsItemType {
  TRANSFER = 'TRANSFER',
}

/** How the player moved: bought out of a contract, or won at auction. */
export type TransferKind = 'buyout' | 'auction';

@Exclude()
export class LeagueNewsItemDto {
  @StringField()
  @Expose()
  id: string;

  @EnumField(() => LeagueNewsItemType)
  @Expose()
  type: LeagueNewsItemType;

  @DateField()
  @Expose()
  date: Date;

  @NumberField()
  @Expose()
  season: number;

  @NumberField()
  @Expose()
  playerId?: number;

  @StringField()
  @Expose()
  playerName?: string;

  @ClassField(() => TeamResDto)
  @Expose()
  fromTeam?: TeamResDto;

  @ClassField(() => TeamResDto)
  @Expose()
  toTeam?: TeamResDto;

  @NumberField()
  @Expose()
  amount?: number;

  @StringField()
  @Expose()
  transferKind?: TransferKind;
}

export class LeagueNewsResDto {
  @ClassField(() => LeagueNewsItemDto)
  items: LeagueNewsItemDto[];

  @NumberField()
  total: number;
}
