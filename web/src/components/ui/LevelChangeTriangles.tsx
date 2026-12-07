"use client";

export interface LevelChangeMeta {
  direction: "up" | "down" | "flat";
  /** Integer level delta magnitude (0 when unchanged, capped for rendering). */
  steps: number;
  /** Raw signed delta (`newValue - oldValue`). */
  delta: number;
}

const MAX_STACKED_TRIANGLES = 4;

/**
 * Compute direction and stacked triangle count from a level transition.
 * E.g. 4 -> 5 => up, 1; 4 -> 6 => up, 2; 6 -> 4 => down, 2.
 */
export function resolveLevelChange(
  oldValue: number,
  newValue: number,
): LevelChangeMeta {
  const delta = newValue - oldValue;
  if (!Number.isFinite(delta) || delta === 0) {
    return { direction: "flat", steps: 0, delta: 0 };
  }
  const direction = delta > 0 ? "up" : "down";
  const steps = Math.min(
    MAX_STACKED_TRIANGLES,
    Math.max(1, Math.round(Math.abs(delta))),
  );
  return { direction, steps, delta };
}

interface LevelChangeTrianglesProps {
  oldValue: number;
  newValue: number;
  className?: string;
}

/**
 * Solid stacked triangle indicator for skill / stamina / form level changes:
 * - Upgrade: solid green upward triangle(s)
 * - Downgrade: solid red downward triangle(s)
 * - Multi-level change (e.g. +2 / -2): vertically stacked solid triangles
 */
export function LevelChangeTriangles({
  oldValue,
  newValue,
  className = "",
}: LevelChangeTrianglesProps) {
  const { direction, steps, delta } = resolveLevelChange(oldValue, newValue);
  if (direction === "flat" || steps === 0) return null;

  const isUp = direction === "up";
  const triHeight = 5.4;
  const pitch = 3.6;
  const padY = 0.8;
  const vbWidth = 10;
  const vbHeight = padY * 2 + triHeight + (steps - 1) * pitch;

  const sizeClass =
    steps === 1
      ? "h-2.5 w-2.5"
      : steps === 2
        ? "h-3 w-2.5"
        : steps === 3
          ? "h-3.5 w-2.5"
          : "h-4 w-2.5";

  const colorClass = isUp ? "text-positive-bright" : "text-error-dim";
  const signedLabel = delta > 0 ? `+${Math.round(delta)}` : `${Math.round(delta)}`;

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center ${colorClass} ${className}`}
      data-direction={direction}
      data-steps={steps}
      aria-label={signedLabel}
      title={signedLabel}
    >
      <svg
        viewBox={`0 0 ${vbWidth} ${vbHeight}`}
        className={sizeClass}
        fill="currentColor"
        aria-hidden="true"
      >
        {Array.from({ length: steps }, (_, i) => {
          const yTop = padY + i * pitch;
          const yBot = yTop + triHeight;
          const points = isUp
            ? `5,${yTop} 9.4,${yBot} 0.6,${yBot}`
            : `0.6,${yTop} 9.4,${yTop} 5,${yBot}`;
          return <polygon key={i} points={points} />;
        })}
      </svg>
    </span>
  );
}
