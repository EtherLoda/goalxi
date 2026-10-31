import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { StorageConfig } from './config/storage-config.type';
import {
  isWebp,
  StorageService,
  TEAM_LOGO_MAX_BYTES,
  TEAM_LOGO_SIZE,
  webpSize,
} from './storage.service';

/** Minimal `RIFF....WEBP` container around one payload chunk. */
function buildWebp(chunk: 'VP8X' | 'VP8 ' | 'VP8L', width: number, height: number) {
  const payload = Buffer.alloc(20);

  if (chunk === 'VP8X') {
    // 4 bytes of flags, then 24-bit (size - 1) fields.
    payload.writeUIntLE(width - 1, 4, 3);
    payload.writeUIntLE(height - 1, 7, 3);
  } else if (chunk === 'VP8 ') {
    // 3-byte frame tag, 3-byte start code, then two 14-bit sizes.
    payload.writeUInt8(0x9d, 3);
    payload.writeUInt8(0x01, 4);
    payload.writeUInt8(0x2a, 5);
    payload.writeUInt16LE(width, 6);
    payload.writeUInt16LE(height, 8);
  } else {
    // signature byte, then 14 bits width + 14 bits height, minus one.
    const bits = ((width - 1) & 0x3fff) | (((height - 1) & 0x3fff) << 14);
    payload.writeUInt32LE(bits, 1);
  }

  const header = Buffer.alloc(12);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(4 + 8 + payload.length, 4);
  header.write('WEBP', 8, 'ascii');

  const chunkHeader = Buffer.alloc(8);
  chunkHeader.write(chunk, 0, 'ascii');
  chunkHeader.writeUInt32LE(payload.length, 4);

  return Buffer.concat([header, chunkHeader, payload]);
}

function serviceWith(config: Partial<StorageConfig>) {
  const full: StorageConfig = {
    endpoint: 'https://account.r2.cloudflarestorage.com',
    bucket: 'goalxi',
    accessKeyId: 'AKIDEXAMPLE',
    secretAccessKey: 'secret',
    publicBaseUrl: 'https://pub-example.r2.dev',
    ...config,
  };
  const configService = {
    get: () => full,
  } as unknown as ConfigService;
  return new StorageService(configService);
}

describe('webp detection', () => {
  it('rejects non-WebP bytes even when they look like RIFF', () => {
    const wav = Buffer.from('RIFF0000WAVEfmt ', 'ascii');
    expect(isWebp(wav)).toBe(false);
  });

  it('reads the size from each of the three still-image chunks', () => {
    expect(webpSize(buildWebp('VP8X', 512, 512))).toEqual({
      width: 512,
      height: 512,
    });
    expect(webpSize(buildWebp('VP8 ', 512, 512))).toEqual({
      width: 512,
      height: 512,
    });
    expect(webpSize(buildWebp('VP8L', 512, 512))).toEqual({
      width: 512,
      height: 512,
    });
  });
});

describe('StorageService', () => {
  const originalFetch = global.fetch;
  let fetchMock: jest.Mock;

  beforeEach(() => {
    fetchMock = jest.fn().mockResolvedValue({ ok: true, status: 200 });
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('names the env keys that are missing instead of failing at boot', () => {
    const service = serviceWith({ bucket: null, publicBaseUrl: null });

    expect(() => service.assertConfigured()).toThrow(ServiceUnavailableException);
    expect(() => service.assertConfigured()).toThrow(
      /set R2_BUCKET, R2_PUBLIC_BASE_URL/,
    );
  });

  it('rejects an empty upload', async () => {
    await expect(
      serviceWith({}).uploadTeamLogo('team-1', Buffer.alloc(0)),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects anything over the size cap', async () => {
    const tooBig = Buffer.alloc(TEAM_LOGO_MAX_BYTES + 1);
    await expect(
      serviceWith({}).uploadTeamLogo('team-1', tooBig),
    ).rejects.toThrow(/at most 512 KB/);
  });

  it('rejects a payload that is not a WebP', async () => {
    await expect(
      serviceWith({}).uploadTeamLogo('team-1', Buffer.from('GIF89a....')),
    ).rejects.toThrow(/WebP/);
  });

  it('rejects a right-sized format at the wrong dimensions', async () => {
    await expect(
      serviceWith({}).uploadTeamLogo('team-1', buildWebp('VP8 ', 256, 256)),
    ).rejects.toThrow(`must be ${TEAM_LOGO_SIZE}×${TEAM_LOGO_SIZE}, got 256×256`);
  });

  it('uploads a signed PUT and returns the public URL', async () => {
    const buffer = buildWebp('VP8 ', TEAM_LOGO_SIZE, TEAM_LOGO_SIZE);

    const url = await serviceWith({}).uploadTeamLogo('team-1', buffer);

    expect(url).toMatch(
      /^https:\/\/pub-example\.r2\.dev\/logos\/team-1\/[0-9a-f-]{36}\.webp$/,
    );

    const [calledUrl, init] = fetchMock.mock.calls[0];
    expect(calledUrl).toContain('/goalxi/logos/team-1/');
    expect(init.method).toBe('PUT');
    expect(init.headers['Content-Type']).toBe('image/webp');
    expect(init.headers['Cache-Control']).toContain('immutable');
    expect(init.headers.Authorization).toMatch(/^AWS4-HMAC-SHA256 Credential=/);
    expect(init.headers['Content-Length']).toBe(String(buffer.length));
  });

  it('surfaces a storage failure instead of writing a dead URL', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 403, text: async () => 'nope' });

    await expect(
      serviceWith({}).uploadTeamLogo(
        'team-1',
        buildWebp('VP8 ', TEAM_LOGO_SIZE, TEAM_LOGO_SIZE),
      ),
    ).rejects.toThrow(/storage responded 403/);
  });
});
