#!/usr/bin/env node
/**
 * Mock the club stadium stage so a new render set can be judged in context.
 * Renders each level the way StadiumStage draws it: dark card, floodlight pool
 * behind the model, the art anchored above the readout band, vignette on top.
 */
import { mkdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = dirname(fileURLToPath(import.meta.url));
const WORKSPACE = resolve(ROOT, '../../..');
const ASSETS = join(WORKSPACE, 'web/src/assets/stadium');
const OUT = join(WORKSPACE, 'artifacts/stadium-samples/stage-mock.webp');

const CARD_W = 760;
const CARD_H = 475;
const GAP = 22;
const MARGIN = 26;
const BAND = 84;

function glowSvg() {
  return Buffer.from(
    '<svg width="' + CARD_W + '" height="' + CARD_H + '" xmlns="http://www.w3.org/2000/svg">' +
      '<defs><radialGradient id="g"><stop offset="0" stop-color="#3f7f5f" stop-opacity="0.55"/>' +
      '<stop offset="0.56" stop-color="#3f7f5f" stop-opacity="0.18"/>' +
      '<stop offset="0.78" stop-color="#3f7f5f" stop-opacity="0"/></radialGradient>' +
      '<radialGradient id="v"><stop offset="0.42" stop-color="#000" stop-opacity="0"/>' +
      '<stop offset="1" stop-color="#05080b" stop-opacity="0.82"/></radialGradient></defs>' +
      '<ellipse cx="' + CARD_W / 2 + '" cy="' + CARD_H * 0.52 + '" rx="' + CARD_W * 0.43 + '" ry="' + CARD_H * 0.29 + '" fill="url(#g)"/>' +
      '<rect width="100%" height="100%" fill="url(#v)"/>' +
    '</svg>',
  );
}

async function card(level) {
  const art = await sharp(join(ASSETS, 'level-' + level + '.webp'))
    .resize({ width: CARD_W - 40, height: CARD_H - BAND - 24, fit: 'inside' })
    .toBuffer();
  const meta = await sharp(art).metadata();
  const label = Buffer.from(
    '<svg width="' + CARD_W + '" height="' + BAND + '" xmlns="http://www.w3.org/2000/svg">' +
      '<text x="24" y="34" fill="#e8eef6" font-family="Segoe UI, sans-serif" font-size="19" font-weight="700">Tier ' + level + '</text>' +
      '<text x="' + (CARD_W - 24) + '" y="34" text-anchor="end" fill="#7fd1a8" font-family="Segoe UI, sans-serif" font-size="13">level-' + level + '.webp</text>' +
      '<text x="24" y="60" fill="#8d9aab" font-family="Segoe UI, sans-serif" font-size="13">stadium stage mock · 16:10 card</text>' +
    '</svg>',
  );
  return sharp({ create: { width: CARD_W, height: CARD_H, channels: 4, background: '#121922' } })
    .composite([
      { input: glowSvg(), left: 0, top: 0 },
      { input: art, left: Math.round((CARD_W - (meta.width || 0)) / 2), top: Math.max(8, CARD_H - BAND - (meta.height || 0) - 10) },
      { input: label, left: 0, top: CARD_H - BAND },
    ])
    .png()
    .toBuffer();
}

const cols = 2;
const rows = 3;
const width = MARGIN * 2 + cols * CARD_W + (cols - 1) * GAP;
const height = MARGIN * 2 + rows * CARD_H + (rows - 1) * GAP;
const composites = [];
for (let level = 1; level <= 5; level++) {
  const index = level - 1;
  composites.push({
    input: await card(level),
    left: MARGIN + (index % cols) * (CARD_W + GAP),
    top: MARGIN + Math.floor(index / cols) * (CARD_H + GAP),
  });
}
await mkdir(dirname(OUT), { recursive: true });
await sharp({ create: { width, height, channels: 4, background: '#05080b' } })
  .composite(composites)
  .webp({ quality: 90, effort: 6 })
  .toFile(OUT);
console.log('stage mock: ' + OUT);