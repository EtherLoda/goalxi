# MOSS-IMAGE staff portrait pipeline

GoalXI staff portraits generated locally with ComfyUI + **MOSS-IMAGE**, then compressed into two WebP sizes for the web client (360 list + 96 avatar).

The point of this folder is repeatability: the same prompt catalog, model settings, seeds and post-processing can be run again on any machine with the same ComfyUI models.

## What it makes

For each staff portrait variant:

| Output | Size | Use |
|---|---|---|
| `raw/<portraitKey>.png` | 720×912 | generation master, local only (ignored) |
| `360/<portraitKey>.webp` | 360×450 | staff page card |
| `96/<portraitKey>.webp` | 96×120 | list row / small avatar |

A labelled `contact-sheet.webp` and `manifest.json` are written next to the size folders.

Current catalog: **13 roles × 5 variants = 65 portraits** — the ten senior roles plus the three youth-academy roles (`youth_coach`, `youth_scout`, `youth_analyst`) added 2026-11-29. Measured output: **272.6 KiB** for the 50 senior portraits and **76.0 KiB** for the 15 youth portraits, across both WebP sizes (about 5.4 KiB per portrait for both sizes, so 10,000 portraits would be ~54 MB). The exact total is printed at the end of a full run and recorded in `manifest.json`. There is deliberately no 720px WebP output.

## Prerequisites

1. ComfyUI running locally, default `http://127.0.0.1:8188`.
2. These models installed in ComfyUI:

| Loader | Model |
|---|---|
| `UNETLoader` | `moss_image_sft_int8_convrot.safetensors` |
| `CLIPLoader` (`type: moss_image`) | `qwen3.5_9b_w4a8_gptq.safetensors` |
| `VAELoader` | `flux2-vae_small.safetensors` |

`ae.safetensors` is the wrong VAE for MOSS (16-channel vs the 128-channel Flux2 latent). Use `flux2-vae_small.safetensors`.

3. Node dependencies from the repo root. `sharp` is used for post-processing; it is already available in this workspace.
4. For R2 upload, build the API once so `api/dist/api/storage/r2-signer.js` exists (`pnpm --filter goalxi-api build`). The upload script reuses that SigV4 signer instead of adding an S3 SDK dependency.

## Run

```bash
# all 13 roles × 5 variants
node tools/comfyui/moss-staff-portraits/generate.mjs

# one or more roles
node tools/comfyui/moss-staff-portraits/generate.mjs --roles strength_coach,team_doctor

# only the first two variants of each role
node tools/comfyui/moss-staff-portraits/generate.mjs --variants 2

# regenerate even if raw files exist
node tools/comfyui/moss-staff-portraits/generate.mjs --force

# only rebuild the WebP sizes / contact sheet from existing raw files
node tools/comfyui/moss-staff-portraits/generate.mjs --post-only

# rebuild the contact sheet from existing 360 files only
node tools/comfyui/moss-staff-portraits/generate.mjs --sheet-only

# generate raw PNGs but skip post-processing
node tools/comfyui/moss-staff-portraits/generate.mjs --no-post

# publish the 96/360 WebP set to Cloudflare R2 (not into web/public)
node tools/comfyui/moss-staff-portraits/upload-r2.mjs
```

`--base-url http://host:8188` or `COMFYUI_URL=...` overrides the server.

The script submits the API workflow in `workflow.api.json`, polls `/history/{prompt_id}`, downloads from `/view`, then writes the output tree under `artifacts/staff-portrait-samples/moss/`.

## The workflow

`workflow.api.json` is a 9-node API-format graph:

```
UNETLoader ─┐
CLIPLoader ─┼─ CLIPTextEncode (positive) ─┐
            └─ CLIPTextEncode (negative) ─┤
EmptyFlux2LatentImage ────────────────────┼─ KSampler ─ VAEDecode ─ SaveImage
VAELoader ─────────────────────────────────┘
```

Defaults: 720×912, 28 steps, CFG 4, `euler` / `simple`, seed 41002.

Important MOSS details:

