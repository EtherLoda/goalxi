"use client";

import clsx from "clsx";
import type { ReactElement } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  SPECIALTY_TIER_TEXT,
  getSpecialtyFile,
  getSpecialtyLabel,
  type SpecialtyTier,
} from "@/lib/specialties";

/**
 * SpecialtyIcon — renders a player specialty as an inline SVG so
 * the per-tier color (DIAMOND / GOLD / SILVER) reaches the shapes
 * via `currentColor`.
 *
 * Why inline SVG and not `<img src="…svg">`?
 *
 *   The previous implementation loaded each specialty as a static
 *   `<img>` and tried to drive its color via a wrapping
 *   `text-amber-300` class. But `<img>` is a replaced element — the
 *   outer `color` never reaches inside the SVG, so the
 *   `currentColor` fallbacks resolved to the browser's default
 *   (black). Every icon ended up fully black, defeating the whole
 *   tier-palette idea.
 *
 *   Inlining the SVG into React puts the icon in the same DOM as
 *   the rest of the page, so the tier color class on the wrapper IS
 *   the SVG's `color`, and `currentColor` inside picks it up.
 *
 * No frame.
 *
 *   An earlier version could draw a pentagon "medal" behind the
 *   glyph, in a fixed dark colour so the tier hue stayed on the
 *   art. It is gone: the frame ate roughly half of a 16px box, it
 *   made the glyph itself harder to tell apart at list sizes, and
 *   nothing in the app ever asked for it. The glyph is now drawn
 *   bare and the tier colour alone carries diamond/gold/silver.
 *
 * v1 → v2/v3 deltas (kept from the previous file's contract):
 *   1. Tier is part of the contract — every specialty has a
 *      Diamond/Gold/Silver tier (or no specialty at all). The
 *      `tier` prop drives a per-tier text-color class on the
 *      glyph, matched to the player rating stars.
 *   2. Null / undefined code renders a "—" placeholder
 *      (v1 silently rendered a dot), which is the 60% of players
 *      who have no specialty under the 4/12/24/60 distribution.
 *   3. The `noSpec` mode lets the caller force the placeholder
 *      even if a code is present (e.g. when displaying a legacy
 *      specialty that's been migrated to NULL).
 */
type Size = "xs" | "sm" | "md" | "lg" | "xl";
type Tier = SpecialtyTier;

const SIZE_CLASS: Record<Size, string> = {
  xs: "w-3 h-3",
  sm: "w-3.5 h-3.5",
  md: "w-4 h-4",
  lg: "w-5 h-5",
  // 36px — pairs with `text-4xl` headings on the player
  // detail page so the glyph sits visually at the same height
  // as the player's name.
  xl: "w-9 h-9",
};

const TIER_TEXT = SPECIALTY_TIER_TEXT;

type Props = {
  code: string | null | undefined;
  /** Specialty tier; if omitted, defaults to SILVER (the base tier). */
  tier?: Tier;
  size?: Size;
  className?: string;
  /** Optional title for hover tooltips (defaults to `code (TIER)`). */
  title?: string;
  /**
   * Force the "no specialty" placeholder. Useful when the player
   * has been migrated to NULL but the caller still wants to surface
   * the absence visually.
   */
  noSpec?: boolean;
  /**
   * Show a styled hover tooltip with the specialty name + tier
   * (e.g. "空霸 · 金"). Default `true` — every consumer wants
   * this; the tooltip is the only place the human-readable name
   * surfaces now that the SVG `<title>` was removed.
   *
   * The tooltip is positioned ABOVE the icon, centered, with a
   * small gap. Tier color drives the border + text; the
   * background is a dark `bg-ink-850/95` with backdrop-blur
   * so it stays readable over busy row backgrounds.
   *
   * Pass a label/tier override via `title` to customize the
   * first line of the tooltip (defaults to the `zh` or `en`
   * label from `getSpecialtyLabel`).
   */
  showTooltip?: boolean;
  /**
   * Which side the tooltip opens on. Rows inside a scrolling list put it
   * BELOW, because a tooltip anchored above the first row is clipped by the
   * scroll container and never becomes visible.
   */
  tooltipSide?: "top" | "bottom";
  /**
   * Horizontal alignment of the hover tooltip relative to the icon.
   * Use `"right"` when the icon sits flush against the right edge of a
   * card or scroll container so the tooltip opens inward without clipping
   * or triggering a horizontal scrollbar.
   */
  tooltipAlign?: "center" | "right" | "left";
};

