#!/usr/bin/env node
/**
 * MOSS-IMAGE staff portrait pipeline for GoalXI.
 *
 * Submits the workflow in workflow.api.json to a local ComfyUI server, downloads
 * the PNGs, and writes a 2-size WebP set (360 list + 96 avatar) plus a labelled contact sheet.
 *
 * Usage:
 *   node tools/comfyui/moss-staff-portraits/generate.mjs
 *   node tools/comfyui/moss-staff-portraits/generate.mjs --roles strength_coach,team_doctor
 *   node tools/comfyui/moss-staff-portraits/generate.mjs --variants 2 --force
 *   node tools/comfyui/moss-staff-portraits/generate.mjs --post-only
 *   node tools/comfyui/moss-staff-portraits/generate.mjs --sheet-only
 *   node tools/comfyui/moss-staff-portraits/generate.mjs --no-post
 */
import { readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../../..');
const OUT_ROOT = join(ROOT, 'artifacts/staff-portrait-samples/moss');
const RAW_DIR = join(OUT_ROOT, 'raw');
const SIZE_DIRS = {
  '360': join(OUT_ROOT, '360'),
  '96': join(OUT_ROOT, '96'),
};

const args = process.argv.slice(2);
const argValue = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const hasFlag = (name) => args.includes(name);
const BASE_URL = argValue('--base-url', process.env.COMFYUI_URL || 'http://127.0.0.1:8188').replace(/\/$/, '');
const ONLY = argValue('--roles', '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const LIMIT = Math.max(0, Number(argValue('--variants', '0')) || 0);
const FORCE = hasFlag('--force');
const POST_ONLY = hasFlag('--post-only');
const NO_POST = hasFlag('--no-post');
const SHEET_ONLY = hasFlag('--sheet-only');

const catalog = JSON.parse(await readFile(join(HERE, 'roles.json'), 'utf8'));
const baseWorkflow = JSON.parse(await readFile(join(HERE, 'workflow.api.json'), 'utf8'));
const common = catalog.common;

await Promise.all([
  mkdir(RAW_DIR, { recursive: true }),
  ...Object.values(SIZE_DIRS).map((dir) => mkdir(dir, { recursive: true })),
]);

function buildPrompt(role, variant) {
  return `A ${variant.age}-year-old ${variant.subject} ${variant.gender} ${role.title} with ${variant.features}, wearing ${variant.outfit}, ${role.context}. ${common.style}`.trim();
}

function workflowFor(role, variant) {
  const wf = structuredClone(baseWorkflow);
  wf['4'].inputs.text = buildPrompt(role, variant);
  wf['5'].inputs.text = common.negative;
  wf['6'].inputs.width = common.width;
  wf['6'].inputs.height = common.height;
  wf['7'].inputs.seed = variant.seed;
  wf['7'].inputs.steps = common.steps;
  wf['7'].inputs.cfg = common.cfg;
  wf['7'].inputs.sampler_name = common.sampler;
  wf['7'].inputs.scheduler = common.scheduler;
  wf['9'].inputs.filename_prefix = `moss-staff/${variant.key}`;
  return wf;
}

async function api(path, options) {
  const res = await fetch(`${BASE_URL}${path}`, {
    ...options,
    headers: { 'content-type': 'application/json', ...(options?.headers || {}) },
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`ComfyUI ${path} ${res.status}: ${text.slice(0, 1200)}`);
  }
  return res;
}

async function submit(workflow) {
  const res = await api('/prompt', {
    method: 'POST',
    body: JSON.stringify({ prompt: workflow, client_id: randomUUID() }),
  });
  const body = await res.json();
  if (body.node_errors && Object.keys(body.node_errors).length > 0) {
    throw new Error(`ComfyUI rejected workflow: ${JSON.stringify(body.node_errors).slice(0, 1600)}`);
  }
  if (!body.prompt_id) throw new Error(`ComfyUI returned no prompt_id: ${JSON.stringify(body)}`);
  return body.prompt_id;
}

async function waitFor(promptId, timeoutMs = 15 * 60_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const res = await api(`/history/${promptId}`);
    const history = await res.json();
    const entry = history[promptId];
    if (entry) {
      if (entry.status?.status_str === 'error') {
        throw new Error(`ComfyUI generation failed: ${JSON.stringify(entry.status).slice(0, 1600)}`);
      }
      if (entry.outputs && Object.keys(entry.outputs).length > 0) return entry;
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`Timed out waiting for ComfyUI prompt ${promptId}`);
}

async function download(file, target) {
  const query = new URLSearchParams({
    filename: file.filename,
    subfolder: file.subfolder || '',
    type: file.type || 'output',
  });
  const res = await fetch(`${BASE_URL}/view?${query}`);
  if (!res.ok) throw new Error(`download ${file.filename}: HTTP ${res.status}`);
  await writeFile(target, Buffer.from(await res.arrayBuffer()));
}

async function generateOne(role, variant, rawPath) {
  if (POST_ONLY) return;
  if (!FORCE) {
    try {
      const info = await stat(rawPath);
      if (info.size > 1024) {
        console.log(`  raw exists, skip  ${variant.key}`);
        return;
      }
    } catch {}
  }
  const promptId = await submit(workflowFor(role, variant));
  console.log(`  queued ${variant.key}  seed=${variant.seed}  prompt=${promptId}`);
  const entry = await waitFor(promptId);
  const images = entry.outputs?.['9']?.images || [];
  if (images.length === 0) throw new Error(`no SaveImage output for ${variant.key}`);
  await download(images[0], rawPath);
  const meta = await sharp(rawPath).metadata();
  console.log(`  saved ${variant.key}  ${meta.width}x${meta.height}`);
}

async function postprocess(variant, rawPath) {
  const key = variant.key;
  const source = sharp(rawPath).rotate().resize(720, 900, { fit: 'cover', position: 'centre' });
  const webp360 = join(SIZE_DIRS['360'], `${key}.webp`);
  const webp96 = join(SIZE_DIRS['96'], `${key}.webp`);
  await source.clone().resize(360, 450, { fit: 'cover' }).webp({ quality: 58, effort: 6 }).toFile(webp360);
  await source.clone().resize(96, 120, { fit: 'cover' }).webp({ quality: 62, effort: 6 }).toFile(webp96);
  return { webp360, webp96 };
}

function roleAccent(role) {
  return {
    FITNESS_COACH: '#4ade80',
    STRENGTH_COACH: '#f2c14e',
    PSYCHOLOGY_COACH: '#b786ff',
    TECHNICAL_COACH: '#58a6ff',
    SET_PIECE_COACH: '#fb923c',
    GOALKEEPER_COACH: '#2dd4bf',
    TEAM_DOCTOR: '#e5e7eb',
    TACTICAL_ASSISTANT: '#22d3ee',
    FINANCE_DIRECTOR: '#f87171',
    PSYCHOLOGY_EXPERT: '#f472b6',
    YOUTH_COACH: '#34d399',
    YOUTH_SCOUT: '#a3e635',
    YOUTH_ANALYST: '#60a5fa',
  }[role.role] || '#58a6ff';
}

function escapeXml(s) {
  return String(s).replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]));
}

