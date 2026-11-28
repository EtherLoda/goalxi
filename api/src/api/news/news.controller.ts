import { GameStateService } from '@/api/game/game-state.service';
import { Uuid } from '@/common/types/common.type';
import { AuthGuard } from '@/guards/auth.guard';
import { Controller, Get, Optional, Param, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { LeagueNewsResDto } from './dto/league-news.res.dto';
import { NewsService } from './news.service';

@Controller({ path: 'news', version: '1' })
@ApiTags('News')
@ApiBearerAuth()
@UseGuards(AuthGuard)
export class NewsController {
  constructor(
    private readonly newsService: NewsService,
    @Optional() private readonly gameState?: GameStateService,
  ) {}

  @Get('league/:leagueId')
  @ApiOperation({
    summary:
      'Get recent news for a league (transfers, match results, prize money)',
  })
  async getLeagueNews(
    @Param('leagueId') leagueId: Uuid,
    @Query('season') season?: string,
    @Query('limit') limit?: string,
  ): Promise<LeagueNewsResDto> {
    let parsedSeason: number | undefined;
    if (season === 'current') {
      parsedSeason = this.gameState?.getCurrentSeasonWeek().season;
    } else if (season) {
      const n = parseInt(season, 10);
      if (Number.isFinite(n) && n > 0) {
        parsedSeason = n;
      }
    }

    return this.newsService.getLeagueNews(
      leagueId,
      parsedSeason,
      limit ? parseInt(limit, 10) : 20,
    );
  }
}
