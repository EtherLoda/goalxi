#!/usr/bin/env node
/**
 * Turn a white-background stadium render into a transparent game asset.
 *
 * The stage draws the art on a dark card, so the white studio background has to
 * go. The background is keyed by flood fill from the border (so white pitch
 * markings and glass highlights inside the silhouette survive), the alpha is
 * feathered, the matte is de-spilled against white, and the result is trimmed to
 * the drawn bounds so every tier book the same stage box.
 *
 * Usage:
 *   node tools/comfyui/moss-stadium/cutout.mjs
 *   node tools/comfyui/moss-stadium/cutout.mjs --units isometric-cool-a4 --tiers 1,2,3,4,5
 */
import { readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = dirname(fileURLToPath(import.meta.url));
const WORKSPACE = resolve(ROOT, '../../..');
const OUT_ROOT = join(WORKSPACE, 'artifacts/stadium-samples');
const RAW_DIR = join(OUT_ROOT, 'raw');
const CUT_DIR = join(OUT_ROOT, 'cutout');
const DEST_DIR = join(WORKSPACE, 'web/src/assets/stadium');

function argValue(name, fallback) {
  const index = process.argv.indexOf('--' + name);
  if (index === -1 || index + 1 >= process.argv.length) return fallback;
  return process.argv[index + 1];
}

const UNITS = (argValue('units', 'isometric-cool-a4') || '').split(',').filter(Boolean);
const TIERS = (argValue('tiers', '1,2,3,4,5') || '').split(',').filter(Boolean).map(Number);
const WHITE_MIN = 190;
const WHITE_SPREAD = 30;
const FEATHER = 0.7;
// The building occupies (1 - shrink) of the trimmed canvas. Padding with transparent
// margin is the only lever that changes a tier's drawn size in the stage, because
// the stage fits the bitmap with object-contain.
const SHRINK_BY_TIER = { 4: 0.06 };

async function isFile(path) {
  try {
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

function keyBackground(data, width, height) {
  const total = width * height;
  const alpha = new Uint8Array(total).fill(255);
  const seen = new Uint8Array(total);
  const stack = [];
  // Studio backdrops come out as a smooth light-grey sweep rather than flat
  // #ffffff, so the key walks the gradient instead of testing one threshold: a
  // pixel joins the background when it is bright and neutral AND its colour is
  // within STEP of the already-background pixel next to it.
  const background = (index) => {
    const r = data[index * 4];
    const g = data[index * 4 + 1];
    const b = data[index * 4 + 2];
    return Math.min(r, g, b) >= WHITE_MIN && Math.max(r, g, b) - Math.min(r, g, b) <= WHITE_SPREAD;
  };
  const similar = (a, b) => {
    for (let channel = 0; channel < 3; channel++) {
      if (Math.abs(data[a * 4 + channel] - data[b * 4 + channel]) > 5) return false;
    }
    return true;
  };
  for (let x = 0; x < width; x++) {
    stack.push(x, (height - 1) * width + x);
  }
  for (let y = 0; y < height; y++) {
    stack.push(y * width, y * width + width - 1);
  }
  while (stack.length > 0) {
    const index = stack.pop();
    if (seen[index] || !background(index)) continue;
    seen[index] = 1;
    alpha[index] = 0;
    const x = index % width;
    const y = (index - x) / width;
    const neighbours = [];
    if (x > 0) neighbours.push(index - 1);
    if (x < width - 1) neighbours.push(index + 1);
    if (y > 0) neighbours.push(index - width);
    if (y < height - 1) neighbours.push(index + width);
    for (const neighbour of neighbours) {
      if (!seen[neighbour] && background(neighbour) && similar(neighbour, index)) stack.push(neighbour);
    }
  }
  return alpha;
}

function boxBlur(source, width, height) {
  const pass = new Uint8Array(width * height);
  const out = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0;
      let count = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= width) continue;
          sum += source[ny * width + nx];
          count++;
        }
      }
      pass[y * width + x] = Math.round(sum / count);
    }
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0;
      let count = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= width) continue;
          sum += pass[ny * width + nx];
          count++;
        }
      }
      out[y * width + x] = Math.min(255, Math.round((sum / count) * 1.35));
    }
  }
  return out;
}