- MOSS uses the **Flux2 latent**: `EmptyFlux2LatentImage`, 128 channels, 16px downscale. `EmptyLatentImage` / `EmptySD3LatentImage` will fail or produce garbage.
- Plain text-to-image does **not** need `MOSSImageLayoutPrompt` or `MOSSImageControl`; those are for layout/control workflows.
- `TextEncodeMOSSImageEdit` is for the edit LoRA, not base text-to-image.
- Sampling uses the model's Flux-style shift; `euler` + `simple` works without adding a `ModelSamplingFlux` node.

## Prompt catalog

`roles.json` is the source of truth:

```json
{
  "common": { "width": 720, "height": 912, "steps": 28, "cfg": 4, "sampler": "euler", "scheduler": "simple", "style": "...", "negative": "..." },
  "roles": [
    {
      "id": "fitness_coach",
      "role": "FITNESS_COACH",
      "label": "体能教练",
      "title": "fitness coach",
      "context": "calm intense gaze",
      "variants": [
        { "key": "fitness_coach-m1", "gender": "male", "nationality": "GB", "name": "Andre Cole", "age": 44, "subject": "Black British", "features": "...", "outfit": "...", "seed": 42001 }
      ]
    }
  ]
}
```

`generate.mjs` builds the prompt from `title + context + variant.subject/gender/features/outfit + common.style`. To add a role or variant, edit `build-catalog.mjs`, run it to regenerate `roles.json`, then run the generator with `--roles <id>`.

### No logos / no marks

Club and brand marks are a hard constraint. The common style says:

> plain unbranded clothing with no badges and no decoration

and the negative prompt blocks:

> brand logo, sports brand logo, club crest, badge, sponsor logo, emblem, insignia, patch

MOSS can still occasionally add a small chest mark. **Inspect each master before shipping.** If a mark appears, rerun that variant with a new seed:

```bash
node tools/comfyui/moss-staff-portraits/generate.mjs --roles technical_coach --force
```

Then change the seed in `build-catalog.mjs` and rerun it if you want the new image to be canonical.

## Post-processing

`generate.mjs` uses `sharp`:

- center-crop the 720×912 raw to 720×900 (raw height is 912 because MOSS rounds to a 16px multiple);
- write only 360×450 (q58) and 96×120 (q62) WebP files; the 720 crop is an in-memory intermediate only;
- contact sheet is built from the 360 files, not just the current run;
- `manifest.json` records prompt, seed, model, settings and byte sizes.

Suggested production serving:

- upload the two WebP sizes to object storage / CDN (this repo uses Cloudflare R2);
- `Cache-Control: public, max-age=31536000, immutable`;
- content-hash filenames if the catalog ever changes in place;
- `<img srcset="... 96w, ... 360w" sizes="...">` + `loading="lazy"`;
- store only a `portraitKey` in the player/staff row, not the image bytes.

## Performance

On the local ComfyUI machine, 720×912 at 28 steps takes about **15 seconds per image**. The full 65-variant catalog is roughly 16–20 minutes plus download/post-processing.

## Troubleshooting

| Symptom | Cause / fix |
|---|---|
| `ComfyUI rejected workflow` | Read `node_errors`; usually a wrong model filename or a latent node mismatch. |
| Black / noise image | Wrong VAE (`ae.safetensors`) or wrong latent node (`EmptyLatentImage`). |
| Text/logo on shirt | Rerun with `--force` and a new seed; strengthen the role prompt with `plain unbranded`. |
| Timeout waiting for history | ComfyUI is still loading the 9B text encoder; first run can be slow. Check the ComfyUI console. |
| Contact sheet only shows the last run | It is rebuilt from `manifest.json`; use `--post-only` after a partial run. |

## Current sample set

Names, roles, genders, nationalities and seeds are in `roles.json`. The 65-image set lives under `artifacts/staff-portrait-samples/moss/{96,360}` plus `manifest.json` and `contact-sheet.webp`; the 130 published objects live in Cloudflare R2 under `staff/{96,360}/<portraitKey>.webp` and are not bundled into the web app.

This folder is a generation tool, not the runtime UI. The game should serve pre-generated WebP assets and never call MOSS at request time.
