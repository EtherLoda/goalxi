import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { CreateLeagueReqDto } from './dto/create-league.req.dto';
import { LeagueContextResDto } from './dto/league-context.res.dto';
import {
  LeagueFixturesResDto,
  LeagueOverviewResDto,
} from './dto/league-overview.res.dto';
import { LeagueStandingResDto } from './dto/league-standing.res.dto';
import {
  LeagueBoardMetric,
  LeagueBoardResDto,
  LeagueStatsResDto,
} from './dto/league-stats.res.dto';
import { LeagueTeamStatusResDto } from './dto/league-team-status.res.dto';
import { LeagueResDto } from './dto/league.res.dto';
import { ListLeagueReqDto } from './dto/list-league.req.dto';
import { UpdateLeagueReqDto } from './dto/update-league.req.dto';
import { LeagueService } from './league.service';

import { Public } from '@/decorators/public.decorator';

@ApiTags('League')
@Controller({
  path: 'leagues',
  version: '1',
})
export class LeagueController {
  constructor(private readonly leagueService: LeagueService) {}

  @Public()
  @Get()
  @HttpCode(HttpStatus.OK)
  async findMany(@Query() query: ListLeagueReqDto) {
    return this.leagueService.findMany(query);
  }

  @Public()
  @Get(':id')
  @HttpCode(HttpStatus.OK)
  async findOne(
    @Param('id') id: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<LeagueResDto> {
    res.setHeader(
      'Cache-Control',
      'public, max-age=300, stale-while-revalidate=600',
    );
    return this.leagueService.findOne(id);
  }

  @Public()
  @Get(':id/overview')
  @HttpCode(HttpStatus.OK)
  async getOverview(
    @Param('id') id: string,
    @Res({ passthrough: true }) res: Response,
    @Query('season') season?: string,
  ): Promise<LeagueOverviewResDto> {
    const parsedSeason = this.parseOptionalSeason(season);
    const result = await this.leagueService.getOverview(id, parsedSeason);
    this.setMatchFeedCacheHeader(
      res,
      this.leagueService.isHistoricalSeason(parsedSeason),
      result.hasLiveMatch,
    );
    return result;
  }

  @Public()
  @Get(':id/fixtures')
  @HttpCode(HttpStatus.OK)
  async getFixtures(
    @Param('id') id: string,
    @Res({ passthrough: true }) res: Response,
    @Query('season') season?: string,
  ): Promise<LeagueFixturesResDto> {
    const parsedSeason = this.parseOptionalSeason(season);
    const result = await this.leagueService.getFixtures(id, parsedSeason);
    this.setMatchFeedCacheHeader(
      res,
      this.leagueService.isHistoricalSeason(parsedSeason),
      result.hasLiveMatch,
    );
    return result;
  }

  @Public()
  @Get(':id/standings')
  @HttpCode(HttpStatus.OK)
  async getStandings(
    @Param('id') id: string,
    @Res({ passthrough: true }) res: Response,
    @Query('season') season?: string,
  ): Promise<LeagueStandingResDto[]> {
    const parsedSeason = this.parseOptionalSeason(season);
    this.setSeasonCacheHeader(
      res,
      this.leagueService.isHistoricalSeason(parsedSeason),
    );
    return this.leagueService.getStandings(id, parsedSeason);
  }

  @Public()
  @Get(':id/context')
  @HttpCode(HttpStatus.OK)
  // The league's position in the pyramid plus its four neighbours.
  // Backs the header's "◀ 48 | 49 of 64 | 50 ▶" strip and the up/down
  // tier steps. Public: the league pages are readable logged out.
  async getContext(
    @Param('id') id: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<LeagueContextResDto> {
    res.setHeader(
      'Cache-Control',
      'public, max-age=300, stale-while-revalidate=600',
    );
    return this.leagueService.getContext(id);
  }

  @Public()
  @Get(':id/team-status')
  @HttpCode(HttpStatus.OK)
  // Squad condition for every club in the league: red cards this season,
  // current injuries, players on the market, and arrivals/departures inside
  // the transfer window. Backs the 球队状态 tab. Public for the same reason
  // the standings are.
  async getTeamStatus(
    @Param('id') id: string,
    @Res({ passthrough: true }) res: Response,
    @Query('season') season?: string,
  ): Promise<LeagueTeamStatusResDto> {
    const parsedSeason = this.parseOptionalSeason(season);
    res.setHeader(
      'Cache-Control',
      'public, max-age=30, stale-while-revalidate=60',
    );
    return this.leagueService.getTeamStatus(id, parsedSeason);
  }

  @Public()
  @Get(':id/stats')
  @HttpCode(HttpStatus.OK)
  // Everything the league data page draws: four player boards, the club
  // table, season superlatives, and the discipline totals. One request
  // because the page switches season as a unit — five calls could land on
  // two different seasons.
  //
  // `season` is optional: absent means "the season the game clock is in",
  // resolved server-side. Public like the standings it sits beside.
  async getLeagueStats(
    @Param('id') id: string,
    @Res({ passthrough: true }) res: Response,
    @Query('season') season?: string,
  ): Promise<LeagueStatsResDto> {
    const parsedSeason = this.parseOptionalSeason(season);
    this.setSeasonCacheHeader(
      res,
      this.leagueService.isHistoricalSeason(parsedSeason),
    );
    return this.leagueService.getLeagueStats(id, parsedSeason);
  }

  @Public()
  @Get(':id/stats/board/:metric')
  @HttpCode(HttpStatus.OK)
  // One board in full, behind the "see all" link on the data page. Same
  // season resolution as the summary route; `limit` exists because the
  // standalone page scrolls, and is clamped server-side so the query cannot
  // be turned into a table dump.
  async getLeagueBoard(
    @Param('id') id: string,
    @Param('metric') metric: string,
    @Res({ passthrough: true }) res: Response,
    @Query('season') season?: string,
    @Query('limit') limit?: string,
  ): Promise<LeagueBoardResDto> {
    const boards: LeagueBoardMetric[] = [
      'goals',
      'assists',
      'saves',
      'tackles',
      'cards',
    ];
    if (!boards.includes(metric as LeagueBoardMetric)) {
      throw new BadRequestException(
        `metric must be one of ${boards.join(', ')}`,
      );
    }

    const parsedSeason = this.parseOptionalSeason(season);

    let parsedLimit: number | undefined;
    if (limit !== undefined && limit !== '') {
      parsedLimit = Number(limit);
      if (!Number.isInteger(parsedLimit) || parsedLimit < 1) {
        throw new BadRequestException('limit must be a positive integer');
      }
    }

    this.setSeasonCacheHeader(
      res,
      this.leagueService.isHistoricalSeason(parsedSeason),
    );
    return this.leagueService.getLeagueBoard(
      id,
      metric as LeagueBoardMetric,
      parsedSeason,
      parsedLimit,
    );
  }

  @Public()
  @Get(':id/seasons')
  @HttpCode(HttpStatus.OK)
  // List of seasons (past + current) for which a league has at
  // least one standing row. Powers the season filter on the
  // league history page. Returns seasons sorted descending so
  // the FE's "select latest by default" UX is one line.
  async getPastSeasons(
    @Param('id') id: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ season: number }[]> {
    res.setHeader(
      'Cache-Control',
      'public, max-age=30, stale-while-revalidate=60',
    );
    return this.leagueService.getPastSeasons(id);
  }

  private parseOptionalSeason(season?: string): number | undefined {
    // Parsed by hand rather than with `ParseIntPipe({ optional: true })`:
    // that option is not honoured by this Nest version, so an absent
    // `?season=` was rejected with "numeric string is expected".
    if (season === undefined || season === '') {
      return undefined;
    }
    const parsed = Number(season);
    if (!Number.isInteger(parsed) || parsed < 1) {
      throw new BadRequestException('season must be a positive integer');
    }
    return parsed;
  }

  private setSeasonCacheHeader(res: Response, isHistorical: boolean): void {
    res.setHeader(
      'Cache-Control',
      isHistorical
        ? 'public, max-age=86400, stale-while-revalidate=86400'
        : 'public, max-age=30, stale-while-revalidate=60',
    );
  }

  private setMatchFeedCacheHeader(
    res: Response,
    isHistorical: boolean,
    hasLiveMatch: boolean,
  ): void {
    if (isHistorical) {
      res.setHeader(
        'Cache-Control',
        'public, max-age=86400, stale-while-revalidate=86400',
      );
      return;
    }
    res.setHeader(
      'Cache-Control',
      hasLiveMatch
        ? 'public, max-age=10, stale-while-revalidate=20'
        : 'public, max-age=30, stale-while-revalidate=60',
    );
  }
  @Post()
  @HttpCode(HttpStatus.CREATED)
  async create(@Body() dto: CreateLeagueReqDto): Promise<LeagueResDto> {
    return this.leagueService.create(dto);
  }

  @Patch(':id')
  @HttpCode(HttpStatus.OK)
  async update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateLeagueReqDto,
  ): Promise<LeagueResDto> {
    return this.leagueService.update(id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async delete(@Param('id', ParseIntPipe) id: number): Promise<void> {
    return this.leagueService.delete(id);
  }
}
