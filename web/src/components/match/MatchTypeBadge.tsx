"use client";

import { AppIcon, type MaterialIconName } from "@/components/icons/AppIcon";
import { useTranslations } from "next-intl";
import { clsx } from "clsx";

/**
 * Wire-format discriminator on `Match.type` (api). The backend
 * returns the lowercase string value of the `MatchType` enum:
 *   - `league`         (default — falls through to the LEAGUE chip)
 *   - `cup`            (national cup matches)
 *   - `tournament`     (reserved for future cups)
 *   - `friendly`       (reserved for future friendlies)
 *   - `national_team`  (reserved for future NT matches)
 *   - `playoff`        (promotion/relegation playoff rows)
 */
export type MatchTypeValue =
  | "league"
  | "cup"
  | "tournament"
  | "friendly"
  | "national_team"
  | "playoff"
  | "youth"
  | string; // forward-compat: unknown types render as "Match"

interface MatchTypeBadgeProps {
  type?: string | null;
  /** When `type === 'cup'`, the round number (0..N-1) to show
   *  in the chip label. Ignored for other types. */
  cupRound?: number | null;
  /** Tailwind size variant. `sm` is the default — used in dense
   *  list rows. `md` for hero cards. */
  size?: "sm" | "md";
  className?: string;
}

interface ChipStyle {
  label: string;
  icon: MaterialIconName;
  // Primary chip color (border + bg + text). Kept in CSS variables
  // so dark/light themes can override via globals.css if needed.
  cls: string;
}

const STYLE_BY_TYPE: Record<string, ChipStyle> = {
  league: {
    // Same glyph the sidebar uses for "League" — a trophy, not a numbered
    // list (which read as "standings" to anyone who noticed it at all).
    label: "League",
    icon: "emoji_events",
    cls: "text-primary border-primary/25 bg-primary/10",
  },
  cup: {
    label: "Cup",
    icon: "workspace_premium",
    cls: "text-amber-300 border-amber-300/30 bg-amber-300/10",
  },
  tournament: {
    label: "Tournament",
    icon: "military_tech",
    cls: "text-amber-300 border-amber-300/30 bg-amber-300/10",
  },
  playoff: {
    label: "Playoff",
    icon: "swap_vert",
    cls: "text-sky-300 border-sky-300/30 bg-sky-300/10",
  },
  friendly: {
    label: "Friendly",
    icon: "sports_handshake",
    cls: "text-on-surface-variant border-outline-variant/25 bg-white/5",
  },
  national_team: {
    label: "National",
    icon: "flag",
    cls: "text-danger border-danger/30 bg-danger/10",
  },
  youth: {
    label: "Youth",
    icon: "school",
    cls: "text-primary border-primary/25 bg-primary/10",
  },
};

const DEFAULT_STYLE: ChipStyle = {
  label: "Match",
  icon: "event",
  cls: "text-on-surface-variant border-outline-variant/30 bg-surface-container/50",
};

/**
 * Compact type chip that distinguishes league / cup / playoff /
 * friendly / national team matches at a glance. Sized for
 * 1-line inclusion in list rows (FixtureTicket, recent match
 * cards) — bigger sizes are easy to add when needed.
 */
export default function MatchTypeBadge({
  type,
  cupRound,
  size = "sm",
  className,
}: MatchTypeBadgeProps) {
  const t = useTranslations("matches.matchType");
  const style = (type && STYLE_BY_TYPE[type]) || DEFAULT_STYLE;
  // The full name lives in the accessible label only — the row already
  // prints the league and the round, so a visible chip just repeated them.
  const base = t(style.label.toLowerCase()) || style.label;
  const label =
    type === "cup" && cupRound !== undefined && cupRound !== null
      ? `${base} R${cupRound + 1}`
      : base;

  const sizing =
    size === "md" ? "h-7 w-7 rounded-[9px]" : "h-5 w-5 rounded-md";
  const glyph = size === "md" ? "text-[15px]" : "text-[12px]";

  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className={clsx(
        "inline-flex items-center justify-center border shrink-0 leading-none",
        sizing,
        style.cls,
        className,
      )}
    >
      <AppIcon name={style.icon} className={clsx(glyph, "leading-none")} />
    </span>
  );
}
