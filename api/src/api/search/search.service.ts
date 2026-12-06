import {
  LeagueEntity,
  PlayerEntity,
  SHORT_CODE_LENGTH,
  TeamEntity,
  normalizeShortCode,
  parseLeagueCodeQuery,
} from '@goalxi/database';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  SearchLeaguesReqDto,
  SearchPlayersReqDto,
  SearchTeamsReqDto,
} from './dto/search.dto';

const SHORT_CODE_QUERY_RE = new RegExp(`^[A-Z0-9]{2,${SHORT_CODE_LENGTH}}$`);

@Injectable()
export class SearchService {
  constructor(
    @InjectRepository(TeamEntity)
    private readonly teamRepo: Repository<TeamEntity>,
    @InjectRepository(PlayerEntity)
    private readonly playerRepo: Repository<PlayerEntity>,
    @InjectRepository(LeagueEntity)
    private readonly leagueRepo: Repository<LeagueEntity>,
  ) {}

  async searchTeams(reqDto: SearchTeamsReqDto) {
    const trimmed = reqDto.q.trim();
    if (trimmed.length < 2) {
      return [];
    }

    const limit = reqDto.limit || 10;
    const normalizedCode = normalizeShortCode(trimmed);
    const canMatchShortCode = SHORT_CODE_QUERY_RE.test(normalizedCode);

    const results: TeamEntity[] = [];
    const seenIds = new Set<number>();

    if (canMatchShortCode && normalizedCode.length === SHORT_CODE_LENGTH) {
      const exactMatch = await this.teamRepo.findOne({
        where: reqDto.leagueId
          ? { shortCode: normalizedCode, leagueId: reqDto.leagueId }
          : { shortCode: normalizedCode },
      });
      if (exactMatch) {
        results.push(exactMatch);
        seenIds.add(exactMatch.id);
      }
    }

    if (results.length < limit) {
      const nameQuery = this.teamRepo
        .createQueryBuilder('team')
        .where('LOWER(team.name) LIKE LOWER(:q)', { q: `%${trimmed}%` })
        .orderBy('team.name', 'ASC')
        .take(limit - results.length);

      if (reqDto.leagueId) {
        nameQuery.andWhere('team.leagueId = :leagueId', {
          leagueId: reqDto.leagueId,
        });
      }

      if (seenIds.size > 0) {
        nameQuery.andWhere('team.id NOT IN (:...seenIds)', {
          seenIds: Array.from(seenIds),
        });
      }

      const nameMatches = await nameQuery.getMany();
      for (const team of nameMatches) {
        results.push(team);
        seenIds.add(team.id);
      }
    }

    if (
      canMatchShortCode &&
      normalizedCode.length < SHORT_CODE_LENGTH &&
      results.length < limit
    ) {
      const codeQuery = this.teamRepo
        .createQueryBuilder('team')
        .where('UPPER(team.shortCode) LIKE :codePrefix', {
          codePrefix: `${normalizedCode}%`,
        })
        .orderBy('team.shortCode', 'ASC')
        .take(limit - results.length);

      if (reqDto.leagueId) {
        codeQuery.andWhere('team.leagueId = :leagueId', {
          leagueId: reqDto.leagueId,
        });
      }

      if (seenIds.size > 0) {
        codeQuery.andWhere('team.id NOT IN (:...seenIds)', {
          seenIds: Array.from(seenIds),
        });
      }

      const codeMatches = await codeQuery.getMany();
      for (const team of codeMatches) {
        results.push(team);
        seenIds.add(team.id);
      }
    }

    return results.map((team) => ({
      id: team.id,
      name: team.name,
      shortCode: team.shortCode,
      leagueId: team.leagueId,
      logoUrl: team.logoUrl,
    }));
  }

  async searchPlayers(reqDto: SearchPlayersReqDto) {
    // Exact playerId lookup takes precedence over text search.
    if (reqDto.playerId) {
      const player = await this.playerRepo.findOne({
        where: { id: reqDto.playerId },
        relations: ['team'],
      });
      if (!player) {
        return [];
      }
      return [this.toPlayerSearchResult(player)];
    }

    if (!reqDto.q) {
      return [];
    }

    const limit = reqDto.limit || 10;

    const query = this.playerRepo
      .createQueryBuilder('player')
      .leftJoinAndSelect('player.team', 'team')
      .where(
        '(LOWER(player.name) LIKE LOWER(:q) OR LOWER(player.latinName) LIKE LOWER(:q))',
        { q: `%${reqDto.q}%` },
      )
      .orderBy('player.name', 'ASC')
      .take(limit);

    if (reqDto.leagueId) {
      query.andWhere('team.leagueId = :leagueId', {
        leagueId: reqDto.leagueId,
      });
    }

    const players = await query.getMany();
    return players.map((player) => this.toPlayerSearchResult(player));
  }

  private toPlayerSearchResult(player: PlayerEntity) {
    return {
      id: player.id,
      name: player.name,
      latinName: player.latinName ?? null,
      teamId: player.teamId,
      teamName: player.team?.name,
      leagueId: player.team?.leagueId,
      isGoalkeeper: player.isGoalkeeper,
    };
  }

  async searchLeagues(reqDto: SearchLeaguesReqDto) {
    const limit = reqDto.limit || 10;
    const parsed = parseLeagueCodeQuery(reqDto.q);

    const qb = this.leagueRepo
      .createQueryBuilder('league')
      .orderBy('league.tier', 'ASC')
      .addOrderBy('league.tierDivision', 'ASC')
      .take(limit);

    if (parsed) {
      if (parsed.tierDivision !== undefined) {
        qb.where(
          '(league.tier = :tier AND league.tierDivision = :div) OR LOWER(league.name) LIKE LOWER(:q)',
          {
            tier: parsed.tier,
            div: parsed.tierDivision,
            q: `%${reqDto.q}%`,
          },
        );
      } else {
        qb.where(
          'league.tier = :tier OR LOWER(league.name) LIKE LOWER(:q)',
          {
            tier: parsed.tier,
            q: `%${reqDto.q}%`,
          },
        );
      }
    } else {
      qb.where('LOWER(league.name) LIKE LOWER(:q)', { q: `%${reqDto.q}%` });
    }

    const leagues = await qb.getMany();

    return leagues.map((league) => ({
      id: league.id,
      name: league.name,
      country: league.country || 'CN',
      tier: league.tier,
      tierDivision: league.tierDivision,
    }));
  }
}
