#!/usr/bin/env node
/**
 * MOSS-IMAGE stadium render pipeline for GoalXI.
 *
 * Submits workflow.api.json to a local ComfyUI server for every (style variant,
 * tier) pair in styles.json, keeps the raw 1152x720 PNG under artifacts, and
 * writes the review WebP plus a labelled contact sheet.
 *
 * Usage:
 *   node tools/comfyui/moss-stadium/generate-stadium.mjs
 *   node tools/comfyui/moss-stadium/generate-stadium.mjs --styles isometric
 *   node tools/comfyui/moss-stadium/generate-stadium.mjs --units isometric-a1,poster-d2
 *   node tools/comfyui/moss-stadium/generate-stadium.mjs --tiers 1,3,5
 *   node tools/comfyui/moss-stadium/generate-stadium.mjs --units poster-d1 --force
 *   node tools/comfyui/moss-stadium/generate-stadium.mjs --sheet-only
 */
import { readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';

const ROOT = dirname(fileURLToPath(import.meta.url));
const OUT_ROOT = resolve(ROOT, '../../../artifacts/stadium-samples');
const RAW_DIR = join(OUT_ROOT, 'raw');
const catalog = JSON.parse(await readFile(join(ROOT, 'styles.json'), 'utf8'));
const workflowTemplate = JSON.parse(await readFile(join(ROOT, 'workflow.api.json'), 'utf8'));
const common = catalog.common;

function argValue(name, fallback) {
  const index = process.argv.indexOf('--' + name);
  if (index === -1 || index + 1 >= process.argv.length) return fallback;
  return process.argv[index + 1];
}

const BASE_URL = argValue('base-url', process.env.COMFYUI_URL || 'http://127.0.0.1:8188').replace(/\/+$/, '');
const ONLY_STYLES = (argValue('styles', '') || '').split(',').filter(Boolean);
const ONLY_UNITS = (argValue('units', '') || '').split(',').filter(Boolean);
const ONLY_TIERS = (argValue('tiers', '') || '').split(',').filter(Boolean).map(Number);
const FORCE = process.argv.includes('--force');
const SHEET_ONLY = process.argv.includes('--sheet-only');

// Flat list of renderable units: one entry per (style variant, tier).
const units = [];
for (const style of catalog.styles) {
  for (const variant of style.variants) {
    units.push({
      key: style.id + '-' + variant.id,
      styleId: style.id,
      styleLabel: style.label,
      variantId: variant.id,
      variantLabel: variant.label,
      seedOffset: style.seedOffset + (variant.seedOffset || 0),
      prompt: style.prompt + ', ' + variant.prompt,
      tierBodies: style.tierBodies || {},
    });
  }
}

const selectedUnits = units.filter((unit) => {
  if (ONLY_UNITS.length > 0) return ONLY_UNITS.includes(unit.key);
  if (ONLY_STYLES.length > 0) return ONLY_STYLES.includes(unit.styleId) || ONLY_STYLES.includes(unit.key);
  return true;
});
const tiers = catalog.tiers.filter((t) => ONLY_TIERS.length === 0 || ONLY_TIERS.includes(t.level));
if (selectedUnits.length === 0 || tiers.length === 0) {
  console.error('No unit or tier matched the filters.');
  process.exit(1);
}

function buildPrompt(unit, tier) {
  const body = unit.tierBodies[tier.level] || tier.prompt;
  const base = body + '. ' + unit.prompt;
  return base + '. ' + common.frame + '.';
}

function workflowFor(unit, tier, seed) {
  const wf = structuredClone(workflowTemplate);
  wf['4'].inputs.text = buildPrompt(unit, tier);
  wf['5'].inputs.text = common.negative;
  wf['6'].inputs.width = common.width;
  wf['6'].inputs.height = common.height;
  wf['7'].inputs.seed = seed;
  wf['7'].inputs.steps = common.steps;
  wf['7'].inputs.cfg = common.cfg;
  wf['7'].inputs.sampler_name = common.sampler;
  wf['7'].inputs.scheduler = common.scheduler;
  wf['9'].inputs.filename_prefix = 'moss-stadium/' + unit.key + '__tier' + tier.level;
  return wf;
}

async function submit(workflow) {
  const res = await fetch(BASE_URL + '/prompt', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ prompt: workflow, client_id: randomUUID() }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error('ComfyUI rejected workflow: ' + res.status + ' ' + text.slice(0, 800));
  const body = JSON.parse(text);
  if (body.node_errors && Object.keys(body.node_errors).length > 0) {
    throw new Error('ComfyUI rejected workflow: ' + JSON.stringify(body.node_errors).slice(0, 800));
  }
  return body.prompt_id;
}

async function waitFor(promptId) {
  const deadline = Date.now() + 15 * 60 * 1000;
  while (Date.now() < deadline) {
    const res = await fetch(BASE_URL + '/history/' + promptId);
    if (res.ok) {
      const history = await res.json();
      const entry = history[promptId];
      if (entry) {
        if (entry.status && entry.status.status_str === 'error') {
          throw new Error('ComfyUI reported an error: ' + JSON.stringify(entry.status).slice(0, 800));
        }
        const images = entry.outputs && entry.outputs['9'] && entry.outputs['9'].images;
        if (images && images.length > 0) return images[0];
      }
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error('Timeout waiting for ' + promptId);
}

async function download(image) {
  const url = BASE_URL + '/view?filename=' + encodeURIComponent(image.filename) +
    '&subfolder=' + encodeURIComponent(image.subfolder || '') +
    '&type=' + encodeURIComponent(image.type || 'output');
  const res = await fetch(url);
  if (!res.ok) throw new Error('Download failed: ' + res.status);
  return Buffer.from(await res.arrayBuffer());
}

async function isFile(path) {
  try {
    const info = await stat(path);
    return info.isFile();
  } catch {
    return false;
  }
}

async function render(unit, tier) {
  const key = unit.key + '__tier' + tier.level;
  const rawPath = join(RAW_DIR, key + '.png');
  if (!FORCE && (await isFile(rawPath))) {
    return { key, rawPath, reused: true };
  }
  const seed = common.seedBase + unit.seedOffset + tier.level;
  const promptId = await submit(workflowFor(unit, tier, seed));
  console.log('  queued ' + key + '  seed=' + seed + '  prompt=' + promptId);
  const image = await waitFor(promptId);
  const buffer = await download(image);
  await mkdir(RAW_DIR, { recursive: true });
  await writeFile(rawPath, buffer);
  console.log('  saved ' + key + '  ' + image.filename);
  return { key, rawPath, reused: false, seed };
}

async function toWebp(rawPath, key) {
  const out = join(OUT_ROOT, key + '.webp');
  await mkdir(OUT_ROOT, { recursive: true });
  const info = await sharp(rawPath)
    .rotate()
    .resize(undefined, undefined, { fit: 'inside' })
    .webp({ quality: 82, effort: 6 })
    .toFile(out);
  return { out, bytes: info.size };
}

function escapeXml(value) {
  return String(value).replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]));
}

