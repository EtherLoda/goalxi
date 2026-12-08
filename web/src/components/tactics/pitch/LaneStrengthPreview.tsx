"use client";

import React, { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useLocale, useTranslations } from "next-intl";
import type { Player } from "@/lib/api";
import { AppIcon } from "@/components/icons/AppIcon";
import { GlassPanel } from "@/components/ui/GlassPanel";
import { KickerLabel } from "@/components/ui/KickerLabel";
import {
  calculateFullStaminaLaneStrengths,
  type LaneKey,
  type PhaseKey,
} from "@/lib/position-rating";
import { laneStrengthTier } from "@/lib/strength-tier";
import { getMoraleTierInfo } from "@/lib/morale";
import { SubTierDots } from "@/components/ui/SubTierDots";
import type {
  LineupMap,
  MatchAttitudeValue,
  PitchWidthValue,
  TeamTacticCodeValue,
} from "../types";

interface LaneStrengthPreviewProps {
  lineup: LineupMap;
  playersById: Map<number, Player>;
  pitchWidth: PitchWidthValue;
  teamTactic: TeamTacticCodeValue | null;
  matchAttitude?: MatchAttitudeValue;
  /** Team morale integer tier (0..10, neutral = 5). */
  moraleLevel?: number;
}

const LANES: readonly LaneKey[] = ["left", "center", "right"];
/** Row order mirrors the pitch: top = attack, middle = possession, bottom = defense. */
const PHASES: readonly PhaseKey[] = ["attack", "possession", "defense"];

/**
 * GoalXI emerald (`#00e479`) tonal progression from light to deep across the
 * three vertical lines (attack -> possession -> defense), calibrated for crisp
 * white numeral legibility on Material 3 dark surfaces.
 */
const PHASE_GREEN_TONE: Record<PhaseKey, { activeBg: string; emptyBg: string }> = {
  attack: {
    activeBg: "color-mix(in srgb, #00e479 44%, #0d2a20)",
    emptyBg: "color-mix(in srgb, #00e479 26%, #0d241c)",
  },
  possession: {
    activeBg: "color-mix(in srgb, #00e479 26%, #0b241c)",
    emptyBg: "color-mix(in srgb, #00e479 16%, #0b2019)",
  },
  defense: {
    activeBg: "color-mix(in srgb, #00e479 13%, #091d17)",
    emptyBg: "color-mix(in srgb, #00e479 8%, #091a15)",
  },
};

type PreviewDisplayMode = "numeric" | "tier";

const DISPLAY_MODE_STORAGE_KEY = "goalxi.lanePreview.displayMode";

