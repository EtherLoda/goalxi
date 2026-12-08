"use client";

/** Pale green → deep green ramp as weekly training exposure grows (0–100%). */
export function exposureGreenTone(pct: number): { stroke: string; text: string } {
  if (pct < 30) return { stroke: "#bbf7d0", text: "#bbf7d0" };
  if (pct < 50) return { stroke: "#86efac", text: "#86efac" };
  if (pct < 70) return { stroke: "#4ade80", text: "#4ade80" };
  if (pct < 90) return { stroke: "#10b981", text: "#34d399" };
  return { stroke: "#059669", text: "#10b981" };
}

interface ExposureRingProps {
  /** Normalized weekly exposure (0..1). */
  exposure: number;
  /** Match minutes logged this week (shown in hover tooltip). */
  minutes: number;
  /** Minutes needed for 100% exposure (180 senior outfield, 90 senior GK / youth). */
  maxMinutes?: number;
  /** Short caption under the ring (e.g. "进度" / "Progress"). */
  label: string;
}

/**
 * Circular weekly training exposure indicator shared by Senior and Academy
 * training slot cards.
 */
export function ExposureRing({
  exposure,
  minutes,
  maxMinutes = 180,
  label,
}: ExposureRingProps) {
  const pct = Math.max(0, Math.min(100, Math.round(exposure * 100)));
  const size = 44;
  const strokeWidth = 4;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - pct / 100);
  const { stroke, text } = exposureGreenTone(pct);

  return (
    <div
      className="mt-2 flex flex-col items-center gap-1"
      title={`${minutes} / ${maxMinutes} min`}
    >
      <div className="relative flex h-11 w-11 items-center justify-center">
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          className="-rotate-90"
          aria-hidden
        >
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="rgba(255,255,255,0.08)"
            strokeWidth={strokeWidth}
          />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={stroke}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            className="transition-[stroke-dashoffset,stroke] duration-300"
          />
        </svg>
        <span
          className="absolute font-headline text-[10px] font-black leading-none tabular-nums"
          style={{ color: text }}
        >
          {pct}%
        </span>
      </div>
      <span className="font-label text-[9px] font-semibold tracking-[0.08em] text-on-surface-variant/65">
        {label}
      </span>
    </div>
  );
}