/**
 * Per-specialty inner glyphs. Each entry returns only the art —
 * there is no frame behind it. Inner shapes use `currentColor` so
 * the tier class on the wrapper propagates through.
 */
/**
 * Shared stroke style for the v3 glyphs: one stroke weight, round
 * caps/joins, no decoration. On the 64-unit grid a 5-unit stroke is
 * ~1.25px at 16px, so every glyph stays legible at list sizes.
 */
const S = {
  stroke: "currentColor",
  strokeWidth: 5,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  fill: "none",
} as const;

/**
 * v3 glyphs (9 active specialties) — redrawn as minimal, single-idea
 * symbols: one shape per concept, no motion lines or ornaments.
 */
const V3_GLYPHS: Record<string, () => ReactElement> = {
  // 空霸 — head & closed shoulders, hollow ball up and to the side.
  AERIAL_THREAT: () => (
    <g>
      <circle cx="47" cy="14" r="7" {...S} />
      <circle cx="25" cy="32" r="8" {...S} />
      <path d="M7 58 C7 49 15 45 25 45 C35 45 43 49 43 58 Z" {...S} />
    </g>
  ),

  // 盘带大师 — zig-zag run ending at the ball.
  DRIBBLER: () => (
    <g>
      <path d="M6 57 L16 45 L24 53 L34 39" {...S} />
      <circle cx="46" cy="22" r="11" {...S} />
      <path d="M46 16.5 L51.2 20.3 L49.2 26.4 L42.8 26.4 L40.8 20.3 Z" fill="currentColor" />
    </g>
  ),

  // 组织核心 — hub distributing to three teammates.
  PLAYMAKER: () => (
    <g>
      <circle cx="32" cy="30" r="8" {...S} />
      <path d="M25.6 24.2 L17.5 17 M38.4 24.2 L46.5 17 M32 40 L32 46" {...S} />
      <circle cx="12" cy="12" r="6" fill="currentColor" />
      <circle cx="52" cy="12" r="6" fill="currentColor" />
      <circle cx="32" cy="54" r="6" fill="currentColor" />
    </g>
  ),

  // 抢断专家 — boot tilted 45°, studs first, as in a slide tackle.
  TACKLER: () => (
    <g transform="translate(32 32) rotate(-45) scale(0.9) translate(-26 -36)">
      <path
        d="M10 20 H24 L27 29 L42 32 C50 34 54 38 54 43 V45 H10 Z"
        {...S}
        strokeWidth={5.5}
      />
      <path d="M17 45 V51 M29 45 V51 M41 45 V51" {...S} strokeWidth={5.5} />
      <path d="M-4 28 H2 M-8 38 H2" {...S} strokeWidth={5.5} opacity="0.6" />
    </g>
  ),

  // 铁壁 — shield with an inset inner outline.
  WALL: () => (
    <g transform="translate(32 32) scale(0.84) translate(-32 -32)">
      <path
        transform="translate(32 32) scale(0.55) translate(-32 -32)"
        d="M32 6 L53 13 V30 C53 44 44 53 32 58 C20 53 11 44 11 30 V13 Z"
        {...S}
        strokeWidth={6.4}
      />
      <path
        d="M32 6 L53 13 V30 C53 44 44 53 32 58 C20 53 11 44 11 30 V13 Z"
        {...S}
        strokeWidth={6}
      />
    </g>
  ),

  // 闪电疾锋 — lightning bolt.
  SPEEDSTER: () => (
    <path
      d="M37 5 L13 36 H30 L26 59 L51 27 H34 Z"
      {...S}
      strokeWidth={3}
      fill="currentColor"
    />
  ),

  // 禁区之狐 — crosshair: always in the right spot.
  POACHER: () => (
    <g>
      <circle cx="32" cy="32" r="19" {...S} />
      <path d="M32 4 V15 M32 49 V60 M4 32 H15 M49 32 H60" {...S} />
      <circle cx="32" cy="32" r="6" fill="currentColor" />
    </g>
  ),

  // 大心脏 — heart with an ECG pulse.
  COMPOSED: () => (
    <g transform="translate(32 32) scale(0.84) translate(-32 -32)">
      <path d="M14 31 H22 L26 24 L31 40 L36 20 L40 34 L43 31 H50" {...S} />
      <path
        d="M32 55 C14 43 7 33 7 23 C7 15 13 9 21 9 C26 9 30 12 32 16 C34 12 38 9 43 9 C51 9 57 15 57 23 C57 33 50 43 32 55 Z"
        {...S}
        strokeWidth={6}
      />
    </g>
  ),

  // 铁人 — dumbbell.
  PHYSICAL_BEAST: () => (
    <g fill="currentColor">
      <rect x="5" y="24" width="7" height="16" rx="2" />
      <rect x="14" y="15" width="9" height="34" rx="2.5" />
      <rect x="22" y="29" width="20" height="6" rx="1" />
      <rect x="41" y="15" width="9" height="34" rx="2.5" />
      <rect x="52" y="24" width="7" height="16" rx="2" />
    </g>
  ),
};

