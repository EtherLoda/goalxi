export const STAMINA_INTENSITY_MIN = 0.1;
export const STAMINA_INTENSITY_MAX = 1;
export const STAMINA_INTENSITY_STEP = 0.01;

export function clampIntensityValue(
  value: number,
  min = STAMINA_INTENSITY_MIN,
  max = STAMINA_INTENSITY_MAX,
): number {
  if (!Number.isFinite(value)) return min;
  const clamped = Math.max(min, Math.min(max, value));
  return Math.round(clamped * 100) / 100;
}

export function intensityToRatio(
  value: number,
  min = STAMINA_INTENSITY_MIN,
  max = STAMINA_INTENSITY_MAX,
): number {
  const span = max - min;
  if (span <= 0) return 0;
  const clamped = clampIntensityValue(value, min, max);
  return Math.max(0, Math.min(1, (clamped - min) / span));
}

export function ratioToIntensity(
  ratio: number,
  min = STAMINA_INTENSITY_MIN,
  max = STAMINA_INTENSITY_MAX,
): number {
  const clampedRatio = Math.max(0, Math.min(1, Number.isFinite(ratio) ? ratio : 0));
  const raw = min + clampedRatio * (max - min);
  return clampIntensityValue(raw, min, max);
}

export function clientXToIntensity(
  clientX: number,
  railLeft: number,
  railWidth: number,
  min = STAMINA_INTENSITY_MIN,
  max = STAMINA_INTENSITY_MAX,
): number {
  if (railWidth <= 0) return min;
  return ratioToIntensity((clientX - railLeft) / railWidth, min, max);
}

export function stepIntensityValue(
  current: number,
  delta: number,
  min = STAMINA_INTENSITY_MIN,
  max = STAMINA_INTENSITY_MAX,
): number {
  return clampIntensityValue(current + delta, min, max);
}
