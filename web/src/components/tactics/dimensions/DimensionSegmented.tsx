'use client';

import { AppIcon, type MaterialIconName } from "@/components/icons/AppIcon";
import React from 'react';
import { useTranslations } from 'next-intl';
import { clsx } from 'clsx';

export interface DimensionOption {
  value: string;
  labelKey: string;
  iconName: MaterialIconName;
}

interface DimensionSegmentedProps {
  label: string;
  iconName: MaterialIconName;
  value: string;
  options: DimensionOption[];
  onChange: (value: string) => void;
  disabled: boolean;
}

/**
 * Full-width segmented switch for one tactical dimension.
 *
 * Stacked label-over-control rather than a fixed-width side label so English
 * headings ("Pitch Width", "Defensive Line") and three-option labels
 * ("Balanced", "Relaxed", "All Out") never wrap or collide inside the 380px
 * editor rail.
 */
export function DimensionSegmented({
  label,
  iconName,
  value,
  options,
  onChange,
  disabled,
}: DimensionSegmentedProps) {
  const t = useTranslations('tactics.dimensions');

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-1.5 px-0.5">
        <AppIcon name={iconName} className="shrink-0 text-[14px] text-primary/90" />
        <span className="font-label text-[11px] font-semibold uppercase tracking-[0.12em] text-on-surface-variant">
          {label}
        </span>
      </div>

      <div
        role="radiogroup"
        aria-label={label}
        className="grid grid-cols-3 gap-1 rounded-xl border border-white/[0.06] bg-surface-container-highest/90 p-1"
      >
        {options.map((opt) => {
          const isActive = value === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              role="radio"
              aria-checked={isActive}
              disabled={disabled}
              onClick={() => onChange(opt.value)}
              className={clsx(
                'flex min-w-0 items-center justify-center gap-1.5 rounded-lg px-2 py-2 font-label text-xs font-semibold whitespace-nowrap transition-[background-color,color,box-shadow] duration-quick',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60',
                isActive
                  ? 'bg-primary text-on-primary shadow-[0_2px_10px_-2px_rgba(0,228,121,0.45)]'
                  : 'text-on-surface-variant hover:bg-white/[0.05] hover:text-on-surface',
                disabled && 'cursor-not-allowed opacity-50',
              )}
              data-testid={`dimension-${opt.value}`}
            >
              <AppIcon
                name={opt.iconName}
                className={clsx(
                  'shrink-0 text-[15px]',
                  isActive ? 'text-on-primary' : 'text-outline',
                )}
              />
              <span className="truncate">{t(opt.labelKey as never)}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
