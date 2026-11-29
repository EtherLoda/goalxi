# Stadium art pipeline (MOSS-IMAGE)

Generates the five club-stadium renders that `web/src/components/club/StadiumStage.tsx`
imports (`web/src/assets/stadium/level-1..5.webp`).

Art direction (locked 2026-11-29): **A4 冷色石板** — isometric architectural render,
cool graphite and steel-blue palette, pure white backdrop, no floodlights,
no ground shadow.

## Files

| File | Role |
| --- | --- |
| `build-catalog.mjs` | Writes `styles.json`: 5 tiers (community → elite, each described by what the ground physically has) and the art directions, each split into named variants (`a1`…`a4`, `d1`…`d3`). |
| `generate-stadium.mjs` | Submits `workflow.api.json` to ComfyUI for every (variant, tier). Raw PNG in `artifacts/stadium-samples/raw/`, review WebP next to it, merged `manifest.json`, labelled `contact-sheet.webp`. |
| `cutout.mjs` | Keys the white backdrop to alpha (gradient flood fill from the border so white pitch markings survive), feathers the edge, de-spills the rim, trims to the drawn bounds, writes `web/src/assets/stadium/level-N.webp` and a `cutout-preview.webp` board on the stage's dark colour. |
| `preview-stage.mjs` | Mocks the club stage (dark card, floodlight pool, readout band) so a set can be judged in context. |

Tiers 4 and 5 keep the exact A4 camera, light and graphite palette — only the
building body changes. `style.tierBodies[level]` replaces the tier text and the
shared style prompt is appended as usual, so the set still reads as one ground
that grew. Tier 4 is a four-stand ground with curved cantilever roofs and a
glazed brick-piered facade; tier 5 is a rounded rhombus-panelled shell on an
elliptical plan. Both are *reminiscent* of well-known arenas, deliberately not
copies — do not paste real club architecture into the prompt.

## Run

```bash
node tools/comfyui/moss-stadium/build-catalog.mjs
node tools/comfyui/moss-stadium/generate-stadium.mjs --units isometric-cool-a4 --tiers 1,2,3,4,5 --force
node tools/comfyui/moss-stadium/cutout.mjs
node tools/comfyui/moss-stadium/preview-stage.mjs
```

`--styles isometric,poster` renders every variant of a direction; `--units` picks
exact variants; `--sheet-only` rebuilds the manifest and contact sheet without
rendering. ComfyUI defaults to `http://127.0.0.1:8188` (`--base-url` or `COMFYUI_URL`
to override).

## Gotchas

- The white backdrop is a smooth studio sweep, not flat `#ffffff`; `cutout.mjs`
  walks the gradient (per-pixel neighbour similarity) instead of one threshold.
  A single-threshold key leaves the sweep opaque and the sheet shows a grey slab.
- Do not use `sharp().blur()` on a raw one-channel buffer for the alpha feather —
  the output layout does not match the input; `boxBlur` in `cutout.mjs` does it by hand.
- `SHRINK_BY_TIER` in `cutout.mjs` pads a tier with transparent margin so the
  building draws smaller in the stage (the stage fits the bitmap with
  `object-contain`, so padding is the only size lever). Tier 4 currently uses 6%.
- Every tier must stay on the same camera and light so the set reads as one ground
  that grew (terrace → roof → closed bowl → two-tier bowl), not five buildings.
