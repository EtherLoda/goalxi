/**
 * Upload the generated staff portraits (96 and 360 sizes only) to Cloudflare R2.
 *
 * The images are deliberately NOT bundled into the web app. This script is the
 * publish step: it reads the same manifest the generator writes and PUTs each
 * WebP to `staff/<size>/<portraitKey>.webp`.
 *
 * Usage (from the repo root):
 *   node tools/comfyui/moss-staff-portraits/upload-r2.mjs
 *
 * Reads R2 credentials from `api/.env` (R2_ENDPOINT, R2_BUCKET,
 * R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_PUBLIC_BASE_URL) and reuses the
 * API's compiled SigV4 signer at `api/dist/api/storage/r2-signer.js`.
 */
import { createRequire } from 'node:module';
import { readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { amzDateOf, signR2Request } = require('../../../api/dist/api/storage/r2-signer.js');

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../../..');
const MANIFEST_PATH = join(ROOT, 'artifacts/staff-portrait-samples/moss/manifest.json');
const SIZES = ['96', '360'];
const CONCURRENCY = 4;

function loadEnv(path) {
  const out = {};
  for (const raw of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    out[key] = value;
  }
  return out;
}

function credentials() {
  const env = loadEnv(join(ROOT, 'api/.env'));
  const required = [
    'R2_ENDPOINT',
    'R2_BUCKET',
    'R2_ACCESS_KEY_ID',
    'R2_SECRET_ACCESS_KEY',
    'R2_PUBLIC_BASE_URL',
  ];
  const missing = required.filter((key) => !env[key]);
  if (missing.length) throw new Error(`Missing in api/.env: ${missing.join(', ')}`);
  return {
    endpoint: env.R2_ENDPOINT,
    bucket: env.R2_BUCKET,
    accessKeyId: env.R2_ACCESS_KEY_ID,
    secretAccessKey: env.R2_SECRET_ACCESS_KEY,
    publicBaseUrl: env.R2_PUBLIC_BASE_URL.replace(/\/+$/, ''),
  };
}

async function uploadOne(creds, key, body) {
  let lastError;
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    try {
      const { amzDate } = amzDateOf(new Date());
      const signed = signR2Request(creds, { method: 'PUT', key, body, amzDate });
      const response = await fetch(signed.url, {
        method: 'PUT',
        headers: {
          ...signed.headers,
          'Content-Type': 'image/webp',
          'Cache-Control': 'public, max-age=31536000, immutable',
        },
        body: new Uint8Array(body),
      });
      if (response.ok) return;
      const text = await response.text().catch(() => '');
      lastError = new Error(`PUT ${key} -> ${response.status} ${response.statusText} ${text}`);
      if (response.status < 500) throw lastError;
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
  }
  throw lastError;
}

async function main() {
  const creds = credentials();
  const manifest = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8'));
  const entries = manifest.portraits ?? [];
  if (!entries.length) throw new Error(`No entries in ${MANIFEST_PATH}`);

  const jobs = [];
  for (const entry of entries) {
    for (const size of SIZES) {
      const path = join(ROOT, 'artifacts/staff-portrait-samples/moss', size, `${entry.portraitKey}.webp`);
      if (!statSync(path).isFile()) throw new Error(`Missing ${path}`);
      jobs.push({ key: `staff/${size}/${entry.portraitKey}.webp`, path });
    }
  }

  let done = 0;
  let bytes = 0;
  const queue = [...jobs];
  const workers = Array.from({ length: Math.min(CONCURRENCY, queue.length) }, async () => {
    for (;;) {
      const job = queue.shift();
      if (!job) return;
      const body = readFileSync(job.path);
      await uploadOne(creds, job.key, body);
      done += 1;
      bytes += body.length;
      if (done % 10 === 0 || done === jobs.length) {
        console.log(`uploaded ${done}/${jobs.length} (${(bytes / 1024).toFixed(1)} KiB)`);
      }
    }
  });
  await Promise.all(workers);

  const sample = jobs[0];
  if (sample) {
    const url = `${creds.publicBaseUrl}/${sample.key}`;
    let lastStatus = 0;
    for (let attempt = 1; attempt <= 6; attempt += 1) {
      const head = await fetch(url, { method: 'HEAD' });
      lastStatus = head.status;
      if (head.ok) {
        console.log(`public URL OK: ${url}`);
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
    if (lastStatus >= 400) console.warn(`warning: public URL check got ${lastStatus}: ${url}`);
  }
  console.log(`done: ${done} objects, ${(bytes / 1024).toFixed(1)} KiB -> ${creds.bucket}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