export function LaneStrengthPreview({
  lineup,
  playersById,
  pitchWidth,
  teamTactic,
  matchAttitude = "normal",
  moraleLevel = 5,
}: LaneStrengthPreviewProps) {
  const locale = (useLocale() === "zh" ? "zh" : "en") as "zh" | "en";
  const t = useTranslations("tactics.lanePreview");
  const tWidth = useTranslations("tactics.dimensions.pitchWidth");
  const tAttitude = useTranslations("tactics.dimensions.matchAttitude");
  const tTactic = useTranslations("tactics.teamTactic.codes");
  const [infoOpen, setInfoOpen] = useState(false);
  const [displayMode, setDisplayMode] = useState<PreviewDisplayMode>("numeric");

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(DISPLAY_MODE_STORAGE_KEY);
      if (saved === "tier" || saved === "numeric") {
        setDisplayMode(saved);
      }
    } catch {
      // Ignore storage access errors (private browsing / restricted context).
    }
  }, []);

  const handleSetDisplayMode = (next: PreviewDisplayMode) => {
    setDisplayMode(next);
    try {
      window.localStorage.setItem(DISPLAY_MODE_STORAGE_KEY, next);
    } catch {
      // Ignore storage errors.
    }
  };

  const strengths = useMemo(
    () =>
      calculateFullStaminaLaneStrengths(lineup, playersById, {
        pitchWidth,
        teamTactic,
        matchAttitude,
        moraleLevel,
      }),
    [lineup, playersById, pitchWidth, teamTactic, matchAttitude, moraleLevel],
  );

  const peakValue = useMemo(() => {
    let max = 0;
    for (const lane of LANES) {
      for (const phase of PHASES) {
        if (strengths[lane][phase] > max) max = strengths[lane][phase];
      }
    }
    return max;
  }, [strengths]);

  useEffect(() => {
    if (!infoOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setInfoOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [infoOpen]);

  const activeModifiers: string[] = [];
  if (pitchWidth !== "balanced") activeModifiers.push(tWidth(pitchWidth));
  if (teamTactic) activeModifiers.push(tTactic(teamTactic));
  if (matchAttitude !== "normal") activeModifiers.push(tAttitude(matchAttitude));
  if (moraleLevel !== 5) {
    const moraleInfo = getMoraleTierInfo(moraleLevel);
    activeModifiers.push(
      locale === "zh"
        ? `士气${moraleInfo.level}`
        : `Morale ${moraleInfo.level}`,
    );
  }

  const infoModal =
    infoOpen && typeof document !== "undefined"
      ? createPortal(
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
            role="dialog"
            aria-modal="true"
            aria-labelledby="lane-preview-guide-title"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) setInfoOpen(false);
            }}
          >
            <div className="relative w-full max-w-md overflow-hidden rounded-2xl border border-white/10 bg-surface-container shadow-2xl shadow-black/60">
              <div
                aria-hidden
                className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-primary/10 to-transparent"
              />

              {/* Modal Header */}
              <div className="relative flex items-start gap-3 px-6 pt-6">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-primary/25 bg-primary/12 text-primary">
                  <AppIcon name="analytics" className="text-lg" />
                </span>
                <div className="min-w-0 flex-1">
                  <h2
                    id="lane-preview-guide-title"
                    className="font-headline text-lg font-black leading-tight text-on-surface"
                  >
                    {t("modalTitle")}
                  </h2>
                  <p className="mt-1 font-body text-xs leading-relaxed text-on-surface-variant">
                    {t("modalSubtitle")}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setInfoOpen(false)}
                  aria-label={t("close")}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-outline transition-colors hover:bg-white/5 hover:text-on-surface"
                >
                  <AppIcon name="close" className="text-lg" />
                </button>
              </div>

              {/* Modal Body: labeled 3×3 schematic + concise rules */}
              <div className="relative px-6 pt-5 pb-2">
                <div className="rounded-2xl bg-surface-container-lowest/90 p-3 shadow-[inset_0_1px_2px_rgba(0,0,0,0.45)]">
                  {/* Column headers: Left / Center / Right */}
                  <div className="mb-2 grid grid-cols-[54px_repeat(3,minmax(0,1fr))] items-center gap-2">
                    <span />
                    {LANES.map((lane) => (
                      <span
                        key={lane}
                        className="text-center font-label text-kicker font-bold uppercase tracking-widest text-on-surface-variant"
                      >
                        {t(`lanes.${lane}`)}
                      </span>
                    ))}
                  </div>

                  {/* 3 rows matching exact tile tones */}
                  <div className="space-y-2">
                    {PHASES.map((phase) => (
                      <div
                        key={phase}
                        className="grid grid-cols-[54px_repeat(3,minmax(0,1fr))] items-center gap-2"
                      >
                        <span className="font-label text-[11px] font-bold tracking-wide text-on-surface-variant">
                          {t(`phases.${phase}`)}
                        </span>
                        {LANES.map((lane) => (
                          <div
                            key={`${phase}-${lane}`}
                            className="flex h-9 items-center justify-center rounded-xl font-headline text-[11px] font-bold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_1px_3px_rgba(0,0,0,0.45)]"
                            style={{ backgroundColor: PHASE_GREEN_TONE[phase].activeBg }}
                          >
                            {t(`shareShort.${lane}`)} · {t(`phases.${phase}`)}
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                </div>

                <div className="mt-4 space-y-2 font-body text-xs leading-relaxed text-on-surface-variant">
                  <p className="flex items-start gap-2">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
                    <span>{t("rowDesc")}</span>
                  </p>
                  <p className="flex items-start gap-2">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-primary/60" />
                    <span>{t("basisDesc")}</span>
                  </p>
                </div>
              </div>

              {/* Modal Footer */}
              <div className="relative flex justify-end px-6 pt-4 pb-6">
                <button
                  type="button"
                  onClick={() => setInfoOpen(false)}
                  className="rounded-lg bg-primary px-5 py-2 font-label text-[11px] font-bold uppercase tracking-wider text-on-primary transition-opacity hover:opacity-90"
                >
                  {t("close")}
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )
      : null;

  return (
    <>
      <GlassPanel
        size="sm"
        className="shrink-0"
        data-testid="lane-strength-preview"
      >
        {/* Header */}
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <AppIcon name="analytics" className="shrink-0 text-[15px] text-primary" />
            <KickerLabel>{t("title")}</KickerLabel>
            <button
              type="button"
              onClick={() => setInfoOpen(true)}
              aria-label={t("infoAria")}
              title={t("infoAria")}
              data-testid="lane-preview-info-btn"
              className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-outline transition-colors hover:bg-white/[0.08] hover:text-primary"
            >
              <AppIcon name="info" className="text-[14px]" />
            </button>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {activeModifiers.length > 0 ? (
              <div className="flex shrink-0 items-center gap-1">
                {activeModifiers.map((label) => (
                  <span
                    key={label}
                    className="rounded-md bg-primary/15 px-1.5 py-0.5 font-label text-kicker font-bold text-primary"
                  >
                    {label}
                  </span>
                ))}
              </div>
            ) : null}
            <div
              role="group"
              aria-label={t("displayModeAria")}
              className="inline-flex rounded-lg border border-white/[0.08] bg-surface-container-lowest/80 p-0.5"
            >
              <button
                type="button"
                onClick={() => handleSetDisplayMode("numeric")}
                aria-pressed={displayMode === "numeric"}
                data-testid="lane-preview-mode-numeric"
                className={`rounded-md px-1.5 py-0.5 font-label text-kicker font-bold leading-none transition-colors ${
                  displayMode === "numeric"
                    ? "bg-primary/20 text-primary"
                    : "text-outline hover:text-on-surface"
                }`}
              >
                {t("modeNumeric")}
              </button>
              <button
                type="button"
                onClick={() => handleSetDisplayMode("tier")}
                aria-pressed={displayMode === "tier"}
                data-testid="lane-preview-mode-tier"
                className={`rounded-md px-1.5 py-0.5 font-label text-kicker font-bold leading-none transition-colors ${
                  displayMode === "tier"
                    ? "bg-primary/20 text-primary"
                    : "text-outline hover:text-on-surface"
                }`}
              >
                {t("modeTier")}
              </button>
            </div>
          </div>
        </div>

        {/* Material 3 tonal tray with 3×3 elevated GoalXI green tiles (light -> mid -> deep) */}
        <div className="relative overflow-hidden rounded-2xl bg-surface-container-lowest/90 p-2 shadow-[inset_0_1px_2px_rgba(0,0,0,0.45)]">
          {/* Minimal pitch orientation markings */}
          <svg
            aria-hidden
            viewBox="0 0 300 156"
            preserveAspectRatio="none"
            className="pointer-events-none absolute inset-0 h-full w-full text-white/[0.07]"
          >
            <line
              x1="128"
              y1="2"
              x2="172"
              y2="2"
              stroke="rgba(0,228,121,0.5)"
              strokeWidth="3"
              strokeLinecap="round"
            />
            <line x1="8" y1="78" x2="292" y2="78" stroke="currentColor" strokeWidth="1" />
            <circle cx="150" cy="78" r="22" fill="none" stroke="currentColor" strokeWidth="1" />
            <line
              x1="128"
              y1="154"
              x2="172"
              y2="154"
              stroke="rgba(0,228,121,0.28)"
              strokeWidth="3"
              strokeLinecap="round"
            />
          </svg>

          <div className="relative z-10 grid grid-cols-3 gap-2">
            {PHASES.map((phase) => {
              const tone = PHASE_GREEN_TONE[phase];
              return LANES.map((lane) => {
                const value = strengths[lane][phase];
                const hasValue = value > 0;
                const tier = laneStrengthTier(value, locale);
                const isPeak =
                  hasValue && peakValue > 0 && tier.quantized >= peakValue - 0.05;

                return (
                  <div
                    key={`${phase}-${lane}`}
                    title={`${t(`lanes.${lane}`)} · ${t(`phases.${phase}`)}: ${tier.label} (${tier.quantized.toFixed(1)})`}
                    aria-label={`${t(`lanes.${lane}`)} ${t(`phases.${phase}`)} ${tier.quantized.toFixed(1)}`}
                    className="relative flex h-[44px] flex-col items-center justify-center gap-1 rounded-xl px-1 transition-[transform,box-shadow,background-color] duration-200 hover:-translate-y-px"
                    style={{
                      backgroundColor: hasValue ? tone.activeBg : tone.emptyBg,
                      boxShadow: isPeak
                        ? "inset 0 0 0 1.5px rgba(0, 228, 121, 0.7), 0 2px 6px rgba(0, 0, 0, 0.45)"
                        : "inset 0 1px 0 rgba(255, 255, 255, 0.08), 0 1px 3px rgba(0, 0, 0, 0.45)",
                    }}
                    data-testid={`lane-val-${lane}-${phase}`}
                  >
                    {displayMode === "numeric" ? (
                      <span
                        className={`font-headline text-[18px] font-extrabold leading-none tabular-nums tracking-tight ${
                          hasValue ? "text-white" : "text-white/40"
                        }`}
                      >
                        {tier.quantized.toFixed(1)}
                      </span>
                    ) : (
                      <>
                        <span
                          className={`max-w-full truncate font-headline text-[12px] font-bold leading-none tracking-tight ${
                            hasValue ? "text-white" : "text-white/40"
                          }`}
                        >
                          {tier.label}
                        </span>
                        <SubTierDots
                          subLevel={hasValue ? tier.subLevel : 0}
                          activeColor="rgba(255, 255, 255, 0.92)"
                          inactiveColor={
                            hasValue
                              ? "rgba(255, 255, 255, 0.22)"
                              : "rgba(255, 255, 255, 0.1)"
                          }
                          size="xs"
                        />
                      </>
                    )}
                  </div>
                );
              });
            })}
          </div>
        </div>
      </GlassPanel>
      {infoModal}
    </>
  );
}