async function makeCard(role, variant, variantNumber) {
  const imgPath = join(SIZE_DIRS['360'], `${variant.key}.webp`);
  const W = 360, H = 450, LABEL = 58, PAD = 10;
  const accent = roleAccent(role);
  const labelSvg = `
    <svg width="${W + PAD * 2}" height="${LABEL}" xmlns="http://www.w3.org/2000/svg">
      <rect width="100%" height="100%" fill="#0b1017"/>
      <rect x="0" y="0" width="4" height="100%" fill="${accent}"/>
      <text x="16" y="24" fill="#f4f7fb" font-family="Segoe UI, Microsoft YaHei, sans-serif" font-size="18" font-weight="700">${escapeXml(variant.name)}</text>
      <text x="16" y="46" fill="#8d9aab" font-family="Segoe UI, Microsoft YaHei, sans-serif" font-size="13">${escapeXml(variant.gender === 'female' ? 'F' : 'M')}${variantNumber} · ${escapeXml(role.label)} · ${escapeXml(variant.nationality)}</text>
      <text x="${W + PAD * 2 - 10}" y="24" text-anchor="end" fill="${accent}" font-family="Segoe UI, sans-serif" font-size="12" font-weight="700">${escapeXml(role.role.replaceAll('_', ' '))}</text>
    </svg>`;
  const label = await sharp(Buffer.from(labelSvg)).png().toBuffer();
  return sharp(imgPath)
    .resize(W, H, { fit: 'cover' })
    .extend({ bottom: LABEL, left: PAD, right: PAD, background: '#0b1017' })
    .composite([{ input: label, left: 0, top: H }])
    .png()
    .toBuffer();
}

