"use client";

import React from "react";
import { LANE_SUB_DOT_COUNT, type LaneSubLevel } from "@/lib/strength-tier";

interface SubTierDotsProps {
  /** Filled dot count (0..4) representing .0 / .2 / .4 / .6 / .8 within a tier. */
  subLevel: LaneSubLevel;
  /** CSS colour for filled dots. Defaults to bright white. */
  activeColor?: string;
  /** CSS colour for unfilled dot tracks so 0/4 still reads as a 4-pip gauge. */
  inactiveColor?: string;
  /** Visual size preset. */
  size?: "xs" | "sm";
  className?: string;
}

const DOT_INDEXES = Array.from({ length: LANE_SUB_DOT_COUNT }, (_, i) => i);

export function SubTierDots({
  subLevel,
  activeColor = "rgba(255, 255, 255, 0.92)",
  inactiveColor = "rgba(255, 255, 255, 0.2)",
  size = "sm",
  className = "",
}: SubTierDotsProps) {
  const dotSize = size === "xs" ? "h-[3.5px] w-[3.5px]" : "h-[4px] w-[4px]";

  return (
    <span
      aria-hidden="true"
      className={`inline-flex items-center gap-[3px] ${className}`}
    >
      {DOT_INDEXES.map((i) => (
        <span
          key={i}
          className={`${dotSize} rounded-full transition-colors duration-150`}
          style={{
            backgroundColor: i < subLevel ? activeColor : inactiveColor,
          }}
        />
      ))}
    </span>
  );
}
