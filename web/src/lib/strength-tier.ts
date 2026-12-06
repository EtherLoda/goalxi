/**
 * strength-tier.ts — lane strength (0–20+, uncapped) → 0.2-step quantization,
 * 5 sub-tiers (0–4 micro-dots), SKILL_TIERS label, and tier colour.
 *
 * Both the engine (`Team.updateSnapshot` / `MatchEngine.formatLanes`) and
 * the tactics preview (`calculateFullStaminaLaneStrengths`) snap lane
 * strengths down to 0.2 steps (.0 / .2 / .4 / .6 / .8):
 *
 *   7.00–7.19   -> 7.0   L7 = "稳固"    subLevel = 0  (○○○○)
 *   7.20–7.39   -> 7.2   L7 = "稳固"    subLevel = 1  (●○○○)
 *   ...
 *   20.00–20.19 -> 20.0  L20 = "化境"   subLevel = 0  (○○○○)
 *   20.20–20.39 -> 20.2  L20 = "化境"   subLevel = 1  (●○○○)
 *   21.20–21.39 -> 21.2  L21 = "化境+1" subLevel = 1  (●○○○)
 *   22.40–22.59 -> 22.4  L22 = "化境+2" subLevel = 2  (●●○○)
 *
 * Values above 20 remain uncapped so elite squads and stacked lanes stay
 * distinguishable past the L20 "化境 / Beyond Compare" milestone.
 */
import { getSkillTierLabel, type SkillTierLocale } from "./skill-tier";
import { signalAmber } from "./design-tokens";

/** Number of micro-dot slots rendered per lane rating (encodes 5 states: 0..4). */
export const LANE_SUB_DOT_COUNT = 4;

export type LaneSubLevel = 0 | 1 | 2 | 3 | 4;

/**
 * Floor a lane strength down to the nearest 0.2 step (.0/.2/.4/.6/.8).
 * Uncapped above 20 for finite values (e.g. 21.2, 22.4).
 * Uses a tiny +1e-6 epsilon so binary float representations like 7.199999999999999
 * land on 7.2 instead of falsely dropping to 7.0.
 */
export function quantizeLaneStrength(value: number): number {
  if (!Number.isFinite(value)) {
    if (Number.isNaN(value)) return 0;
    return value > 0 ? 20 : 0;
  }
  const nonNegative = Math.max(0, value);
  const steps = Math.floor((nonNegative + 1e-6) * 5);
  return Math.round(steps * 2) / 10;
}

/**
 * Map a 0–20+ lane-strength float to `{ label, quantized, subLevel, tierIndex }`.
 *
 * - `quantized` is floored to 0.2 steps (`0.0, 0.2, ..., 20.0, 20.2, 21.2, ...`).
 * - `tierIndex` is `Math.floor(quantized)` (`0..20+`).
 * - `subLevel` is `0 | 1 | 2 | 3 | 4` corresponding to `.0 / .2 / .4 / .6 / .8`.
 * - `label` is the SKILL_TIERS name for `0..20`, and `化境+N` / `Beyond Compare +N`
 *   when `tierIndex > 20` (`N = tierIndex - 20`).
 */
export function laneStrengthTier(
  value: number,
  locale: SkillTierLocale,
): {
  label: string;
  quantized: number;
  subLevel: LaneSubLevel;
  tierIndex: number;
} {
  const quantized = quantizeLaneStrength(value);
  const totalSteps = Math.round(quantized * 5);
  const tierIndex = Math.floor(totalSteps / 5);
  const subLevel = (totalSteps % 5) as LaneSubLevel;
  const baseLabel = getSkillTierLabel(Math.min(20, tierIndex), locale);
  const label =
    tierIndex > 20
      ? locale === "zh"
        ? `${baseLabel}+${tierIndex - 20}`
        : `${baseLabel} +${tierIndex - 20}`
      : baseLabel;
  return { label, quantized, subLevel, tierIndex };
}

/**
 * Tier colour ramp on the 0-20+ scale. Four bands mirrors
 * `MatchPlayerMarker.tsx:powerColor` so the lane-strength tile and
 * the per-player power-rating chip read as the same family.
 */
export type LaneStrengthTierColor = "amber" | "green" | "blue" | "gray";

export function laneStrengthTierColor(value: number): LaneStrengthTierColor {
  if (!Number.isFinite(value)) return "gray";
  const quantized = quantizeLaneStrength(value);
  if (quantized >= 16) return "amber"; // 化境 / 出类拔萃+ tier
  if (quantized >= 12) return "green"; // 顶尖+ tier
  if (quantized >= 8)  return "blue";  // 优秀+ tier
  return "gray";
}

export const LANE_STRENGTH_TIER_COLOR_HEX: Record<LaneStrengthTierColor, string> = {
  amber: signalAmber,
  green: "#22c55e",
  blue:  "#60a5fa",
  gray:  "#94a3b8",
};
