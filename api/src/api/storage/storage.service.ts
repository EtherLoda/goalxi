import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';

import { StorageConfig } from './config/storage-config.type';
import { amzDateOf, signR2Request } from './r2-signer';

/**
 * One canonical format per picture, encoded by the browser. The server only
 * checks that what arrived really is a WebP of the agreed size and weight, so a
 * stale client cannot quietly start storing 4 MB PNGs.
 *
 * Sizes are picked from the largest place the picture is drawn, at 3× density:
 * a crest tops out around 96 CSS px (288 device px), an avatar around 80
 * (240), so 512 / 256 both leave headroom without storing dead pixels.
 */
export const IMAGE_MAX_BYTES = 512 * 1024;
export const TEAM_LOGO_SIZE = 512;
export const USER_AVATAR_SIZE = 256;

/** @deprecated kept for callers that still name the crest limit. */
export const TEAM_LOGO_MAX_BYTES = IMAGE_MAX_BYTES;

const WEBP_MAGIC = Buffer.from('WEBP', 'ascii');

/** `RIFF....WEBP` — the container header, not the mime type we were told. */
export function isWebp(buffer: Buffer): boolean {
  return (
    buffer.length > 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).equals(WEBP_MAGIC)
  );
}

/**
 * WebP dimensions live in the VP8 / VP8L / VP8X chunk. Only VP8X stores the
 * size as plain 24-bit fields; VP8 (lossy) and VP8L (lossless) need bit
 * unpacking. Uploads come from our own canvas encoder, which produces VP8 for a
 * still image, so both lossy and extended headers are handled and an unknown
 * chunk returns null (the caller treats that as "cannot verify").
 */
export function webpSize(buffer: Buffer): { width: number; height: number } | null {
  if (!isWebp(buffer)) return null;

  let offset = 12;
  while (offset + 8 <= buffer.length) {
    const chunk = buffer.subarray(offset, offset + 4).toString('ascii');
    const size = buffer.readUInt32LE(offset + 4);
    const data = offset + 8;

    if (chunk === 'VP8X' && data + 10 <= buffer.length) {
      const width = 1 + buffer.readUIntLE(data + 4, 3);
      const height = 1 + buffer.readUIntLE(data + 7, 3);
      return { width, height };
    }

    if (chunk === 'VP8 ' && data + 10 <= buffer.length) {
      // 3-byte frame tag, then the start code 9d 01 2a, then 14-bit sizes.
      const width = buffer.readUInt16LE(data + 6) & 0x3fff;
      const height = buffer.readUInt16LE(data + 8) & 0x3fff;
      return { width, height };
    }

    if (chunk === 'VP8L' && data + 5 <= buffer.length) {
      const bits = buffer.readUInt32LE(data + 1);
      const width = (bits & 0x3fff) + 1;
      const height = ((bits >> 14) & 0x3fff) + 1;
      return { width, height };
    }

    offset = data + size + (size % 2);
  }

  return null;
}

interface StoreImageInput {
  /** Bucket prefix — `logos` or `avatars`. */
  folder: string;
  /** Team or user id; becomes the second path segment. */
  ownerId: string;
  buffer: Buffer;
  /** Required square edge, in pixels. */
  size: number;
  /** Used verbatim in validation messages ("Crest must be a WebP image"). */
  label: string;
}

@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);

  constructor(private readonly configService: ConfigService) {}

  private get config(): StorageConfig {
    const storage = this.configService.get<StorageConfig>('storage');
    if (!storage) {
      throw new ServiceUnavailableException('Storage is not configured');
    }
    return storage;
  }

  /** Names the exact env keys that are missing, so the fix is obvious. */
  assertConfigured(): {
    endpoint: string;
    bucket: string;
    accessKeyId: string;
    secretAccessKey: string;
    publicBaseUrl: string;
  } {
    const config = this.config;
    const required = {
      R2_ENDPOINT: config.endpoint,
      R2_BUCKET: config.bucket,
      R2_ACCESS_KEY_ID: config.accessKeyId,
      R2_SECRET_ACCESS_KEY: config.secretAccessKey,
      R2_PUBLIC_BASE_URL: config.publicBaseUrl,
    };
    const missing = Object.entries(required)
      .filter(([, value]) => !value)
      .map(([key]) => key);

    if (missing.length > 0) {
      throw new ServiceUnavailableException(
        `Uploads are not configured yet — set ${missing.join(', ')}`,
      );
    }

    return {
      endpoint: config.endpoint as string,
      bucket: config.bucket as string,
      accessKeyId: config.accessKeyId as string,
      secretAccessKey: config.secretAccessKey as string,
      publicBaseUrl: config.publicBaseUrl as string,
    };
  }

  /** Store one team crest and return its public URL. */
  uploadTeamLogo(teamId: string, buffer: Buffer): Promise<string> {
    return this.storeImage({
      folder: 'logos',
      ownerId: teamId,
      buffer,
      size: TEAM_LOGO_SIZE,
      label: 'Crest',
    });
  }

  /** Store one user avatar and return its public URL. */
  uploadUserAvatar(userId: string, buffer: Buffer): Promise<string> {
    return this.storeImage({
      folder: 'avatars',
      ownerId: userId,
      buffer,
      size: USER_AVATAR_SIZE,
      label: 'Avatar',
    });
  }

  /**
   * Validate, sign and PUT one square WebP.
   *
   * The key carries a random suffix so a re-upload never collides with a cached
   * copy at the same URL — the browser and the CDN both cache aggressively, and
   * a stable path would show the previous picture until the cache expired.
   */
  private async storeImage({
    folder,
    ownerId,
    buffer,
    size,
    label,
  }: StoreImageInput): Promise<string> {
    const config = this.assertConfigured();

    if (buffer.length === 0) {
      throw new BadRequestException('The uploaded file is empty');
    }
    if (buffer.length > IMAGE_MAX_BYTES) {
      throw new BadRequestException(
        `${label} must be at most ${Math.round(IMAGE_MAX_BYTES / 1024)} KB`,
      );
    }
    if (!isWebp(buffer)) {
      throw new BadRequestException(`${label} must be a WebP image`);
    }
    const actual = webpSize(buffer);
    if (actual && (actual.width !== size || actual.height !== size)) {
      throw new BadRequestException(
        `${label} must be ${size}×${size}, got ${actual.width}×${actual.height}`,
      );
    }

    const key = `${folder}/${ownerId}/${randomUUID()}.webp`;
    const { amzDate, dateStamp } = amzDateOf(new Date());
    const signed = signR2Request(
      {
        endpoint: config.endpoint,
        bucket: config.bucket,
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
      },
      { method: 'PUT', key, body: buffer, amzDate, dateStamp },
    );

    const response = await fetch(signed.url, {
      method: 'PUT',
      headers: {
        ...signed.headers,
        'Content-Type': 'image/webp',
        'Content-Length': String(buffer.length),
        'Cache-Control': 'public, max-age=31536000, immutable',
      },
      // `fetch` wants a view backed by a plain ArrayBuffer; a Buffer may sit on
      // a pooled/SharedArrayBuffer, so hand it a copy.
      body: new Uint8Array(buffer),
      // R2 has no server-side timeout we control; without an AbortSignal a
      // stalled endpoint pins the upload request until the client gives up.
      signal: AbortSignal.timeout(10_000),
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      this.logger.error(
        `R2 PUT failed for ${key}: ${response.status} ${detail.slice(0, 300)}`,
      );
      throw new ServiceUnavailableException(
        `Could not store the ${label.toLowerCase()} (storage responded ${response.status})`,
      );
    }

    return `${config.publicBaseUrl}/${key}`;
  }
}
