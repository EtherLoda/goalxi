'use client';

import { AppIcon } from "@/components/icons/AppIcon";
import React from 'react';
import { useTranslations } from 'next-intl';
import type {
  DefensiveLineValue,
  MatchAttitudeValue,
  PitchWidthValue,
} from '../types';
import { GlassPanel } from '@/components/ui/GlassPanel';
import { KickerLabel } from '@/components/ui/KickerLabel';
import { DimensionSegmented, type DimensionOption } from './DimensionSegmented';

interface DimensionsPanelProps {
  pitchWidth: PitchWidthValue;
  defensiveLine: DefensiveLineValue;
  matchAttitude: MatchAttitudeValue;
  onChange: (key: 'pitchWidth' | 'defensiveLine', value: string) => void;
  onMatchAttitudeChange: (attitude: MatchAttitudeValue) => void;
  disabled: boolean;
  /** True on friendlies / youth fixtures where attitude stays fixed at normal. */
  attitudeRestricted?: boolean;
  /** True on youth fixtures where match attitude does not exist at all. */
  hideAttitude?: boolean;
}

const WIDTH_OPTIONS: DimensionOption[] = [
  { value: 'narrow', labelKey: 'pitchWidth.narrow', iconName: 'compress' },
  { value: 'balanced', labelKey: 'pitchWidth.balanced', iconName: 'open_in_full' },
  { value: 'wide', labelKey: 'pitchWidth.wide', iconName: 'expand' },
];

const LINE_OPTIONS: DimensionOption[] = [
  { value: 'low', labelKey: 'defensiveLine.low', iconName: 'south' },
  { value: 'mid', labelKey: 'defensiveLine.mid', iconName: 'horizontal_rule' },
  { value: 'high', labelKey: 'defensiveLine.high', iconName: 'north' },
];

const ATTITUDE_OPTIONS: DimensionOption[] = [
  { value: 'relaxed', labelKey: 'matchAttitude.relaxed', iconName: 'hourglass_empty' },
  { value: 'normal', labelKey: 'matchAttitude.normal', iconName: 'balance' },
  { value: 'all_out', labelKey: 'matchAttitude.all_out', iconName: 'local_fire_department' },
];

/**
 * The tactical dimensions + match attitude switches.
 */
export function DimensionsPanel({
  pitchWidth,
  defensiveLine,
  matchAttitude,
  onChange,
  onMatchAttitudeChange,
  disabled,
  attitudeRestricted = false,
  hideAttitude = false,
}: DimensionsPanelProps) {
  const t = useTranslations('tactics.dimensions');
  const effectiveAttitude: MatchAttitudeValue = attitudeRestricted ? 'normal' : matchAttitude;

  return (
    <GlassPanel size="md" className="flex flex-col gap-3.5">
      <div className="flex items-center gap-1.5">
        <AppIcon name="tune" className="text-base text-primary" />
        <KickerLabel>{t('title')}</KickerLabel>
      </div>

      <div className="flex flex-col gap-3">
        <DimensionSegmented
          label={t('pitchWidth.label')}
          iconName="open_in_full"
          value={pitchWidth}
          options={WIDTH_OPTIONS}
          onChange={(v) => onChange('pitchWidth', v)}
          disabled={disabled}
        />
        <DimensionSegmented
          label={t('defensiveLine.label')}
          iconName="shield"
          value={defensiveLine}
          options={LINE_OPTIONS}
          onChange={(v) => onChange('defensiveLine', v)}
          disabled={disabled}
        />
      </div>

      {!hideAttitude && (
        <div className="border-t border-white/[0.06] pt-3">
          <DimensionSegmented
            label={t('matchAttitude.label')}
            iconName="local_fire_department"
            value={effectiveAttitude}
            options={ATTITUDE_OPTIONS}
            onChange={(v) => onMatchAttitudeChange(v as MatchAttitudeValue)}
            disabled={disabled || attitudeRestricted}
          />
          <div className="mt-2 flex items-start gap-2 rounded-lg border border-white/[0.05] bg-white/[0.025] px-2.5 py-2 text-[11px] leading-relaxed text-on-surface-variant/85">
            <AppIcon name="info" className="mt-0.5 shrink-0 text-[13px] text-outline" />
            <span className="min-w-0">
              {attitudeRestricted
                ? t('matchAttitude.restrictedHint')
                : t(`matchAttitude.hint.${effectiveAttitude}` as never)}
            </span>
          </div>
        </div>
      )}
    </GlassPanel>
  );
}