async function contactSheet(items) {
  const cols = 3;
  const imgW = 520;
  const imgH = 325;
  const labelH = 54;
  const gap = 18;
  const margin = 24;
  const titleH = 104;
  const rows = Math.ceil(items.length / cols);
  const width = margin * 2 + cols * imgW + (cols - 1) * gap;
  const height = titleH + rows * (imgH + labelH) + (rows - 1) * gap + margin;
  const title = [
    '<svg width="' + width + '" height="' + titleH + '" xmlns="http://www.w3.org/2000/svg">',
    '<text x="' + margin + '" y="46" fill="#f4f7fb" font-family="Segoe UI, Microsoft YaHei, sans-serif" font-size="28" font-weight="700" letter-spacing="1">GOALXI · STADIUM STYLES</text>',
    '<text x="' + margin + '" y="74" fill="#8d9aab" font-family="Segoe UI, Microsoft YaHei, sans-serif" font-size="14">MOSS-IMAGE · ' + items.length + ' renders · 1152x720 · white background · no floodlights</text>',
    '<line x1="' + margin + '" y1="92" x2="' + (width - margin) + '" y2="92" stroke="#1f2a37" stroke-width="1"/>',
    '</svg>',
  ].join('');
  const composites = [{ input: await sharp(Buffer.from(title)).png().toBuffer(), left: 0, top: 0 }];
  for (let index = 0; index < items.length; index++) {
    const item = items[index];
    const label = [
      '<svg width="' + imgW + '" height="' + labelH + '" xmlns="http://www.w3.org/2000/svg">',
      '<rect width="100%" height="100%" fill="#0b1017"/>',
      '<rect x="0" y="0" width="4" height="100%" fill="#58a6ff"/>',
      '<text x="16" y="23" fill="#f4f7fb" font-family="Segoe UI, Microsoft YaHei, sans-serif" font-size="17" font-weight="700">' + escapeXml(item.styleLabel) + '</text>',
      '<text x="16" y="45" fill="#8d9aab" font-family="Segoe UI, Microsoft YaHei, sans-serif" font-size="13">' + escapeXml(item.variantLabel + ' · ' + item.tierLabel) + '</text>',
      '<text x="' + (imgW - 12) + '" y="24" text-anchor="end" fill="#58a6ff" font-family="Segoe UI, sans-serif" font-size="12" font-weight="700">' + escapeXml(item.key) + '</text>',
      '</svg>',
    ].join('');
    const labelPng = await sharp(Buffer.from(label)).png().toBuffer();
    const card = await sharp(item.webp)
      .resize(imgW, imgH, { fit: 'cover' })
      .extend({ bottom: labelH, background: '#0b1017' })
      .composite([{ input: labelPng, left: 0, top: imgH }])
      .png()
      .toBuffer();
    composites.push({ input: card, left: margin + (index % cols) * (imgW + gap), top: titleH + Math.floor(index / cols) * (imgH + labelH + gap) });
  }
  const out = join(OUT_ROOT, 'contact-sheet.webp');
  await sharp({ create: { width, height, channels: 4, background: '#070b10' } })
    .composite(composites)
    .webp({ quality: 88, effort: 6 })
    .toFile(out);
  return out;
}

