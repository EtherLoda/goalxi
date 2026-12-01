import {
  LeagueEntity,
  PlayerEntity,
  TeamEntity,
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
    const limit = reqDto.limit || 10;

    const query = this.teamRepo
      .createQueryBuilder('team')
      .where('LOWER(team.name) LIKE LOWER(:q)', { q: `%${reqDto.q}%` })
      .orderBy('team.name', 'ASC')
      .take(limit);

    if (reqDto.leagueId) {
      query.andWhere('team.leagueId = :leagueId', {
        leagueId: reqDto.leagueId,
      });
    }

    const teams = await query.getMany();
    return teams.map((team) => ({
      id: team.id,
      name: team.name,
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
