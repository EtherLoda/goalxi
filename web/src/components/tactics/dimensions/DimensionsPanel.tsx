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
}

// Tempo（比赛节奏）2026-10-18 整体删除，见 `../types.ts`。这里保留宽度、
// 防线与比赛态度三个开关；球队战术另有独立的 UI。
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
}: DimensionsPanelProps) {
  const t = useTranslations('tactics.dimensions');
  const effectiveAttitude: MatchAttitudeValue = attitudeRestricted ? 'normal' : matchAttitude;

  return (
    <GlassPanel size="sm">
      <div className="mb-3 flex items-center gap-1.5">
        <AppIcon name="tune" className="text-base text-primary" />
        <KickerLabel>{t('title')}</KickerLabel>
      </div>
      <div className="flex flex-col gap-2">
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
        <div className="mt-1 border-t border-white/[0.06] pt-2">
          <DimensionSegmented
            label={t('matchAttitude.label')}
            iconName="local_fire_department"
            value={effectiveAttitude}
            options={ATTITUDE_OPTIONS}
            onChange={(v) => onMatchAttitudeChange(v as MatchAttitudeValue)}
            disabled={disabled || attitudeRestricted}
          />
          <p className="mt-1.5 pl-[108px] text-[11px] leading-relaxed text-on-surface-variant">
            {attitudeRestricted
              ? t('matchAttitude.restrictedHint')
              : t(`matchAttitude.hint.${effectiveAttitude}` as never)}
          </p>
        </div>
      </div>
    </GlassPanel>
  );
}
