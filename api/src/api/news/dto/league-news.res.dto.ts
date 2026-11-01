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
 * The wording lives in `web/messages/*` so it can be written — and linked —
 * per locale, which means the API only has to ship the facts. Match results
 * used to live here too, but the league page already prints this matchday and
 * the next one right above the feed.
 *
 * `PROMOTION`/`RELEGATION` are deliberately scoped to the league a team
 * *arrived* in: a team climbing from L3 to L2 produces one item, and it shows
 * up on L2's feed only.
 */
export enum LeagueNewsItemType {
  TRANSFER = 'TRANSFER',
  MANAGER_CHANGE = 'MANAGER_CHANGE',
  PROMOTION = 'PROMOTION',
  RELEGATION = 'RELEGATION',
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
  season?: number;

  /** The club this item is about — manager changes and promotions. */
  @ClassField(() => TeamResDto)
  @Expose()
  team?: TeamResDto;

  /** Who took charge. `MANAGER_CHANGE` only. */
  @StringField()
  @Expose()
  managerId?: string;

  @StringField()
  @Expose()
  managerName?: string;

  /** Where the club came from. `PROMOTION` / `RELEGATION` only. */
  @StringField()
  @Expose()
  fromLeagueId?: string;

  @StringField()
  @Expose()
  fromLeagueName?: string;

  @NumberField()
  @Expose()
  fromLeagueTier?: number;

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