async function cutout(rawPath, key, tier) {
  const source = sharp(rawPath).ensureAlpha();
  const { data, info } = await source.raw().toBuffer({ resolveWithObject: true });
  const alpha = keyBackground(data, info.width, info.height);

  // Feather the hard flood-fill edge, then de-spill the antialiased rim against
  // the white it was rendered on, so no light halo survives on the dark card.
  const alphaPng = boxBlur(alpha, info.width, info.height);

  for (let index = 0; index < info.width * info.height; index++) {
    const a = alphaPng[index] / 255;
    data[index * 4 + 3] = alphaPng[index];
    if (a <= 0 || a >= 1) continue;
    for (let channel = 0; channel < 3; channel++) {
      const value = (data[index * 4 + channel] - 255 * (1 - a)) / a;
      data[index * 4 + channel] = Math.max(0, Math.min(255, Math.round(value)));
    }
  }

  const cut = sharp(Buffer.from(data), {
    raw: { width: info.width, height: info.height, channels: 4 },
  });

  const { info: bounds } = await cut.clone().trim({ threshold: 8 }).toBuffer({ resolveWithObject: true });
  const trimmedRaw = await cut.trim({ threshold: 8 }).png().toBuffer();
  const shrink = SHRINK_BY_TIER[tier] || 0;
  const padX = Math.round((bounds.width * shrink) / (1 - shrink) / 2);
  const padY = Math.round((bounds.height * shrink) / (1 - shrink) / 2);
  const trimmed = await sharp(trimmedRaw)
    .extend({
      top: 12 + padY,
      bottom: 12 + padY,
      left: 12 + padX,
      right: 12 + padX,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .png()
    .toBuffer();

  await mkdir(CUT_DIR, { recursive: true });
  const cutPath = join(CUT_DIR, key + '.png');
  await writeFile(cutPath, trimmed);

  return { cutPath, width: bounds.width, height: bounds.height };
}

async function exportAsset(cutPath, destPath) {
  const info = await sharp(cutPath)
    .resize({ width: 1600, kernel: 'lanczos3', withoutEnlargement: false })
    .webp({ quality: 88, effort: 6 })
    .toFile(destPath);
  return info;
}

async function previewBoard(items) {
  const cardW = 520;
  const cardH = 325;
  const gap = 14;
  const margin = 20;
  const cols = 3;
  const rows = Math.ceil(items.length / cols);
  const width = margin * 2 + cols * cardW + (cols - 1) * gap;
  const height = margin * 2 + rows * cardH + (rows - 1) * gap;
  const composites = [];
  for (let index = 0; index < items.length; index++) {
    const card = await sharp(items[index].cutPath)
      .resize(cardW - 20, cardH - 20, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png()
      .toBuffer();
    composites.push({
      input: card,
      left: margin + (index % cols) * (cardW + gap) + 10,
      top: margin + Math.floor(index / cols) * (cardH + gap) + 10,
    });
  }
  const out = join(OUT_ROOT, 'cutout-preview.webp');
  await sharp({ create: { width, height, channels: 4, background: '#0f141a' } })
    .composite(composites)
    .webp({ quality: 90, effort: 6 })
    .toFile(out);
  return out;
}

const made = [];
for (const unit of UNITS) {
  for (const tier of TIERS) {
    const key = unit + '__tier' + tier;
    const rawPath = join(RAW_DIR, key + '.png');
    if (!(await isFile(rawPath))) {
      console.log('missing raw for ' + key + ', skipped');
      continue;
    }
    const { cutPath, width, height } = await cutout(rawPath, key, tier);
    const destPath = join(DEST_DIR, 'level-' + tier + '.webp');
    const info = await exportAsset(cutPath, destPath);
    console.log(key + '  cut ' + width + 'x' + height + '  -> ' + destPath + '  ' + (info.size / 1024).toFixed(1) + ' KiB');
    made.push({ key, cutPath });
  }
}
if (made.length > 0) console.log('preview: ' + (await previewBoard(made)));
console.log('Done. ' + made.length + ' asset(s).');