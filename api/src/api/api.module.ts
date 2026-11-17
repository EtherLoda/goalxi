import { Module } from '@nestjs/common';
import { AcademyModule } from './academy/academy.module';
import { AnnouncementModule } from './announcement/announcement.module';
import { AuthModule } from './auth/auth.module';
import { CupModule } from './cup/cup.module';
import { FanModule } from './fan/fan.module';
import { FinanceModule } from './finance/finance.module';
import { ForumModule } from './forum/forum.module';
import { GameModule } from './game/game.module';
import { InjuryModule } from './injury/injury.module';
import { LeagueModule } from './league/league.module';
import { MailModule } from './mail/mail.module';
import { ManagerModule } from './manager/manager.module';
import { MatchLiveModule } from './match/match-live.module';
import { MatchModule } from './match/match.module';
import { NewsModule } from './news/news.module';
import { NotificationModule } from './notification/notification.module';
import { OnboardingModule } from './onboarding/onboarding.module';
import { PlayerEventModule } from './player-event/player-event.module';
import { PlayerModule } from './player/player.module';
import { ScoutsModule } from './scouts/scouts.module';

import { SearchModule } from './search/search.module';
import { StadiumModule } from './stadium/stadium.module';
import { StaffsModule } from './staffs/staffs.module';
import { StatsModule } from './stats/stats.module';
import { ClubAuditModule } from './team/club-audit.module';
import { TeamModule } from './team/team.module';
import { TrainingModule } from './training/training.module';
import { TransferModule } from './transfer/transfer.module';
import { UserModule } from './user/user.module';
import { VisitsModule } from './visits/visits.module';
import { WeatherModule } from './weather/weather.module';

@Module({
  imports: [
    UserModule,
    AuthModule,
    OnboardingModule,
    PlayerModule,
    PlayerEventModule,
    LeagueModule,
    ManagerModule,
    TeamModule,
    FinanceModule,
    TransferModule,
    MatchModule,
    MatchLiveModule,
    StatsModule,
    InjuryModule,
    ScoutsModule,
    SearchModule,
    StaffsModule,
    TrainingModule,
    StadiumModule,
    FanModule,
    GameModule,
    NotificationModule,
    NewsModule,
    AnnouncementModule,
    MailModule,
    ForumModule,
    ClubAuditModule,
    WeatherModule,
    VisitsModule,
    CupModule,
    AcademyModule,
  ],
})
export class ApiModule {}
