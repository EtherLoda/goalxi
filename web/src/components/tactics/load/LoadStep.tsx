"use client";

import React from "react";
import { useLocale, useTranslations } from "next-intl";
import { AppIcon } from "@/components/icons/AppIcon";
import { GlassPanel } from "@/components/ui/GlassPanel";
import { KickerLabel } from "@/components/ui/KickerLabel";
import type { Preset } from "@/lib/api";
import { PresetList } from "../presets/PresetList";
import type { RecentLineup } from "./recent-lineups";
import type { RecentLineupsStatus } from "./use-recent-lineups";

interface LoadStepProps {
  presets: Preset[];
  activePresetId: string | null;
  disabled: boolean;
  onApplyPreset: (preset: Preset) => void;
  onDeletePreset: (preset: Preset) => void;
  onOverwritePreset: (preset: Preset) => void;
  onSetDefaultPreset: (preset: Preset) => void;
  onSaveNew: () => void;
  recent: RecentLineup[];
  recentStatus: RecentLineupsStatus;
  recentError: string | null;
  onApplyRecent: (lineup: RecentLineup) => void;
}

/**
 * 加载 — start from something instead of an empty pitch.
 *
 * Two sources, both read-only starts: the team's saved presets (the same list
 * the old header drawer showed, now with room to describe itself) and the
 * lineout fielded in each of the last five completed matches. Applying either
 * replaces the whole draft and marks it unsaved; nothing here writes to the
 * server.
 */
export function LoadStep({
  presets,
  activePresetId,
  disabled,
  onApplyPreset,
  onDeletePreset,
  onOverwritePreset,
  onSetDefaultPreset,
  onSaveNew,
  recent,
  recentStatus,
  recentError,
  onApplyRecent,
}: LoadStepProps) {
  const t = useTranslations("tactics.load");
  const locale = useLocale();

  const dayOf = (iso: string) =>
    new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" }).format(
      new Date(iso),
    );

  return (
    <div className="flex flex-col gap-gutter">
      <GlassPanel size="md">
        <div className="mb-3 flex items-center gap-1.5">
          <AppIcon name="history" className="text-base text-primary" />
          <KickerLabel>{t("recentTitle")}</KickerLabel>
        </div>
        {recentStatus === "loading" || recentStatus === "idle" ? (
          <div className="space-y-2" aria-busy="true">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="h-11 animate-pulse rounded-xl bg-surface-container-high/40"
              />
            ))}
          </div>
        ) : recentStatus === "error" ? (
          <p className="font-body text-label text-on-surface-variant/75">
            {t("recentError")}
            {recentError ? ` — ${recentError}` : ""}
          </p>
        ) : recent.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-xl border-2 border-dashed border-outline-variant/20 px-4 py-6 text-center">
            <AppIcon name="history" className="text-2xl text-outline" />
            <span className="font-label text-kicker uppercase tracking-widest text-outline">
              {t("recentEmptyTitle")}
            </span>
            <span className="font-body text-label leading-relaxed text-on-surface-variant/75">
              {t("recentEmptyHint")}
            </span>
          </div>
        ) : (
          <div className="max-h-[260px] space-y-2 overflow-y-auto pr-1">
            {recent.map((entry) => (
              <div
                key={entry.matchId}
                className="flex items-center gap-3 rounded-xl border border-white/[0.06] bg-surface-container/40 px-3 py-2"
              >
                <span className="w-12 shrink-0 font-mono text-label tabular-nums text-on-surface-variant/70">
                  {dayOf(entry.playedAt)}
                </span>
                <span className="shrink-0 rounded bg-primary/15 px-1.5 py-0.5 font-label text-kicker uppercase tracking-widest text-primary">
                  {entry.home ? t("home") : t("away")}
                </span>
                <span className="min-w-0 flex-1 truncate font-body text-sm text-on-surface">
                  {entry.opponentName}
                </span>
                <span className="shrink-0 font-mono text-xs tabular-nums text-on-surface-variant">
                  {entry.score ?? "—"}
                </span>
                <span className="shrink-0 rounded bg-white/5 px-1.5 py-0.5 font-label text-kicker tracking-widest text-on-surface-variant">
                  {entry.formation}
                </span>
                <button
                  type="button"
                  onClick={() => onApplyRecent(entry)}
                  disabled={disabled}
                  className="shrink-0 rounded bg-primary/20 px-2 py-1 font-label text-kicker uppercase tracking-widest text-primary transition hover:bg-primary/30 disabled:opacity-50"
                >
                  {t("apply")}
                </button>
              </div>
            ))}
          </div>
        )}
      </GlassPanel>

      <PresetList
        presets={presets}
        activePresetId={activePresetId}
        disabled={disabled}
        onApply={onApplyPreset}
        onDelete={onDeletePreset}
        onOverwrite={onOverwritePreset}
        onSetDefault={onSetDefaultPreset}
        onSaveNew={onSaveNew}
      />
    </div>
  );
}
