import { TeamResDto } from '@/api/team/dto/team.res.dto';
import {
  TeamEntity,
  TransferTransactionEntity,
  TransferTransactionStatus,
  TransferTransactionType,
} from '@goalxi/database';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { plainToInstance } from 'class-transformer';
import { In, Repository } from 'typeorm';
import {
  LeagueNewsItemDto,
  LeagueNewsItemType,
  LeagueNewsResDto,
  TransferKind,
} from './dto/league-news.res.dto';

@Injectable()
export class NewsService {
  constructor(
    @InjectRepository(TransferTransactionEntity)
    private readonly transferTxRepo: Repository<TransferTransactionEntity>,
    @InjectRepository(TeamEntity)
    private readonly teamRepo: Repository<TeamEntity>,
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
}
