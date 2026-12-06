/**
 * StatsResult — match-level strength comparison across pitch lanes.
 *
 * Renamed from `LaneBreakdown` to `StatsResult` because the panel is
 * now the canonical "after-the-fact" stats view (what the simulator
 * tells us each side managed to produce on average, per lane, per
 * phase). The bento grid (`PitchStatsOverlay`) is the live counterpart
 * showing the same numbers from the active snapshot.
 *
 * Each lane (Left Wing / Center / Right Wing) is a full-width band of
 * the panel with three metric rows (ATK / DEF / POSS). Every value is a
 * short bar whose filled length is the value, with the 1-20 tier name
 * written across it, then the raw number, mirrored around the centre:
 *
 *   ATK       [ 良好+▓▓▓▓▓░░░ ] 7.7  –  6.9 [ ░░░▓▓▓ 优秀 ]
 *
 * The tier name comes from `SKILL_TIERS` (the same table the player
 * skill panel and the experience label use), so a reader who has never
 * seen a lane-strength number can still tell "良好" from "超一流"
 * without doing arithmetic. The label may run past the end of the fill
 * onto the grey track — the bar's length is the number, the label is
 * just allowed to be longer than it.
 *
 * The bar+value pair is anchored to the *inner* edge of its cell and
 * padded back out, so the two halves lean toward the centre dash while
 * still leaving a gap there; the slack lands on the outside of the row.
 * The bar itself covers ~2/3 of the cell — long enough to read, short
 * enough that it does not crowd the number.
 *
 * The panel lives in the wide left column, under the match report, so
 * each side of a row gets ~350px. It is a single glass card with
 * hairline-divided lane bands — no nested cards, which used to shrink
 * the bars back to hairlines.
 *
 * Values arrive already scaled: `MatchEngine.getLaneStrengthAverages`
 * folds the engine's ~100x lane sums down to a ~0-10 magnitude before the
 * simulator persists them, so this component only clamps and never
 * rescales.
 *
 * All user-facing labels are i18n-ised under
 * `matches.bento.statsResult.*` (see `web/messages/{en,zh}.json`).
 * Adding a new locale = add the namespace; no component change.
 */

"use client";

import { AppIcon } from "@/components/icons/AppIcon";
import React from "react";
import { useLocale, useTranslations } from "next-intl";
import { clsx } from "clsx";
import { laneStrengthTier, type LaneSubLevel } from "@/lib/strength-tier";
import { SubTierDots } from "@/components/ui/SubTierDots";

export interface LaneStrength {
  attack: number;
  defense: number;
  possession: number;
}

export interface StatsResultProps {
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
}

const HOME_FALLBACK = "#00e479";
const AWAY_FALLBACK = "#ffdb9d";

const LANES = [
  { key: "left" as const, i18nKey: "left", icon: "south_west" },
  { key: "center" as const, i18nKey: "center", icon: "swap_vert" },
  { key: "right" as const, i18nKey: "right", icon: "south_east" },
] as const;

const METRICS = [
  { key: "attack" as const, i18nKey: "atk" },
  { key: "defense" as const, i18nKey: "def" },
  { key: "possession" as const, i18nKey: "poss" },
];

/**
 * One team's cell inside a metric row: a short bar whose filled length is
 * the value itself, the tier name written across it, then the raw number
 * — mirrored around the centre dash.
 *
 * The bar is deliberately the same gauge as `MatchStatsSummary` above it
 * (`h-4`, `rounded-md`, 5% white track): the two panels sit one above the
 * other in the same column, so a thinner or thicker bar reads as a
 * different component rather than a different stat.
 *
 * The fill is `value / 20` of the track — the real magnitude, which is
 * why 8.4 and 6.8 no longer draw the same-length coloured head. The tier
 * label is *not* clipped to the fill: it is drawn twice, once in the fill
 * colour over the whole track and once in ink clipped to the fill, so the
 * text starts dark on the coloured part and continues in the team colour
 * over the grey track (the reference's "文字可以超出实体条" look).
 */
function MetricSide({
  quantized,
  subLevel,
  tierLabel,
  color,
  side,
}: {
  quantized: number;
  subLevel: LaneSubLevel;
  tierLabel: string;
  color: string;
  side: "home" | "away";
}) {
  const safe = Number.isFinite(quantized) ? Math.max(0, quantized) : 0;
  // Bar fills 0–100% up to 20 (化境); values past 20 (e.g. 21.2 / 22.4)
  // keep a full bar while displaying their true uncapped numeral & `化境+N` label.
  const share = `${Math.min(100, (safe / 20) * 100)}%`;
  const isAway = side === "away";
  const labelClassName = clsx(
    "flex h-full items-center whitespace-nowrap px-1.5 text-label font-bold leading-none",
    isAway && "justify-end",
  );

  return (
    <div
      /* Anchor the bar+value pair toward the centre so the empty band
         sits on the outside of the row, then pad the inner edge back out
         again: the two numbers should lean in toward the dash without
         touching it. */
      className={clsx(
        "flex min-w-0 items-center justify-end gap-2",
        isAway ? "flex-row-reverse pl-3" : "pr-3",
      )}
    >
      <div className="relative h-4 w-[66%] min-w-min shrink overflow-hidden rounded-md bg-white/[0.05]">
        {/* Coloured fill: capped at 100% width for values >= 20. */}
        <span
          aria-hidden="true"
          className={clsx("absolute inset-y-0", isAway ? "right-0" : "left-0")}
          style={{ width: share, backgroundColor: color }}
        />
        <span className={clsx("relative", labelClassName)} style={{ color }}>
          {tierLabel}
        </span>
        <span
          aria-hidden="true"
          className={clsx(
            "absolute inset-y-0 overflow-hidden",
            isAway ? "right-0" : "left-0",
          )}
          style={{ width: share }}
        >
          <span className={clsx(labelClassName, "text-ink-1000")}>
            {tierLabel}
          </span>
        </span>
      </div>

      <div
        className={clsx(
          "flex w-[38px] shrink-0 flex-col gap-0.5",
          isAway ? "items-start" : "items-end",
        )}
      >
        <span
          className={clsx(
            "font-mono text-[13px] font-bold leading-none tabular-nums",
            isAway ? "text-left" : "text-right",
          )}
          style={{ color }}
        >
          {safe.toFixed(1)}
        </span>
        <SubTierDots
          subLevel={subLevel}
          activeColor={color}
          inactiveColor="rgba(255, 255, 255, 0.14)"
          size="xs"
        />
      </div>
    </div>
  );
}

