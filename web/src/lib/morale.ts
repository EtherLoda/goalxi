import type { MaterialIconName } from "@/components/icons/AppIcon";

/**
 * Frontend mirrors for Team Morale, Match Attitude, and 7-tier Fan Expectations.
 *
 * Kept in sync with `libs/database/src/services/morale-calculator.ts` and
 * `libs/database/src/services/team-power-calculator.ts`.
 *
 * Strictly player-facing: only integer morale levels (0–10), qualitative tier
 * labels, and the 7 discrete fan expectation labels — zero internal floats,
 * multipliers, or formulas.
 */

export type MatchAttitudeValue = "relaxed" | "normal" | "all_out";

export const MATCH_ATTITUDE_VALUES: readonly MatchAttitudeValue[] = [
  "relaxed",
  "normal",
  "all_out",
] as const;

export type FanExpectationValue =
  | "heavy_favorites"
  | "clear_favorites"
  | "slight_favorites"
  | "evenly_matched"
  | "slight_underdogs"
  | "clear_underdogs"
  | "heavy_underdogs";

export type MoraleDisplayLevel = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10;

export interface MoraleTierInfo {
  level: MoraleDisplayLevel;
  label: { en: string; zh: string };
  textClass: string;
  chipClass: string;
  barClass: string;
}

const MORALE_TIERS: Record<MoraleDisplayLevel, Omit<MoraleTierInfo, "level">> = {
  0: {
    label: { en: "Collapsed", zh: "崩溃" },
    textClass: "text-error",
    chipClass: "bg-error/15 text-error border-error/30",
    barClass: "bg-error",
  },
  1: {
    label: { en: "Despondent", zh: "绝望" },
    textClass: "text-error",
    chipClass: "bg-error/10 text-error border-error/25",
    barClass: "bg-error/90",
  },
  2: {
    label: { en: "Demoralized", zh: "低迷" },
    textClass: "text-error/85",
    chipClass: "bg-error/10 text-error/85 border-error/20",
    barClass: "bg-error/75",
  },
  3: {
    label: { en: "Shaken", zh: "动摇" },
    textClass: "text-warning",
    chipClass: "bg-warning/10 text-warning border-warning/25",
    barClass: "bg-warning",
  },
  4: {
    label: { en: "Uneasy", zh: "略显紧张" },
    textClass: "text-warning/85",
    chipClass: "bg-warning/10 text-warning/85 border-warning/20",
    barClass: "bg-warning/80",
  },
  5: {
    label: { en: "Composed", zh: "平稳" },
    textClass: "text-on-surface-variant",
    chipClass: "bg-white/10 text-on-surface-variant border-white/10",
    barClass: "bg-on-surface-variant",
  },
  6: {
    label: { en: "Confident", zh: "自信" },
    textClass: "text-primary/80",
    chipClass: "bg-primary/10 text-primary/85 border-primary/20",
    barClass: "bg-primary/70",
  },
  7: {
    label: { en: "Upbeat", zh: "高涨" },
    textClass: "text-primary",
    chipClass: "bg-primary/10 text-primary border-primary/25",
    barClass: "bg-primary/85",
  },
  8: {
    label: { en: "Fired Up", zh: "昂扬" },
    textClass: "text-primary",
    chipClass: "bg-primary/15 text-primary border-primary/30",
    barClass: "bg-primary",
  },
  9: {
    label: { en: "Euphoric", zh: "狂热" },
    textClass: "text-tertiary",
    chipClass: "bg-tertiary/15 text-tertiary border-tertiary/30",
    barClass: "bg-tertiary/90",
  },
  10: {
    label: { en: "Unstoppable", zh: "势不可挡" },
    textClass: "text-tertiary",
    chipClass: "bg-tertiary/20 text-tertiary border-tertiary/40",
    barClass: "bg-tertiary",
  },
};

export function getMoraleTierInfo(rawLevel: number | null | undefined): MoraleTierInfo {
  const clamped = Math.max(
    0,
    Math.min(10, Math.floor(typeof rawLevel === "number" && Number.isFinite(rawLevel) ? rawLevel : 5)),
  ) as MoraleDisplayLevel;
  return {
    level: clamped,
    ...MORALE_TIERS[clamped],
  };
}

export const FAN_EXPECTATION_ACCENT: Record<
  FanExpectationValue,
  { chipClass: string; icon: MaterialIconName }
> = {
  heavy_favorites: {
    chipClass: "bg-tertiary/15 text-tertiary border-tertiary/30",
    icon: "workspace_premium",
  },
  clear_favorites: {
    chipClass: "bg-primary/15 text-primary border-primary/30",
    icon: "trending_up",
  },
  slight_favorites: {
    chipClass: "bg-primary/10 text-primary/85 border-primary/20",
    icon: "north",
  },
  evenly_matched: {
    chipClass: "bg-white/10 text-on-surface-variant border-white/10",
    icon: "balance",
  },
  slight_underdogs: {
    chipClass: "bg-warning/10 text-warning/90 border-warning/20",
    icon: "south",
  },
  clear_underdogs: {
    chipClass: "bg-error/10 text-error/85 border-error/20",
    icon: "trending_down",
  },
  heavy_underdogs: {
    chipClass: "bg-error/15 text-error border-error/30",
    icon: "error_outline",
  },
};

export const MATCH_ATTITUDE_ACCENT: Record<
  MatchAttitudeValue,
  { chipClass: string; icon: MaterialIconName }
> = {
  relaxed: {
    chipClass: "bg-white/10 text-on-surface-variant border-white/15",
    icon: "hourglass_empty",
  },
  normal: {
    chipClass: "bg-primary/10 text-primary border-primary/25",
    icon: "balance",
  },
  all_out: {
    chipClass: "bg-tertiary/15 text-tertiary border-tertiary/30",
    icon: "local_fire_department",
  },
};
