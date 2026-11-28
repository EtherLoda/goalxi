import {
  ArchivedSeasonResultEntity,
  LeagueEntity,
  LeagueStandingEntity,
  SeasonResultEntity,
  TeamEntity,
} from '@goalxi/database';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { GameModule } from '../game/game.module';
import { LeagueCacheService } from './league-cache.service';
import { LeagueController } from './league.controller';
import { LeagueService } from './league.service';

@Module({
  imports: [
    // Provides `GameStateService`, the season clock behind
    // `LeagueService.currentSeason()`. A league must not answer "which
    // season is it" from its own tables — see that method.
    GameModule,
    TypeOrmModule.forFeature([
      LeagueEntity,
      LeagueStandingEntity,
      SeasonResultEntity,
      ArchivedSeasonResultEntity,
      TeamEntity,
    ]),
  ],
  controllers: [LeagueController],
  // `LeagueStructureService` was removed here: zero callers repo-wide,
  // and it was a second writer of `league_standing.position` with a
  // fourth copy of the standings sort key.
  providers: [LeagueService, LeagueCacheService],
  exports: [LeagueService, LeagueCacheService],
})
export class LeagueModule {}
