import { TeamResDto } from '@/api/team/dto/team.res.dto';
import {
  SeasonResultEntity,
  TeamEntity,
  TransferTransactionEntity,
  TransferTransactionStatus,
  TransferTransactionType,
} from '@goalxi/database';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { plainToInstance } from 'class-transformer';
import { In, IsNull, Not, Repository } from 'typeorm';
import {
  LeagueNewsItemDto,
  LeagueNewsItemType,
  LeagueNewsResDto,
  TransferKind,
} from './dto/league-news.res.dto';

/** League news expiry (2026-11-24): items older than 14 days are dropped. */
export const LEAGUE_NEWS_TTL_MS = 14 * 24 * 3600_000;

@Injectable()
export class NewsService {
  constructor(
    @InjectRepository(TransferTransactionEntity)
    private readonly transferTxRepo: Repository<TransferTransactionEntity>,
    @InjectRepository(TeamEntity)
    private readonly teamRepo: Repository<TeamEntity>,
    @InjectRepository(SeasonResultEntity)
    private readonly seasonResultRepo: Repository<SeasonResultEntity>,
  ) {}

  /**
   * Recent transfers involving this league's teams.
   *
   * Facts only: the sentence ("X leaves Y for Z") is assembled in the web app
   * so it can be worded per locale, varied per item, and so the player and
   * team names are real links. Everything the copy needs — ids, names, amount,
   * how the deal was done — is on the payload.
   */
  async getLeagueNews(
    leagueId: string,
    season?: number,
    limit = 20,
  ): Promise<LeagueNewsResDto> {
    const items: LeagueNewsItemDto[] = [];

    const teams = await this.teamRepo.find({
      where: { leagueId },
      select: ['id', 'name'],
    });
    const teamIds = teams.map((t) => t.id);

    if (teamIds.length === 0) {
      return { items: [], total: 0 };
    }

    const transfers = await this.transferTxRepo.find({
      where: [
        {
          fromTeamId: In(teamIds),
          status: TransferTransactionStatus.COMPLETED,
        },
        { toTeamId: In(teamIds), status: TransferTransactionStatus.COMPLETED },
      ],
      relations: ['player', 'fromTeam', 'toTeam'],
      order: { settledAt: 'DESC' },
    });

    const seenTransferIds = new Set<string>();
    for (const tx of transfers) {
      if (seenTransferIds.has(tx.id)) continue;
      seenTransferIds.add(tx.id);

      // A season-scoped feed must not mix in last year's signings.
      if (season && tx.season !== season) continue;

      const newsItem = new LeagueNewsItemDto();
      newsItem.id = tx.id;
      newsItem.type = LeagueNewsItemType.TRANSFER;
      newsItem.date = tx.settledAt || tx.createdAt;
      newsItem.season = tx.season;
      newsItem.playerId = tx.playerId;
      newsItem.playerName = tx.player?.name;
      newsItem.fromTeam = plainToInstance(TeamResDto, tx.fromTeam, {
        excludePrefixes: [],
      });
      newsItem.toTeam = plainToInstance(TeamResDto, tx.toTeam, {
        excludePrefixes: [],
      });
      newsItem.amount = tx.amount;
      const transferKind: TransferKind =
        tx.type === TransferTransactionType.BUYOUT ? 'buyout' : 'auction';
      newsItem.transferKind = transferKind;
      items.push(newsItem);
    }

    items.push(...(await this.collectNewManagers(leagueId)));
    items.push(...(await this.collectPromotions(leagueId, teamIds, season)));

    // Expiry applies to every item type, including new-manager arrivals
    // (which have no season and used to stay on the feed forever).
    const cutoff = Date.now() - LEAGUE_NEWS_TTL_MS;
    const fresh = items.filter((it) => {
      const d = it.date instanceof Date ? it.date : new Date(it.date);
      return !Number.isNaN(d.getTime()) && d.getTime() >= cutoff;
    });
    items.length = 0;
    items.push(...fresh);

    items.sort((a, b) => {
      const dateA = a.date instanceof Date ? a.date : new Date(a.date);
      const dateB = b.date instanceof Date ? b.date : new Date(b.date);
      return dateB.getTime() - dateA.getTime();
    });

    return {
      items: items.slice(0, limit),
      total: items.length,
    };
  }

  /**
   * A manager arriving in the league with their club.
   *
   * This is the onboarding story, not a sacking: a freshly registered manager
   * is handed a club (typically a BOT) and renames it, so from the league's
   * point of view a new manager and a new club name appear on the same day.
   * `team.manager_since` is the timestamp that hand-over leaves behind —
   * stamped by `upsertTeam()` on claim — because there is no manager-history
   * table to read.
   *
   * Season isn't filterable here (the column is a timestamp, not a season
   * number), and arrivals are rare enough that the feed's own recency sort
   * keeps old ones at the bottom.
   */
  private async collectNewManagers(
    leagueId: string,
  ): Promise<LeagueNewsItemDto[]> {
    const teams = await this.teamRepo.find({
      where: { leagueId, managerSince: Not(IsNull()) },
      relations: ['user'],
    });

    return teams.flatMap((team) => {
      const name = team.user?.nickname?.trim() || team.user?.username;
      if (!team.managerSince || !name) return [];

      const item = new LeagueNewsItemDto();
      // The team id is unique per league, so it doubles as a stable item id.
      item.id = `new-manager-${team.id}`;
      item.type = LeagueNewsItemType.NEW_MANAGER;
      item.date = team.managerSince;
      item.team = plainToInstance(TeamResDto, team, { excludePrefixes: [] });
      item.managerId = team.userId ?? undefined;
      item.managerName = name;
      return [item];
    });
  }

  /**
   * Clubs that were promoted into this league, or relegated into it.
   *
   * `season_result.league_id` is the league the club played *that* season —
   * i.e. where it came from — so a row whose `league_id` equals this league
   * means the club was already here and did not arrive. That filter is what
   * keeps the item on the destination league's feed only.
   *
   * One item per club: the newest qualifying archive row (rows come back
   * newest-season-first), so an old promotion cannot resurface every season.
   */
  private async collectPromotions(
    leagueId: string,
    teamIds: string[],
    season?: number,
  ): Promise<LeagueNewsItemDto[]> {
    const rows = await this.seasonResultRepo.find({
      where: { teamId: In(teamIds) },
      relations: ['team', 'league'],
      order: { season: 'DESC' },
    });

    const seen = new Set<string>();
    const items: LeagueNewsItemDto[] = [];

    for (const row of rows) {
      if (seen.has(row.teamId)) continue;
      if (!row.promoted && !row.relegated) continue;
      if (row.leagueId === leagueId) continue;
      // The archive row is the season the club played ELSEWHERE; it
      // arrived here for the next one. Scope a season feed by arrival.
      if (season && row.season + 1 !== season) continue;

      seen.add(row.teamId);

      const item = new LeagueNewsItemDto();
      item.id = `${row.promoted ? 'promoted' : 'relegated'}-${row.id}`;
      item.type = row.promoted
        ? LeagueNewsItemType.PROMOTION
        : LeagueNewsItemType.RELEGATION;
      item.date = row.createdAt;
      item.season = row.season;
      item.team = plainToInstance(TeamResDto, row.team, {
        excludePrefixes: [],
      });
      item.fromLeagueId = row.leagueId;
      item.fromLeagueName = row.league?.name;
      item.fromLeagueTier = row.league?.tier;
      items.push(item);
    }

    return items;
  }
}
