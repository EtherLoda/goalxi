import { QueueName, QueuePrefix } from '@/constants/job.constant';
import { StadiumEntity, TeamEntity, UserEntity,
  DEFAULT_JOB_OPTIONS,
} from '@goalxi/database';
import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { OnboardingController } from './onboarding.controller';
import { OnboardingService } from './onboarding.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([UserEntity, TeamEntity, StadiumEntity]),
    // The same queue is consumed by the orchestrator worker. We
    // register it here so the API can enqueue jobs and so the
    // service can call `getJob` for the dedup check without
    // pulling in another module.
    BullModule.registerQueue({
      name: QueueName.ONBOARDING,
      defaultJobOptions: DEFAULT_JOB_OPTIONS,
      prefix: QueuePrefix.ONBOARDING,
    }),
  ],
  controllers: [OnboardingController],
  providers: [OnboardingService],
  exports: [OnboardingService],
})
export class OnboardingModule {}
