import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { LoggingInterceptor } from './common/interceptors/logging.interceptor';
import { ResilienceModule } from './common/resilience/resilience.module';
import generateModulesSet from './utils/modules-set';

@Module({
  // ResilienceModule is intentionally outside generateModulesSet(): rate
  // limiting must also apply to the background/settlement entrypoints (they
  // expose the same HTTP surface on some deployments), and it is cheap when
  // MODULES_SET=background because nothing throttles a BullMQ worker.
  imports: [...generateModulesSet(), ResilienceModule],
  providers: [
    {
      // APP_INTERCEPTOR token: NestJS applies this interceptor to every
      // controller route across all feature modules. We do not need to
      // touch any of the 26 existing controllers.
      provide: APP_INTERCEPTOR,
      useClass: LoggingInterceptor,
    },
  ],
})
export class AppModule {}