/**
 * Per-specialty inner glyphs. v3 active codes use the minimal set
 * above; retired v2 codes keep their original art below.
 */
const GLYPHS: Record<string, () => ReactElement> = {
  ...V3_GLYPHS,

  // 传中狂魔 — corner-flag source ball, arcing cross, target dot.
  CROSSER: () => (
    <g>
      <path
        d="M14 50 L14 44 M14 50 L20 50"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <circle cx="20" cy="46" r="5" fill="currentColor" fillOpacity="0.4" stroke="currentColor" strokeWidth="2" />
      <path
        d="M24 42 Q38 16, 48 22"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        fill="none"
      />
      <path
        d="M44 18 L48 22 L44 24"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
      <circle cx="48" cy="22" r="3" fill="currentColor" />
    </g>
  ),

  // 扑救专家 — open glove with five fingers + ball being caught +
  // reaction lines.
  SAVING_MASTER: () => (
    <g>
      <path
        d="M20 24 L20 18 Q20 14, 24 14 Q28 14, 28 18 L28 22 L32 22 Q34 22, 34 18 Q34 12, 38 12 Q42 12, 42 18 L42 22 L44 22 Q46 22, 46 26 L46 38 Q46 46, 38 50 L28 50 Q20 46, 20 38 Z"
        fill="currentColor"
        fillOpacity="0.4"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <circle cx="32" cy="32" r="6" fill="currentColor" fillOpacity="0.6" stroke="currentColor" strokeWidth="2" />
      <path d="M10 14 L16 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" opacity="0.5" />
      <path d="M8 22 L14 24" stroke="currentColor" strokeWidth="2" strokeLinecap="round" opacity="0.4" />
    </g>
  ),

  // 出击门将 — keeper silhouette lunging forward with extended leg
  // and open glove reaching for the ball.
  SWEEPER_KEEPER: () => (
    <g>
      <circle cx="20" cy="20" r="5" fill="currentColor" fillOpacity="0.5" stroke="currentColor" strokeWidth="2" />
      <path
        d="M16 26 Q20 24, 24 26 L30 36 L36 42"
        stroke="currentColor"
        strokeWidth="2"
        fill="none"
        strokeLinecap="round"
      />
      <path
        d="M30 36 L44 38 L50 32"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        fill="none"
      />
      <path
        d="M48 26 L54 22 M48 30 L56 28 M48 34 L54 34"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        opacity="0.6"
      />
      <path d="M52 18 L48 26" stroke="currentColor" strokeWidth="2" strokeLinecap="round" opacity="0.5" />
    </g>
  ),
};

