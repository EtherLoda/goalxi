/**
 * strength-tier.ts — lane strength (0–20) → 0.2-step quantization,
 * 5 sub-tiers (0–4 micro-dots), SKILL_TIERS label, and tier colour.
 *
 * Both the engine (`Team.updateSnapshot` / `MatchEngine.formatLanes`) and
 * the tactics preview (`calculateFullStaminaLaneStrengths`) snap lane
 * strengths down to 0.2 steps (.0 / .2 / .4 / .6 / .8):
 *
 *   7.00–7.19 -> 7.0  L7 = "稳固"  subLevel = 0  (○○○○)
 *   7.20–7.39 -> 7.2  L7 = "稳固"  subLevel = 1  (●○○○)
 *   7.40–7.59 -> 7.4  L7 = "稳固"  subLevel = 2  (●●○○)
 *   7.60–7.79 -> 7.6  L7 = "稳固"  subLevel = 3  (●●●○)
 *   7.80–7.99 -> 7.8  L7 = "稳固"  subLevel = 4  (●●●●)
 *   8.00–8.19 -> 8.0  L8 = "优秀"  subLevel = 0  (○○○○)
 *
 * Four dot slots encode all five sub-levels cleanly (0 filled = base of tier,
 * 4 filled = one step below the next integer tier).
 */
import { getSkillTierLabel, type SkillTierLocale } from "./skill-tier";
import { signalAmber } from "./design-tokens";

/** Number of micro-dot slots rendered per lane rating (encodes 5 states: 0..4). */
export const LANE_SUB_DOT_COUNT = 4;

export type LaneSubLevel = 0 | 1 | 2 | 3 | 4;

/**
 * Floor a 0–20 lane strength down to the nearest 0.2 step (.0/.2/.4/.6/.8).
 * Uses a tiny +1e-6 epsilon so binary float representations like 7.199999999999999
 * land on 7.2 instead of falsely dropping to 7.0.
 */
export function quantizeLaneStrength(value: number): number {
  if (!Number.isFinite(value)) {
    if (Number.isNaN(value)) return 0;
    return value > 0 ? 20 : 0;
  }
  const clamped = Math.max(0, Math.min(20, value));
  const steps = Math.floor((clamped + 1e-6) * 5);
  return Math.round(steps * 2) / 10;
}

/**
 * Map a 0–20 lane-strength float to `{ label, quantized, subLevel, tierIndex }`.
 *
 * - `quantized` is floored to 0.2 steps (`0.0, 0.2, 0.4, ..., 20.0`).
 * - `tierIndex` is `Math.floor(quantized)` (`0..20`).
 * - `subLevel` is `0 | 1 | 2 | 3 | 4` corresponding to `.0 / .2 / .4 / .6 / .8`.
 * - `label` is the SKILL_TIERS name for `tierIndex`.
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
  const totalSteps = Math.round(quantized * 5); // 0..100 integer
  const tierIndex = Math.floor(totalSteps / 5); // 0..20
  const subLevel = (totalSteps % 5) as LaneSubLevel; // 0..4 (0 at 20.0)
  const label = getSkillTierLabel(tierIndex, locale);
  return { label, quantized, subLevel, tierIndex };
}

/**
 * Tier colour ramp on the 0-20 scale. Four bands mirrors
 * `MatchPlayerMarker.tsx:powerColor` so the lane-strength tile and
 * the per-player power-rating chip read as the same family.
 */
export type LaneStrengthTierColor = "amber" | "green" | "blue" | "gray";

export function laneStrengthTierColor(value: number): LaneStrengthTierColor {
  if (!Number.isFinite(value)) return "gray";
  const clamped = quantizeLaneStrength(value);
  if (clamped >= 16) return "amber"; // 化境 tier
  if (clamped >= 12) return "green"; // 顶尖+ tier
  if (clamped >= 8)  return "blue";  // 优秀+ tier
  return "gray";
}

export const LANE_STRENGTH_TIER_COLOR_HEX: Record<LaneStrengthTierColor, string> = {
  amber: signalAmber,
  green: "#22c55e",
  blue:  "#60a5fa",
  gray:  "#94a3b8",
};
