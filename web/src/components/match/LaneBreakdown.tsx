/**
 * LaneBreakdown — visual home/away strength comparison across pitch lanes.
 *
 * Each lane (Left Wing / Center / Right Wing) is rendered as a card
 * with three metric rows (ATK / DEF / POSS). Every metric uses a
 * back-to-back bar: home bar grows left-to-right from the home value,
 * away bar grows right-to-left from the away value, both meeting in
 * the middle. The longer bar = the stronger team for that metric —
 * no math required to read the comparison.
 *
 * Each lane card also carries a small "← Home" / "Away →" badge that
 * totals the three metrics, so the user can tell at a glance which
 * side dominated the lane. A footer with overall possession and shots
 * ties the lane picture back to the headline match stats.
 */
'use client';

import { AppIcon } from "@/components/icons/AppIcon";
import React from 'react';
import { useLocale } from 'next-intl';
import { clsx } from 'clsx';
import {
  LANE_STRENGTH_TIER_COLOR_HEX,
  laneStrengthTier,
  laneStrengthTierColor,
} from '@/lib/strength-tier';
import { SubTierDots } from '@/components/ui/SubTierDots';

export interface LaneStrength {
  attack: number;
  defense: number;
  possession: number;
}

export interface LaneBreakdownProps {
  homeLaneStrength: {
    left: LaneStrength;
    center: LaneStrength;
    right: LaneStrength;
  };
  awayLaneStrength: {
    left: LaneStrength;
    center: LaneStrength;
    right: LaneStrength;
  };
  homeTeamName: string;
  awayTeamName: string;
  /** Hex strings; fall back to the theme primary/secondary if missing. */
  homeColor?: string;
  awayColor?: string;
  /** Optional overall match stats for the footer summary. */
  homePossessionPct?: number;
  awayPossessionPct?: number;
  homeShots?: number;
  awayShots?: number;
}

const HOME_FALLBACK = '#00e479';
const AWAY_FALLBACK = '#ffdb9d';

const LANES = [
  { key: 'left' as const, label: 'Left Wing', sub: 'L', icon: 'south_west' },
  { key: 'center' as const, label: 'Center', sub: 'C', icon: 'swap_vert' },
  { key: 'right' as const, label: 'Right Wing', sub: 'R', icon: 'south_east' },
] as const;

const METRICS = [
  { key: 'attack' as const, label: 'Attack', short: 'ATK' },
  { key: 'defense' as const, label: 'Defense', short: 'DEF' },
  { key: 'possession' as const, label: 'Possession', short: 'POS' },
];

