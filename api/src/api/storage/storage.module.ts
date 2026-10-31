import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';

import storageConfig from './config/storage.config';
import { StorageService } from './storage.service';

/**
 * Object storage for user-uploaded assets (currently just team crests).
 * Imported by `TeamModule`; nothing else needs it yet.
 */
@Module({
  imports: [ConfigModule.forFeature(storageConfig)],
  providers: [StorageService],
  exports: [StorageService],
})
export class StorageModule {}