const manifestPath = join(OUT_ROOT, 'manifest.json');
let manifest = { samples: [] };
try {
  manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
} catch {
  manifest = { samples: [] };
}

const samples = [];
for (const unit of selectedUnits) {
  console.log('[' + unit.key + '] ' + unit.styleLabel + ' / ' + unit.variantLabel);
  for (const tier of tiers) {
    const key = unit.key + '__tier' + tier.level;
    const rawPath = join(RAW_DIR, key + '.png');
    if (SHEET_ONLY) {
      if (!(await isFile(rawPath))) {
        console.log('  missing raw for ' + key + ', skipped');
        continue;
      }
    }
    const rendered = SHEET_ONLY ? { key, rawPath } : await render(unit, tier);
    if (!SHEET_ONLY) {
      const { out, bytes } = await toWebp(rendered.rawPath, key);
      console.log('  webp ' + out + '  ' + (bytes / 1024).toFixed(1) + ' KiB');
    }
    samples.push({
      key,
      unit: unit.key,
      style: unit.styleId,
      styleLabel: unit.styleLabel,
      variant: unit.variantId,
      variantLabel: unit.variantLabel,
      tier: tier.level,
      tierLabel: tier.label,
      webp: join(OUT_ROOT, key + '.webp'),
      bytes: 0,
    });
  }
}

// Drop entries that belong to a retired style or variant so the sheet only
// ever shows the current catalog.
const knownUnits = new Set(units.map((unit) => unit.key));
const byKey = new Map(
  manifest.samples.filter((sample) => knownUnits.has(sample.unit)).map((sample) => [sample.key, sample]),
);

async function keptSamples(entries) {
  const kept = [];
  for (const sample of entries.values()) {
    if (await isFile(sample.webp)) kept.push(sample);
  }
  return kept;
}
for (const sample of samples) byKey.set(sample.key, { ...(byKey.get(sample.key) || {}), ...sample });
manifest = {
  renderedAt: new Date().toISOString(),
  model: 'moss_image_sft_int8_convrot',
  settings: {
    width: common.width,
    height: common.height,
    steps: common.steps,
    cfg: common.cfg,
    sampler: common.sampler,
    scheduler: common.scheduler,
  },
  samples: (await keptSamples(byKey)).sort((a, b) =>
    (String(a.unit) + String(a.tier).padStart(2, '0')).localeCompare(
      String(b.unit) + String(b.tier).padStart(2, '0'),
      'en',
    ),
  ),
};
await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
console.log('manifest: ' + manifestPath);

const sheetItems = [];
for (const sample of manifest.samples) {
  if (await isFile(sample.webp)) sheetItems.push(sample);
}
if (sheetItems.length > 0) {
  const sheet = await contactSheet(sheetItems);
  console.log('contact sheet: ' + sheet);
}
console.log('Done. ' + samples.length + ' render(s).');