export function LaneBreakdown({
  homeLaneStrength,
  awayLaneStrength,
  homeTeamName,
  awayTeamName,
  homeColor = HOME_FALLBACK,
  awayColor = AWAY_FALLBACK,
  homePossessionPct,
  awayPossessionPct,
  homeShots,
  awayShots,
}: LaneBreakdownProps) {
  // Locale flows from next-intl. Cast to the SKILL_TIERS
  // locale union ('zh' | 'en') — the app only registers
  // those two.
  const locale = useLocale() as 'zh' | 'en';
  return (
    <div className="glass-panel rounded-2xl p-4 shrink-0">
      {/* Header */}
      <h3 className="font-headline font-bold text-kicker uppercase tracking-widest text-primary/80 mb-3 flex items-center gap-2">
        <AppIcon name="analytics" className="text-base" />
        Lane Breakdown
      </h3>

      {/* Team header strip — color swatches + names on each side */}
      <div className="flex items-center justify-between mb-3 text-kicker font-headline">
        <div className="flex items-center gap-1.5 min-w-0">
          <span
            className="w-2.5 h-2.5 rounded-full shrink-0 ring-2 ring-white/10"
            style={{ backgroundColor: homeColor }}
          />
          <span className="font-bold uppercase tracking-wider truncate" style={{ color: homeColor }}>
            {homeTeamName}
          </span>
        </div>
        <span className="text-kicker font-label text-on-surface-variant/40 px-1">VS</span>
        <div className="flex items-center gap-1.5 min-w-0 justify-end">
          <span
            className="font-bold uppercase tracking-wider truncate"
            style={{ color: awayColor }}
          >
            {awayTeamName}
          </span>
          <span
            className="w-2.5 h-2.5 rounded-full shrink-0 ring-2 ring-white/10"
            style={{ backgroundColor: awayColor }}
          />
        </div>
      </div>

      {/* Lane cards */}
      <div className="space-y-2">
        {LANES.map((lane) => {
          const home = homeLaneStrength[lane.key];
          const away = awayLaneStrength[lane.key];
          const homeTotal = home.attack + home.defense + home.possession;
          const awayTotal = away.attack + away.defense + away.possession;
          const winner: 'home' | 'away' | 'draw' =
            homeTotal > awayTotal ? 'home' : homeTotal < awayTotal ? 'away' : 'draw';

          return (
            <div
              key={lane.key}
              className="rounded-lg border border-on-surface/5 bg-surface-container/30 overflow-hidden"
            >
              {/* Lane header */}
              <div className="flex items-center justify-between px-2.5 py-1.5 bg-surface-container/50">
                <div className="flex items-center gap-1.5">
                  <AppIcon name={lane.icon} className="text-title text-on-surface-variant" />
                  <span className="font-headline font-black text-kicker uppercase tracking-wider text-on-surface">
                    {lane.label}
                  </span>
                  <span className="font-mono text-kicker text-on-surface-variant/50">· {lane.sub}</span>
                </div>
                {winner !== 'draw' && (
                  <span
                    className={clsx(
                      'text-[8px] font-headline font-black uppercase tracking-widest px-1.5 py-0.5 rounded',
                      winner === 'home'
                        ? 'bg-primary/20 text-primary'
                        : 'bg-secondary/20 text-secondary',
                    )}
                  >
                    {winner === 'home' ? '← HOME' : 'AWAY →'}
                  </span>
                )}
              </div>

              {/* Metric rows */}
              <div className="px-2.5 py-2 space-y-1.5">
                {METRICS.map((metric) => {
                  // Two-line display per side:
                  //   primary  -> SKILL_TIERS name + `+`
                  //                (`良好+`, `优秀`, `良好`).
                  //                Driven by `laneStrengthTier`
                  //                so the i18n labels match the
                  //                experience tier table.
                  //   sub-line -> rounded integer + `+`
                  //                (`7`, `7+`, `8`). NO 1-decimal
                  //                precision — the user said
                  //                "不显示具体数字 7.7".
                  // The raw 0-20 float still drives the bar
                  // width.
                  const homeTier = laneStrengthTier(home[metric.key], locale);
                  const awayTier = laneStrengthTier(away[metric.key], locale);
                  const homeCol =
                    LANE_STRENGTH_TIER_COLOR_HEX[
                      laneStrengthTierColor(homeTier.quantized)
                    ];
                  const awayCol =
                    LANE_STRENGTH_TIER_COLOR_HEX[
                      laneStrengthTierColor(awayTier.quantized)
                    ];
                  const peak = Math.max(
                    homeTier.quantized,
                    awayTier.quantized,
                    1,
                  );
                  const homePct = (homeTier.quantized / peak) * 50;
                  const awayPct = (awayTier.quantized / peak) * 50;

                  return (
                    <div
                      key={metric.key}
                      className="grid grid-cols-[28px_1fr_1fr] items-center gap-1.5 text-kicker"
                    >
                      <span className="font-headline font-bold text-[8px] uppercase tracking-widest text-on-surface-variant/70 text-center">
                        {metric.short}
                      </span>

                      {/* Home: tier label + 0..4 micro-dots + bar */}
                      <div className="flex items-center gap-1 min-w-0">
                        <div className="flex flex-col items-end gap-0.5 shrink-0 w-[60px]">
                          <span
                            className="font-headline font-bold text-label leading-tight"
                            style={{ color: homeCol }}
                            title={`${homeTier.label} (${homeTier.quantized.toFixed(1)} / 20)`}
                          >
                            {homeTier.label}
                          </span>
                          <SubTierDots
                            subLevel={homeTier.subLevel}
                            activeColor={homeCol}
                            inactiveColor="rgba(255, 255, 255, 0.14)"
                            size="xs"
                          />
                        </div>
                        <div className="flex-1 h-1.5 bg-surface-container-high/40 rounded-full overflow-hidden">
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${homePct}%`,
                              backgroundColor: homeCol,
                              opacity: 0.9,
                            }}
                          />
                        </div>
                      </div>

                      {/* Away: bar + tier label + 0..4 micro-dots */}
                      <div className="flex items-center gap-1 min-w-0">
                        <div className="flex-1 h-1.5 bg-surface-container-high/40 rounded-full overflow-hidden flex justify-end">
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${awayPct}%`,
                              backgroundColor: awayCol,
                              opacity: 0.9,
                            }}
                          />
                        </div>
                        <div className="flex flex-col items-start gap-0.5 shrink-0 w-[60px]">
                          <span
                            className="font-headline font-bold text-label leading-tight"
                            style={{ color: awayCol }}
                            title={`${awayTier.label} (${awayTier.quantized.toFixed(1)} / 20)`}
                          >
                            {awayTier.label}
                          </span>
                          <SubTierDots
                            subLevel={awayTier.subLevel}
                            activeColor={awayCol}
                            inactiveColor="rgba(255, 255, 255, 0.14)"
                            size="xs"
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {/* Footer — overall match summary */}
      {(homePossessionPct !== undefined || homeShots !== undefined) && (
        <div className="mt-3 pt-2.5 border-t border-on-surface/10 flex items-center justify-between text-kicker font-label uppercase tracking-widest">
          {homePossessionPct !== undefined && (
            <div className="flex items-center gap-1.5">
              <span className="text-on-surface-variant/60 font-bold">Poss</span>
              <span
                className="font-headline font-black tabular-nums text-label"
                style={{ color: homeColor }}
              >
                {homePossessionPct}
              </span>
              <span className="text-on-surface-variant/40">–</span>
              <span
                className="font-headline font-black tabular-nums text-label"
                style={{ color: awayColor }}
              >
                {awayPossessionPct}
              </span>
              <span className="text-on-surface-variant/60 font-bold">%</span>
            </div>
          )}
          {homeShots !== undefined && (
            <div className="flex items-center gap-1.5">
              <span className="text-on-surface-variant/60 font-bold">Shots</span>
              <span
                className="font-headline font-black tabular-nums text-label"
                style={{ color: homeColor }}
              >
                {homeShots}
              </span>
              <span className="text-on-surface-variant/40">–</span>
              <span
                className="font-headline font-black tabular-nums text-label"
                style={{ color: awayColor }}
              >
                {awayShots}
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
