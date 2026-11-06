"use client";

import type { StaticImageData } from "next/image";
import level1 from "@/assets/stadium/level-1.webp";
import level2 from "@/assets/stadium/level-2.webp";
import level3 from "@/assets/stadium/level-3.webp";
import level4 from "@/assets/stadium/level-4.webp";
import level5 from "@/assets/stadium/level-5.webp";
import { AppIcon } from "@/components/icons/AppIcon";
import type { ReactNode } from "react";

/**
 * Art for each stadium level, keyed by `stadium.level`.
 *
 * The five renders are isometric, same camera, same key light, transparent
 * ground: the ground reads as one stadium that grew, not five unrelated
 * buildings. They are cropped to their drawn bounds so every tier fills the
 * stage at roughly the same visual height — the growth shows in the shape
 * (terrace ring → roof → closing bowl), not in a zoom step.
 *
 * The art is imported, not linked from `public/`: the bundler emits a
 * content-hashed file under `/_next/static/media/`, the same origin and path
 * family as every other asset the app ships. A bare `/stadium/...` URL is
 * served by a different handler and can come back empty behind a proxy or a
 * stale build, which renders the stage as an empty glow.
 */
export const STADIUM_LEVEL_ART: Readonly<Record<number, StaticImageData>> = {
  1: level1,
  2: level2,
  3: level3,
  4: level4,
  5: level5,
};

interface StadiumStageProps {
  /** Level, so the stage can pick the matching render. */
  level: number;
  /** The fallback visual — the football-pitch diagram today. */
  children: ReactNode;
  /** Occupancy figure, e.g. `87%`. */
  occupancyText: string;
  labels: {
    level: string;
    occupancy: string;
    rename: string;
  };
  onRename?: () => void;
  /** Bottom-right readout (today's sky at the ground). */
  weather?: ReactNode;
}

/**
 * The visual half of the stadium header.
 *
 * Fixed aspect ratio so swapping the diagram for a render (or a render for
 * another render) cannot reflow the page — the box is booked in advance.
 *
 * The readout lives in its own band at the bottom instead of being laid over
 * the picture: the renders are bright daylight art, and a dark scrim across
 * their base would eat the very thing the tier is selling (the lower stand).
 * The art is centred in the space above the band, so a squat tier-1 bowl and
 * a tall tier-5 bowl both sit on the same baseline.
 */
export function StadiumStage({
  level,
  children,
  occupancyText,
  labels,
  onRename,
  weather,
}: StadiumStageProps) {
  const art = STADIUM_LEVEL_ART[level];

  return (
    <div
      data-stadium-stage
      data-stadium-level={level}
      className="relative overflow-hidden rounded-2xl border border-outline-variant/10 bg-gradient-to-br from-surface-container-low via-surface-container to-surface-container-low"
    >
      <div className="relative aspect-[16/10] w-full">
        {art ? (
          <>
            {/* Floodlight pool behind the model, so the light art has
                something to sit in rather than floating on the dark card. */}
            <div
              aria-hidden
              className="pointer-events-none absolute left-1/2 top-[52%] h-[58%] w-[86%] -translate-x-1/2 -translate-y-1/2 rounded-[50%] blur-2xl"
              style={{
                background:
                  "radial-gradient(closest-side, color-mix(in srgb, var(--color-primary) 32%, transparent), color-mix(in srgb, var(--color-primary) 10%, transparent) 56%, transparent 78%)",
              }}
            />
            {/* The art is anchored to the bottom of the picture area and the
                band below holds the readout, so the drawn ground shadow lands
                on the same line as the numbers instead of under them. */}
            <div className="absolute inset-x-0 top-0 bottom-16 flex items-end justify-center px-2 pt-8 sm:bottom-20 sm:px-4 sm:pt-10">
               {/* A plain <img>, not next/image: the art is already WebP at
                   the size it is drawn, so the optimizer would only re-encode
                   it, and going through /_next/image puts a second hop
                   between the stage and the bitmap. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={art.src}
                alt=""
                decoding="async"
                className="max-h-full max-w-full object-contain"
              />
            </div>
            {/* Vignette — pulls the daylight render into the dark shell and
                softens the painted ground shadow where it meets the card. */}
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0"
              style={{
                background:
                  "radial-gradient(115% 88% at 50% 44%, transparent 42%, color-mix(in srgb, var(--color-surface-dim) 68%, transparent) 100%)",
              }}
            />
          </>
        ) : (
          <div className="absolute inset-0 flex items-end justify-center p-2">
            {children}
          </div>
        )}

        {/* Level + rename, top edge */}
        <div className="absolute inset-x-0 top-0 flex items-center justify-between gap-3 p-4">
          <span className="inline-flex items-center rounded-full border border-primary/30 bg-surface-container-highest/70 px-2 py-0.5 font-mono text-[10px] font-black tabular-nums text-primary backdrop-blur-sm">
            {labels.level}
          </span>
          {onRename && (
            <button
              type="button"
              onClick={onRename}
              className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-surface-container-highest/70 px-3 py-1.5 text-[10px] font-black uppercase tracking-widest text-primary backdrop-blur-sm hover:bg-primary/15 transition-colors"
              aria-label={labels.rename}
            >
              <AppIcon name="edit" className="text-[14px]" />
              {labels.rename}
            </button>
          )}
        </div>

        {/* Weather, bottom-right — mirrors the occupancy readout so the
            band reads as one instrument strip. Hidden on phones, where the
            two would collide. */}
        {weather && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 hidden justify-end px-4 pb-3 sm:flex">
            {weather}
          </div>
        )}

        {/* Occupancy, bottom edge — one number, no bar */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 px-4 pb-3">
          <div className="text-[10px] font-black uppercase tracking-[0.3em] text-on-surface-variant">
            {labels.occupancy}
          </div>
          <div className="font-headline text-5xl font-black leading-none text-on-surface tabular-nums">
            {occupancyText}
          </div>
        </div>
      </div>
    </div>
  );
}
