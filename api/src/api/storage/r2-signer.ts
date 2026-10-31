/**
 * A single PUT to Cloudflare R2's S3 endpoint, signed with AWS Signature V4.
 *
 * Why hand-rolled instead of `@aws-sdk/client-s3`: the whole storage surface
 * is one PUT of one small file per upload. The SDK is ~50 MB of dependency for
 * that, and installing it into this workspace relinks native modules
 * (`argon2`) while the dev server holds them open.
 *
 * The signature covers `host`, `x-amz-content-sha256` and `x-amz-date` only.
 * `Content-Type` and `Cache-Control` ride along unsigned, which S3 accepts —
 * keeping them out of the signed set means a header typo can't turn into a
 * 403 that explains nothing.
 */

import { createHash, createHmac } from 'node:crypto';

export interface R2Credentials {
  endpoint: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** R2 uses `auto`; kept configurable for tests and future backends. */
  region?: string;
}

export interface SignInput {
  method: 'PUT' | 'GET' | 'DELETE';
  /** Object key, already safe as a path (`logos/<id>/<file>.webp`). */
  key: string;
  /** Request body; the hash of it is what S3 verifies. */
  body: Buffer | Uint8Array | string;
  /** `YYYYMMDDTHHMMSSZ`. */
  amzDate: string;
  /** `YYYYMMDD`, derived from `amzDate` when omitted. */
  dateStamp?: string;
}

export interface SignedRequest {
  url: string;
  headers: Record<string, string>;
}

const ALGORITHM = 'AWS4-HMAC-SHA256';
const SERVICE = 's3';

function sha256Hex(value: Buffer | Uint8Array | string): string {
  return createHash('sha256').update(value).digest('hex');
}

function hmac(key: Buffer | string, value: string): Buffer {
  return createHmac('sha256', key).update(value, 'utf8').digest();
}

/** Percent-encode one path segment, leaving `/` separators intact. */
export function encodeObjectPath(key: string): string {
  return key
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

export function canonicalRequest(input: {
  method: string;
  path: string;
  host: string;
  payloadHash: string;
  amzDate: string;
}): string {
  const headers = [
    `host:${input.host}`,
    `x-amz-content-sha256:${input.payloadHash}`,
    `x-amz-date:${input.amzDate}`,
  ].join('\n');
  const signedHeaders = 'host;x-amz-content-sha256;x-amz-date';
  return [
    input.method,
    input.path,
    '', // canonical query string — none of our calls carry one
    headers,
    '',
    signedHeaders,
    input.payloadHash,
  ].join('\n');
}

export function stringToSign(input: {
  canonicalRequest: string;
  amzDate: string;
  dateStamp: string;
  region: string;
}): string {
  const scope = `${input.dateStamp}/${input.region}/${SERVICE}/aws4_request`;
  return [
    ALGORITHM,
    input.amzDate,
    scope,
    sha256Hex(input.canonicalRequest),
  ].join('\n');
}

export function signingKey(
  secretAccessKey: string,
  dateStamp: string,
  region: string,
): Buffer {
  return hmac(
    hmac(hmac(hmac(`AWS4${secretAccessKey}`, dateStamp), region), SERVICE),
    'aws4_request',
  );
}

/**
 * Build the URL + headers for one object. Pure: no clock, no network. Callers
 * pass `amzDate`, which is what makes this testable.
 */
export function signR2Request(
  credentials: R2Credentials,
  input: SignInput,
): SignedRequest {
  const region = credentials.region ?? 'auto';
  const dateStamp = input.dateStamp ?? input.amzDate.slice(0, 8);

  const endpoint = credentials.endpoint.replace(/\/+$/, '');
  const host = new URL(endpoint).host;
  const path = `/${credentials.bucket}/${encodeObjectPath(input.key)}`;
  const url = `${endpoint}${path}`;

  const payloadHash = sha256Hex(input.body);
  const canonical = canonicalRequest({
    method: input.method,
    path,
    host,
    payloadHash,
    amzDate: input.amzDate,
  });
  const toSign = stringToSign({
    canonicalRequest: canonical,
    amzDate: input.amzDate,
    dateStamp,
    region,
  });
  const key = signingKey(credentials.secretAccessKey, dateStamp, region);
  const signature = createHmac('sha256', key).update(toSign, 'utf8').digest('hex');

  const scope = `${dateStamp}/${region}/${SERVICE}/aws4_request`;
  const signedHeaders = 'host;x-amz-content-sha256;x-amz-date';

  return {
    url,
    headers: {
      Authorization: `${ALGORITHM} Credential=${credentials.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': input.amzDate,
    },
  };
}

/** `20261031T183000Z` — the format every SigV4 header expects. */
export function amzDateOf(now: Date): { amzDate: string; dateStamp: string } {
  const iso = now.toISOString().replace(/[-:]/g, '');
  const amzDate = iso.replace(/\.\d{3}/, '');
  return { amzDate, dateStamp: amzDate.slice(0, 8) };
}