export function SpecialtyIcon({
  code,
  tier = "SILVER",
  size = "md",
  className,
  title,
  noSpec,
  showTooltip = true,
  tooltipSide = "top",
  tooltipAlign = "center",
}: Props) {
  // i18n — read tier labels from the active locale. "specialty"
  // namespace was added in messages/{zh,en}.json alongside
  // `player_events`. Using `useTranslations` (not hardcoded
  // `tier === "GOLD" ? "金" : ...`) means the tooltip follows
  // the user's language automatically, including future locales.
  const tTier = useTranslations("specialty.tier");
  // Both hooks must run before the placeholder early-return below, or React
  // sees a changing hook order between a player with a specialty and one
  // without.
  const activeLocale = useLocale() === "en" ? "en" : "zh";
  // No specialty → render the "—" placeholder. We do this even when
  // a stale code is present if the caller passes `noSpec`, so the
  // migration window can show "this player used to have a
  // deprecated specialty" without breaking the layout.
  if (noSpec || !code) {
    return (
      <span
        title={title ?? "无特技"}
        aria-label="无特技"
        className={clsx(
          "inline-flex items-center justify-center text-stone-500 opacity-60 select-none",
          size === "xs" && "text-[10px]",
          size === "sm" && "text-xs",
          size === "md" && "text-sm",
          size === "lg" && "text-base",
          className,
        )}
      >
        —
      </span>
    );
  }

  // Resolve the inner glyph. v2 active codes map directly; v1
  // legacy codes fall through to the neutral dot (a v1 code means
  // the data hasn't been migrated yet — the squad page should
  // surface that visually without breaking the layout).
  const Glyph = GLYPHS[code];
  const file = getSpecialtyFile(code);

  if (!Glyph || !file) {
    return (
      <span
        title={title ?? code}
        aria-label={code}
        className={clsx(
          "inline-block rounded-full bg-stone-500 opacity-50",
          SIZE_CLASS[size],
          className,
        )}
      />
    );
  }

  // The specialty name comes from `getSpecialtyLabel`, which already speaks
  // both `zh` and `en`. The ACTIVE APP locale decides which one, not the
  // browser's language — a player reading the game in Chinese got English
  // specialty names whenever their OS/browser was English.
  const tooltipLabel =
    title ?? getSpecialtyLabel(code, activeLocale) ?? code;
  const tierLabel = tTier(tier);
  const isTop = tooltipSide === "top";

  return (
    <span
      className={clsx(
        "group/specialty relative inline-flex items-center",
        // Inherit tier color so the tooltip border + text read in tier.
        TIER_TEXT[tier] ?? TIER_TEXT.SILVER,
        className,
      )}
    >
      <svg
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-label={code}
        role="img"
        className={clsx(
          "inline-block align-middle",
          SIZE_CLASS[size],
        )}
      >
        <g aria-hidden>
          <Glyph />
        </g>
      </svg>

      {/* Hover tooltip — name + tier (钻/金/银). Centered, dark glass
          background, tier-colored border. Pure CSS via `group/specialty` so
          no JS state is needed; `pointer-events-none` so the tooltip never
          blocks the icon's own hover target. */}
      {showTooltip && (
        <span
          aria-hidden
          className={clsx(
            "pointer-events-none invisible absolute z-50 whitespace-nowrap rounded-lg border border-current bg-ink-850/95 px-2.5 py-1.5 font-headline text-xs font-bold opacity-0 shadow-xl shadow-black/40 backdrop-blur-sm transition-all duration-base ease-entrance",
            "group-hover/specialty:visible group-hover/specialty:opacity-100",
            tooltipAlign === "right"
              ? "right-0"
              : tooltipAlign === "left"
                ? "left-0"
                : "left-1/2 -translate-x-1/2",
            isTop
              ? "bottom-full mb-2 translate-y-1 group-hover/specialty:-translate-y-0.5"
              : "top-full mt-2 -translate-y-1 group-hover/specialty:translate-y-0.5",
          )}
        >
          <span>{tooltipLabel}</span>
          <span className="mx-1.5 opacity-50">·</span>
          <span className="opacity-90">{tierLabel}</span>
          {/* Arrow pointing back at the icon. */}
          <span
            className={clsx(
              "absolute h-2 w-2 rotate-45 border-current bg-ink-850/95",
              tooltipAlign === "right"
                ? "right-1.5"
                : tooltipAlign === "left"
                  ? "left-1.5"
                  : "left-1/2 -translate-x-1/2",
              isTop
                ? "top-full -mt-px border-r border-b"
                : "bottom-full -mb-px border-l border-t",
            )}
          />
        </span>
      )}
    </span>
  );
}
