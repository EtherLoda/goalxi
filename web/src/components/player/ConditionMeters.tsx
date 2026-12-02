"use client";

import React from "react";
import {
  formDotColorBand,
  formDotScore,
  staminaBatteryColorBand,
  staminaBatteryRatio,
  type MeterColorBand,
} from "@/lib/condition-tone";

const BAND_HEX: Record<MeterColorBand, string> = {
  red: "#ef4444",
  orange: "#f97316",
  yellow: "#facc15",
  green: "#22c55e",
};

const TRACK_FILL = "rgba(148, 163, 184, 0.28)";

interface FormDotsProps {
  /** Native 0–8 form value (each dot = 2 points, supports half-dots). */
  value: number;
  orientation?: "horizontal" | "vertical";
  /** Dot diameter in px (default 7). */
  dotSize?: number;
  label?: string;
  title?: string;
  className?: string;
  "data-testid"?: string;
}

/**
 * 4-dot form indicator for the 0–8 scale (e.g. 5 -> 2.5 dots).
 * Colour bands: <=1 dot red, <=2 orange, <=3 yellow, >3 green.
 */
export function FormDots({
  value,
  orientation = "horizontal",
  dotSize = 7,
  label,
  title,
  className = "",
  "data-testid": testId,
}: FormDotsProps) {
  const dots = formDotScore(value);
  const color = BAND_HEX[formDotColorBand(dots)];
  const isVertical = orientation === "vertical";
  // Vertical stacks fill bottom-to-top (index 3 at top, index 0 at bottom).
  const indices = isVertical ? [3, 2, 1, 0] : [0, 1, 2, 3];

  return (
    <span
      role="img"
      aria-label={label ?? `form ${dots}/4`}
      title={title}
      data-testid={testId}
      className={`inline-flex shrink-0 items-center ${
        isVertical ? "flex-col gap-[2px]" : "flex-row gap-[3px]"
      } ${className}`}
    >
      {indices.map((dotIndex) => {
        const remaining = dots - dotIndex;
        const state: "full" | "half" | "empty" =
          remaining >= 1 ? "full" : remaining >= 0.5 ? "half" : "empty";
        return (
          <svg
            key={dotIndex}
            width={dotSize}
            height={dotSize}
            viewBox="0 0 8 8"
            aria-hidden="true"
            className="shrink-0"
          >
            {state === "full" ? (
              <circle cx="4" cy="4" r="3.5" fill={color} />
            ) : state === "half" ? (
              <>
                <circle cx="4" cy="4" r="3.5" fill={TRACK_FILL} />
                {isVertical ? (
                  <path d="M 0.5 4 A 3.5 3.5 0 0 0 7.5 4 Z" fill={color} />
                ) : (
                  <path d="M 4 0.5 A 3.5 3.5 0 0 0 4 7.5 Z" fill={color} />
                )}
              </>
            ) : (
              <circle cx="4" cy="4" r="3.5" fill={TRACK_FILL} />
            )}
          </svg>
        );
      })}
    </span>
  );
}

interface StaminaBatteryProps {
  /** Native 0–8 stamina value. */
  value: number;
  orientation?: "horizontal" | "vertical";
  label?: string;
  title?: string;
  className?: string;
  "data-testid"?: string;
}

/**
 * Battery-style stamina gauge for the 0–8 scale.
 * Uses the same 4-step red / orange / yellow / green colour thresholds.
 */
export function StaminaBattery({
  value,
  orientation = "horizontal",
  label,
  title,
  className = "",
  "data-testid": testId,
}: StaminaBatteryProps) {
  const ratio = staminaBatteryRatio(value);
  const color = BAND_HEX[staminaBatteryColorBand(value)];
  const isVertical = orientation === "vertical";

  if (isVertical) {
    // Inner charge cavity: y=5..23 (height=18)
    const innerMaxH = 18;
    const fillH = ratio > 0 ? Math.max(1.5, ratio * innerMaxH) : 0;
    const fillY = 23 - fillH;

    return (
      <span
        role="img"
        aria-label={label ?? `stamina ${value}`}
        title={title}
        data-testid={testId}
        className={`inline-flex shrink-0 items-center justify-center ${className}`}
      >
        <svg
          width="12"
          height="26"
          viewBox="0 0 14 26"
          fill="none"
          aria-hidden="true"
        >
          {/* Terminal cap */}
          <rect
            x="4.5"
            y="0.8"
            width="5"
            height="2.2"
            rx="0.8"
            fill="rgba(226,232,240,0.65)"
          />
          {/* Outer casing */}
          <rect
            x="1.5"
            y="3.2"
            width="11"
            height="21.6"
            rx="2.2"
            fill="rgba(15,23,42,0.75)"
            stroke="rgba(226,232,240,0.65)"
            strokeWidth="1.2"
          />
          {/* Charge level */}
          {fillH > 0 ? (
            <rect
              x="3.1"
              y={fillY}
              width="7.8"
              height={fillH}
              rx="1"
              fill={color}
            />
          ) : null}
        </svg>
      </span>
    );
  }

  // Horizontal battery: inner cavity x=2.6..19.4 (width=16.8)
  const innerMaxW = 16.8;
  const fillW = ratio > 0 ? Math.max(1.5, ratio * innerMaxW) : 0;

  return (
    <span
      role="img"
      aria-label={label ?? `stamina ${value}`}
      title={title}
      data-testid={testId}
      className={`inline-flex shrink-0 items-center justify-center ${className}`}
    >
      <svg
        width="24"
        height="12"
        viewBox="0 0 26 13"
        fill="none"
        aria-hidden="true"
      >
        {/* Outer casing */}
        <rect
          x="1"
          y="1.5"
          width="20"
          height="10"
          rx="2.2"
          fill="rgba(15,23,42,0.7)"
          stroke="rgba(226,232,240,0.6)"
          strokeWidth="1.2"
        />
        {/* Positive terminal */}
        <rect
          x="21.8"
          y="4.2"
          width="2.2"
          height="4.6"
          rx="0.8"
          fill="rgba(226,232,240,0.6)"
        />
        {/* Charge level */}
        {fillW > 0 ? (
          <rect
            x="2.6"
            y="3.1"
            width={fillW}
            height="6.8"
            rx="1"
            fill={color}
          />
        ) : null}
      </svg>
    </span>
  );
}
