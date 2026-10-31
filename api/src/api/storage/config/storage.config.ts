import { registerAs } from '@nestjs/config';

import { IsOptional, IsString, IsUrl } from 'class-validator';
import validateConfig from '@/utils/validate-config';
import { StorageConfig } from './storage-config.type';

/**
 * Every value is optional: a deployment without object storage still boots,
 * and the upload endpoint answers 503 with a message naming the missing keys.
 * That keeps a half-configured environment (or a contributor without R2
 * credentials) from breaking the rest of the API at startup.
 */
class EnvironmentVariablesValidator {
  @IsUrl({ require_tld: false })
  @IsOptional()
  R2_ENDPOINT: string;

  @IsString()
  @IsOptional()
  R2_BUCKET: string;

  @IsString()
  @IsOptional()
  R2_ACCESS_KEY_ID: string;

  @IsString()
  @IsOptional()
  R2_SECRET_ACCESS_KEY: string;

  @IsUrl({ require_tld: false })
  @IsOptional()
  R2_PUBLIC_BASE_URL: string;
}

export default registerAs<StorageConfig>('storage', () => {
  validateConfig(process.env, EnvironmentVariablesValidator);

  return {
    endpoint: process.env.R2_ENDPOINT?.trim() || null,
    bucket: process.env.R2_BUCKET?.trim() || null,
    accessKeyId: process.env.R2_ACCESS_KEY_ID?.trim() || null,
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY?.trim() || null,
    publicBaseUrl: process.env.R2_PUBLIC_BASE_URL?.trim().replace(/\/+$/, '') || null,
  };
});