export function StatsResult({
  homeLaneStrength,
  awayLaneStrength,
  homeTeamName,
  awayTeamName,
  homeColor = HOME_FALLBACK,
  awayColor = AWAY_FALLBACK,
}: StatsResultProps) {
  const t = useTranslations("matches.bento.statsResult");
  // Locale flows from next-intl; cast to the SKILL_TIERS locale union
  // ('zh' | 'en') — the app only registers those two.
  const locale = useLocale() as "zh" | "en";

  return (
    <div className="glass-panel overflow-hidden rounded-2xl" data-stats-result>
      {/* Title row. The team names used to sit here as a legend on the
          right; they moved down to their own row so each name sits over
          the column of bars it labels. */}
      <div className="flex items-center px-4 pb-1 pt-3.5 sm:px-5">
        <h3 className="flex items-center gap-2 font-headline text-kicker font-bold uppercase tracking-widest text-primary/80">
          <AppIcon name="analytics" className="text-base" />
          {t("title")}
        </h3>
      </div>

      {/* Column captions — same grid template as a metric row, so the
          home name is centred over the home bars and the away name over
          the away bars, with the dash column between them. */}
      <div className="grid grid-cols-[36px_minmax(0,1fr)_16px_minmax(0,1fr)] items-center gap-2 px-4 pb-2 sm:gap-4 sm:px-5">
        <span aria-hidden="true" />
        <span
          className="truncate text-center font-headline text-[10px] font-bold uppercase tracking-wider"
          style={{ color: homeColor }}
        >
          {homeTeamName}
        </span>
        <span className="text-center font-label text-[10px] uppercase text-on-surface-variant/30">
          {t("vs")}
        </span>
        <span
          className="truncate text-center font-headline text-[10px] font-bold uppercase tracking-wider"
          style={{ color: awayColor }}
        >
          {awayTeamName}
        </span>
      </div>

      {/* One band per lane. Hairline separators instead of nested cards:
          the wide column is the point — bars need length to be read. */}
      {LANES.map((lane) => {
        const home = homeLaneStrength[lane.key];
        const away = awayLaneStrength[lane.key];

        return (
          <div
            key={lane.key}
            className="border-t border-on-surface/5 px-4 py-2.5 sm:px-5"
          >
            {/* Lane header — the name only. The lane-total delta badge
                used to sit on the right; it duplicated what the three
                rows already say and pushed the eye away from the bars. */}
            <div className="mb-1 flex items-center gap-2">
              <span className="grid h-6 w-6 shrink-0 place-items-center rounded-md bg-on-surface/[0.06] text-on-surface-variant">
                <AppIcon name={lane.icon} className="text-xs" />
              </span>
              <span className="font-headline text-[11px] font-black uppercase tracking-[0.18em] text-on-surface">
                {t(`lane.${lane.i18nKey}`)}
              </span>
            </div>

            {/* Metric rows — bar with the tier name inside, then the raw
                value, mirrored around the dash. */}
            <div className="divide-y divide-on-surface/5">
              {METRICS.map((metric) => {
                const homeTier = laneStrengthTier(home[metric.key], locale);
                const awayTier = laneStrengthTier(away[metric.key], locale);
                return (
                  <div
                    key={metric.key}
                    className="grid grid-cols-[36px_minmax(0,1fr)_16px_minmax(0,1fr)] items-center gap-2 py-1.5 sm:gap-4"
                  >
                    <span className="font-headline text-[10px] font-bold uppercase tracking-widest text-on-surface-variant/60">
                      {t(`metric.${metric.i18nKey}`)}
                    </span>
                    <MetricSide
                      quantized={homeTier.quantized}
                      subLevel={homeTier.subLevel}
                      tierLabel={homeTier.label}
                      color={homeColor}
                      side="home"
                    />
                    <span className="select-none text-center text-[9px] text-on-surface-variant/30">
                      –
                    </span>
                    <MetricSide
                      quantized={awayTier.quantized}
                      subLevel={awayTier.subLevel}
                      tierLabel={awayTier.label}
                      color={awayColor}
                      side="away"
                    />
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
