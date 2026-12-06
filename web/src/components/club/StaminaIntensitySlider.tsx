"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  STAMINA_INTENSITY_MAX,
  STAMINA_INTENSITY_MIN,
  clampIntensityValue,
  clientXToIntensity,
  intensityToRatio,
  stepIntensityValue,
} from "./stamina-intensity-slider-math";

const TRACK_DOT_RATIOS = [0.5, 1] as const;

export interface StaminaIntensitySliderProps {
  value: number;
  onChange: (value: number) => void;
  onDraggingChange?: (dragging: boolean) => void;
  disabled?: boolean;
  ariaLabel: string;
  min?: number;
  max?: number;
  className?: string;
}

/**
 * Compact pill slider with oversized circular white thumb and subtle track dots.
 *
 * Geometry: 22px pill track + 28px circular thumb. The inner travel rail is
 * inset by 14px (thumb radius), so at 0% and 100% the 28px thumb completely
 * contains the 22px track's semicircular end cap (radius 11 + offset 3 = 14)
 * with flush outer edges and zero overflow.
 */
export default function StaminaIntensitySlider({
  value,
  onChange,
  onDraggingChange,
  disabled = false,
  ariaLabel,
  min = STAMINA_INTENSITY_MIN,
  max = STAMINA_INTENSITY_MAX,
  className = "",
}: StaminaIntensitySliderProps) {
  const railRef = useRef<HTMLDivElement>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const clampedValue = clampIntensityValue(value, min, max);
  const ratio = intensityToRatio(clampedValue, min, max);
  const percent = Math.round(clampedValue * 100);
  const dragging = !disabled && isDragging;

  const setDragging = useCallback(
    (next: boolean) => {
      setIsDragging(next);
      onDraggingChange?.(next);
    },
    [onDraggingChange],
  );

  useEffect(() => {
    if (disabled && activePointerIdRef.current !== null) {
      activePointerIdRef.current = null;
      onDraggingChange?.(false);
    }
  }, [disabled, onDraggingChange]);

  useEffect(() => {
    return () => {
      if (activePointerIdRef.current !== null) {
        activePointerIdRef.current = null;
        onDraggingChange?.(false);
      }
    };
  }, [onDraggingChange]);

  const updateFromClientX = useCallback(
    (clientX: number) => {
      const rect = railRef.current?.getBoundingClientRect();
      if (!rect || rect.width <= 0) return;
      const next = clientXToIntensity(clientX, rect.left, rect.width, min, max);
      if (Math.abs(next - clampedValue) > 0.0001) {
        onChange(next);
      }
    },
    [clampedValue, max, min, onChange],
  );

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture?.(event.pointerId);
    activePointerIdRef.current = event.pointerId;
    setDragging(true);
    updateFromClientX(event.clientX);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (disabled || activePointerIdRef.current !== event.pointerId) return;
    updateFromClientX(event.clientX);
  };

  const endDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (activePointerIdRef.current !== event.pointerId) return;
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    activePointerIdRef.current = null;
    setDragging(false);
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    const fineStep = event.shiftKey ? 0.1 : 0.01;
    let next: number | null = null;

    if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
      next = stepIntensityValue(clampedValue, -fineStep, min, max);
    } else if (event.key === "ArrowRight" || event.key === "ArrowUp") {
      next = stepIntensityValue(clampedValue, fineStep, min, max);
    } else if (event.key === "PageDown") {
      next = stepIntensityValue(clampedValue, -0.1, min, max);
    } else if (event.key === "PageUp") {
      next = stepIntensityValue(clampedValue, 0.1, min, max);
    } else if (event.key === "Home") {
      next = min;
    } else if (event.key === "End") {
      next = max;
    }

    if (next !== null) {
      event.preventDefault();
      if (Math.abs(next - clampedValue) > 0.0001) {
        onChange(next);
      }
    }
  };

  return (
    <div
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label={ariaLabel}
      aria-valuemin={Math.round(min * 100)}
      aria-valuemax={Math.round(max * 100)}
      aria-valuenow={percent}
      aria-valuetext={`${percent}%`}
      aria-disabled={disabled}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onLostPointerCapture={endDrag}
      onKeyDown={handleKeyDown}
      className={`group relative flex h-7 w-full max-w-[300px] select-none touch-none items-center rounded-full focus-visible:outline-none ${
        disabled
          ? "cursor-not-allowed opacity-50"
          : dragging
            ? "cursor-grabbing"
            : "cursor-pointer"
      } ${className}`}
    >
      {/* Flat pill track */}
      <div className="relative h-[22px] w-full overflow-hidden rounded-full bg-surface-container-highest/90 group-focus-visible:ring-2 group-focus-visible:ring-primary/60 group-focus-visible:ring-offset-2 group-focus-visible:ring-offset-surface-container">
        {/* Solid active fill from 0% to thumb center (at 10% min, shows the initial 10% in green) */}
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-y-0 left-0 rounded-l-full bg-primary ${
            dragging ? "transition-none" : "transition-[width] duration-100 ease-out"
          }`}
          style={{
            width: `calc(${ratio} * (100% - 28px) + 14px)`,
          }}
        />
      </div>

      {/* Inner thumb travel rail (inset by thumb radius = 14px) */}
      <div
        ref={railRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-[14px] right-[14px]"
      >
        {/* Subtle end/mid dots inside track */}
        {TRACK_DOT_RATIOS.map((dotRatio) => {
          const underThumb = Math.abs(dotRatio - ratio) < 0.08;
          const passed = dotRatio < ratio;

          return (
            <span
              key={dotRatio}
              className={`absolute top-1/2 h-1 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full transition-opacity duration-100 ${
                underThumb
                  ? "opacity-0"
                  : passed
                    ? "bg-on-primary/35 opacity-100"
                    : "bg-on-surface-variant/35 opacity-100"
              }`}
              style={{ left: `${dotRatio * 100}%` }}
            />
          );
        })}

        {/* Oversized pure white circular thumb */}
        <div
          className={`absolute top-1/2 h-7 w-7 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow-[0_2px_8px_rgba(0,0,0,0.4)] ${
            dragging
              ? "scale-105 shadow-[0_3px_12px_rgba(0,0,0,0.5)] transition-none"
              : "transition-[left,transform,box-shadow] duration-100 ease-out group-hover:scale-105"
          }`}
          style={{ left: `${ratio * 100}%` }}
        />
      </div>
    </div>
  );
}
