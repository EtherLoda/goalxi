#!/usr/bin/env node
/**
 * MOSS-IMAGE stadium catalog for GoalXI.
 *
 * Five ground tiers crossed with art directions. Each style carries a few named
 * variants so a direction can be reviewed before the full set is rendered.
 * Art direction brief (2026-11-29): pure white background, no floodlights.
 */
import { writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(fileURLToPath(import.meta.url));

// 1152x720 is exactly the 16:10 box the stadium stage books, and both sides are
// multiples of 16 so the Flux2 latent does not round.
const common = {
  width: 1152,
  height: 720,
  steps: 28,
  cfg: 4,
  sampler: 'euler',
  scheduler: 'simple',
  seedBase: 51000,
  frame:
    'generic unbranded stadium, club-neutral, no visible lettering on any surface, blank advertising boards, no floodlights, no light towers, no lamp posts, plain daylight, wide landscape composition, centred, high detail',
  negative:
    'floodlight, floodlights, floodlight pylon, stadium light tower, light mast, lamp post, floodlit, night, dark sky, spotlights, beige background, cream background, off-white background, sky, sky gradient, coloured background, gradient background, grey background, light grey floor, studio floor, ground plane, floor reflection, cast shadow, drop shadow, vignette, text, lettering, words, typography, watermark, logo, brand logo, club crest, badge, sponsor logo, advertising lettering, distorted architecture, warped geometry, impossible stairs, melted stands, blurry, low quality, jpeg artifacts, oversaturated, cartoon caricature, futuristic sci-fi dome, spaceship, floating building, tilted horizon',
};

const tiers = [
  {
    level: 1,
    label: 'Tier 1 · 社区球场',
    capacity: '~8,000',
    prompt:
      'a small lower-league football ground with one covered terrace along a single side, low concrete perimeter wall, a few rows of open standing terracing on the other sides, a small brick clubhouse and a modest turnstile gate',
  },
  {
    level: 2,
    label: 'Tier 2 · 地区球场',
    capacity: '~15,000',
    prompt:
      'a modest two-stand football ground, a cantilever roof over the main seated stand, open terracing opposite, low corner walls, a simple turnstile block and a small ticket office',
  },
  {
    level: 3,
    label: 'Tier 3 · 城市球场',
    capacity: '~25,000',
    prompt:
      'a compact enclosed football stadium with covered stands on three sides, a continuous single-tier bowl, corner infill seating and a modest main-stand facade',
  },
  {
    level: 4,
    label: 'Tier 4 · 甲级球场',
    capacity: '~35,000',
    prompt:
      'a modern football stadium with four fully covered cantilever stands forming a closed bowl, two tiers on the main stand, a glass concourse frontage and a large screen in one corner',
  },
  {
    level: 5,
    label: 'Tier 5 · 顶级球场',
    capacity: '~50,000',
    prompt:
      'a large modern football arena with a sweeping continuous roof over a full two-tier bowl, a glass and steel facade with exposed trusses, a big screen corner and a wide landscaped plaza',
  },
];

const styles = [
  {
    id: 'isometric',
    label: '建筑等距渲染',
    seedOffset: 0,
    prompt:
      'isometric architectural illustration, three-quarter aerial view from above one corner with the entire ground in frame, precisely drawn green pitch with crisp white markings and two goals, smooth matte materials, muted palette of warm off-white concrete, slate-blue seats and fresh green turf, pure white seamless background, one soft drop shadow beneath the building, no people, no floodlights',
    variants: [
      {
        id: 'a1',
        label: 'A1 平面矢量',
        prompt:
          'clean flat vector shading with soft ambient occlusion, ultra clean editorial architecture rendering',
      },
      {
        id: 'a2',
        label: 'A2 柔光黏土',
        prompt:
          'soft 3D clay-render look, gentle studio light from the upper left, smooth rounded geometry, subtle shadow gradient',
      },
      {
        id: 'a3',
        label: 'A3 单色线稿',
        prompt:
          'monochrome architectural drawing, only thin dark ink linework and light grey hatching on plain white, no colour fills, technical elevation precision',
      },
    ],
  },
  {
    id: 'isometric-cool',
    label: '建筑等距渲染 · 冷色',
    seedOffset: 150,
    prompt:
      'isometric architectural illustration, three-quarter aerial view from above one corner with the entire ground in frame, precisely drawn green pitch with crisp white markings and two goals, cool slate and graphite materials, steel blue seats, glass facade, flat even lighting, isolated on a pure white seamless background, no floor, no ground plane, no gradient, no vignette, no drop shadow, crisp clean silhouette edge, no people, no floodlights',
    // Tiers 4 and 5 only swap the building body: the A4 camera, light and palette
    // stay identical to tiers 1-3 so the five reads as one ground that grew. The
    // two shapes are only *reminiscent* of famous grounds, never copies.
    tierBodies: {
      4:
        'a large football ground with four separate two-tier stands under gently curved cantilever roofs, slender white roof supports, a high glazed main facade with brick piers and open corners between the stands',
      5:
        'a large football arena wrapped in one rounded shell of diamond-shaped translucent panels, elliptical plan with a softly curving continuous roof, a glazed ground-level concourse and minimal exposed structure',
    },
    variants: [
      {
        id: 'a4',
        label: 'A4 冷色石板',
        prompt:
          'cool graphite and steel-blue palette, crisp material contrast, premium dark-tech sports architecture look, silhouette fully separated from a flat white backdrop',
      },
    ],
  },
  {
    id: 'poster',
    label: '现代海报插画',
    seedOffset: 300,
    prompt:
      'editorial football poster illustration, elevated three-quarter view, simplified geometric architecture, layered paper-cut shapes with crisp edges, limited palette of deep navy, warm cream, terracotta and pitch green, long flat shadows, no floodlights',
    variants: [
      {
        id: 'd1',
        label: 'D1 纸片拼贴',
        prompt:
          'on a pure white #ffffff background with no sky and no horizon, subtle grainy print texture, flat screen-printed colour blocks, modern club identity art',
      },
      {
        id: 'd2',
        label: 'D2 极简色块',
        prompt:
          'bold minimal flat vector, only four colours, chunky geometric masses, clean solid pure white background with no sky, no texture',
      },
      {
        id: 'd3',
        label: 'D3 丝印双色',
        prompt:
          'risograph screenprint, two-colour overprint, visible halftone dots and slight misregistration, plain pure white paper background, no sky',
      },
    ],
  },
];

const payload = { common, tiers, styles };
await writeFile(join(ROOT, 'styles.json'), JSON.stringify(payload, null, 2) + '\n');
console.log('Wrote ' + tiers.length + ' tiers / ' + styles.length + ' styles to styles.json');