async function contactSheet(items) {
  const cols = Math.min(5, Math.max(1, items.length));
  const rows = Math.ceil(items.length / cols);
  const cardW = 380, cardH = 508, gap = 18, titleH = 108, margin = 24;
  const width = margin * 2 + cols * cardW + (cols - 1) * gap;
  const height = titleH + rows * cardH + (rows - 1) * gap + margin;
  const variants = catalog.roles.reduce((n, r) => n + r.variants.length, 0);
  const title = `
    <svg width="${width}" height="${titleH}" xmlns="http://www.w3.org/2000/svg">
      <text x="${margin}" y="48" fill="#f4f7fb" font-family="Segoe UI, Microsoft YaHei, sans-serif" font-size="28" font-weight="700" letter-spacing="1">GOALXI · STAFF PORTRAITS</text>
      <text x="${margin}" y="76" fill="#8d9aab" font-family="Segoe UI, Microsoft YaHei, sans-serif" font-size="14">MOSS-IMAGE · ${catalog.roles.length} roles · ${variants} variants · 360×450 list / 96×120 avatar</text>
      <line x1="${margin}" y1="94" x2="${width - margin}" y2="94" stroke="#1f2a37" stroke-width="1"/>
    </svg>`;
  const composites = [{ input: await sharp(Buffer.from(title)).png().toBuffer(), left: 0, top: 0 }];
  for (let i = 0; i < items.length; i++) {
    const { role, variant, variantNumber } = items[i];
    const card = await makeCard(role, variant, variantNumber);
    const col = i % cols, row = Math.floor(i / cols);
    composites.push({ input: card, left: margin + col * (cardW + gap), top: titleH + row * (cardH + gap) });
  }
  const out = join(OUT_ROOT, 'contact-sheet.webp');
  await sharp({ create: { width, height, channels: 4, background: '#070b10' } })
    .composite(composites)
    .webp({ quality: 88, effort: 6 })
    .toFile(out);
  return out;
}

const selected = catalog.roles.filter((r) => ONLY.length === 0 || ONLY.includes(r.id));
if (selected.length === 0) {
  console.error(`No roles matched: ${ONLY.join(', ')}`);
  process.exit(1);
}

const manifestPath = join(OUT_ROOT, 'manifest.json');
let manifest = { generatedAt: null, baseUrl: BASE_URL, model: {}, settings: {}, portraits: [] };
try { manifest = JSON.parse(await readFile(manifestPath, 'utf8')); } catch {}
manifest.generatedAt = new Date().toISOString();
manifest.baseUrl = BASE_URL;
manifest.model = {
  unet: baseWorkflow['1'].inputs.unet_name,
  clip: baseWorkflow['2'].inputs.clip_name,
  clipType: baseWorkflow['2'].inputs.type,
  vae: baseWorkflow['3'].inputs.vae_name,
};
manifest.settings = {
  width: common.width,
  height: common.height,
  steps: common.steps,
  cfg: common.cfg,
  sampler: common.sampler,
  scheduler: common.scheduler,
  style: common.style,
  negative: common.negative,
};

for (const role of selected) {
  const variants = LIMIT > 0 ? role.variants.slice(0, LIMIT) : role.variants;
  for (let i = 0; i < variants.length; i++) {
    const variant = variants[i];
    const variantNumber = role.variants.indexOf(variant) + 1;
    if (SHEET_ONLY) continue;
    const rawPath = join(RAW_DIR, `${variant.key}.png`);
    console.log(`\n[${role.id}] ${role.label} / ${variant.name} / ${variant.gender} ${variant.nationality} / seed ${variant.seed}`);
    await generateOne(role, variant, rawPath);
    if (NO_POST) continue;
    const paths = await postprocess(variant, rawPath);
    const sizes = {};
    for (const [k, p] of Object.entries(paths)) sizes[k] = (await stat(p)).size;
    const portrait = {
      id: role.id,
      portraitKey: variant.key,
      variant: variantNumber,
      code: `${variant.gender === 'female' ? 'F' : 'M'}${variantNumber}`,
      role: role.role,
      label: role.label,
      name: variant.name,
      gender: variant.gender,
      nationality: variant.nationality,
      seed: variant.seed,
      prompt: buildPrompt(role, variant),
      raw: `raw/${variant.key}.png`,
      webp360: `360/${variant.key}.webp`,
      webp96: `96/${variant.key}.webp`,
      sizes,
    };
    const existing = manifest.portraits.findIndex((p) => p.portraitKey === variant.key);
    if (existing >= 0) manifest.portraits[existing] = portrait;
    else manifest.portraits.push(portrait);
  }
}

if (!NO_POST) {
  const sheetItems = catalog.roles.flatMap((role) =>
    manifest.portraits
      .filter((p) => p.id === role.id)
      .sort((a, b) => a.variant - b.variant)
      .map((p) => ({
        role,
        variant: role.variants[p.variant - 1],
        variantNumber: p.variant,
      }))
      .filter((item) => Boolean(item.variant)),
  );
  const sheet = await contactSheet(sheetItems);
  manifest.contactSheet = 'contact-sheet.webp';
  await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  console.log(`\ncontact sheet: ${sheet}`);
  console.log(`manifest:      ${manifestPath}`);

}

const total = manifest.portraits.reduce(
  (sum, p) => sum + Object.values(p.sizes || {}).reduce((a, b) => a + b, 0),
  0,
);
console.log(`\nDone. ${manifest.portraits.length} portrait(s), ${(total / 1024).toFixed(1)} KiB across both WebP sizes.`);
