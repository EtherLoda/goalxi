import { StaffEntity } from '@goalxi/database';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PlayerModule } from '../player/player.module';
import { ScoutsModule } from '../scouts/scouts.module';
import { StorageModule } from '../storage/storage.module';

import { TeamController } from './team.controller';
import { TeamService } from './team.service';

@Module({
  imports: [
    PlayerModule,
    ScoutsModule,
    StorageModule,
    TypeOrmModule.forFeature([StaffEntity]),
  ],
  controllers: [TeamController],
  providers: [TeamService],
  exports: [TeamService],
})
export class TeamModule {}
