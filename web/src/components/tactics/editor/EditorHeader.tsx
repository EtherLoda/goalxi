"use client";

import { AppIcon } from "@/components/icons/AppIcon";
import MatchTypeBadge from "@/components/match/MatchTypeBadge";
import React from "react";
import { useTranslations } from "next-intl";
import { formatDatetime } from "@/lib/format-datetime";
import { isLockWarning } from "@/lib/match-lock";
import type { LockState } from "../types";

interface EditorHeaderProps {
  homeTeamName: string;
  awayTeamName: string;
  /** `Match.type` verbatim — drives the league / cup glyph. */
  matchType?: string | null;
  /** Cup round (0-based) shown by the cup glyph; ignored for other types. */
  cupRound?: number | null;
  /** "超级联赛" / "足总杯" — the competition line under the fixture. */
  competitionLabel: string;
  /** ISO kickoff, formatted in the reader's timezone by this component. */
  scheduledAt: string;
  locale: string;
  isDirty: boolean;
  lock: LockState;
  isSubmitting: boolean;
  canSubmit: boolean;
  onSubmit: () => void;
  /**
   * Mobile renders the primary action in the sticky footer instead, so the
   * header drops its copy rather than showing two submit buttons.
   */
  showSubmit?: boolean;
  /** The desktop tab bar. Rendered between the fixture and the actions so
   *  navigation sits on the same line as the state it switches between. */
  center?: React.ReactNode;
}

/**
 * Fixture header. It answers "which match am I setting up, and when does it
 * kick off" — nothing else.
 *
 * What changed (V16):
 *  - the page no longer prints its own title/back bar above this one, so this
 *    header now owns the fixture line: [competition glyph] Home VS Away;
 *  - the formation chip and the "窄 · 防线低" summary are gone. Both are still
 *    editable in 阵容 / 球队指示, and repeating them here competed with the
 *    one loud element the header is allowed to keep — 保存战术;
 *  - the lock countdown is only spelled out when it matters (warning window or
 *    already locked), on the metadata line under the fixture.
 */
export function EditorHeader({
  homeTeamName,
  awayTeamName,
  matchType,
  cupRound,
  competitionLabel,
  scheduledAt,
  locale,
  isDirty,
  lock,
  isSubmitting,
  canSubmit,
  onSubmit,
  showSubmit = true,
  center,
}: EditorHeaderProps) {
  const t = useTranslations("tactics");
  const tLock = useTranslations("tactics.lock");
  const isWarning = isLockWarning(lock.countdownSeconds, lock.isLocked);

  let statusMessage: string | null;
  if (lock.isLocked) {
    if (lock.matchStatus === "in_progress") statusMessage = tLock("inProgress");
    else if (lock.matchStatus === "completed")
      statusMessage = tLock("completed");
    else if (lock.countdownSeconds > 0)
      statusMessage = tLock("lockedDesc", {
        time: formatDuration(lock.countdownSeconds),
      });
    else statusMessage = tLock("locked");
  } else if (isWarning) {
    statusMessage = tLock("warningDesc", {
      time: formatDuration(lock.countdownSeconds),
    });
  } else {
    statusMessage = null;
  }

  return (
    <header className="glass-panel flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl px-4 py-3">
      <div className="flex min-w-0 items-center gap-3">
        <MatchTypeBadge type={matchType} cupRound={cupRound} size="md" />
        <div className="min-w-0">
          <p className="flex min-w-0 items-baseline gap-2 font-headline text-sm font-bold tracking-tight text-on-surface">
            <span className="truncate">{homeTeamName}</span>
            <span className="shrink-0 font-label text-kicker font-black uppercase tracking-[0.18em] text-outline">
              {t("vs")}
            </span>
            <span className="truncate">{awayTeamName}</span>
          </p>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-label text-kicker tracking-widest uppercase text-on-surface-variant/70">
            <span className="truncate">{competitionLabel}</span>
            <span className="text-outline/60" aria-hidden>
              ·
            </span>
            <span className="tabular-nums text-on-surface-variant">
              {formatDatetime(scheduledAt, { locale })}
            </span>
            {statusMessage ? (
              <>
                <span className="text-outline/60" aria-hidden>
                  ·
                </span>
                <span
                  className={
                    lock.isLocked || isWarning
                      ? "text-tertiary"
                      : "text-outline"
                  }
                >
                  {statusMessage}
                </span>
              </>
            ) : null}
          </p>
        </div>
      </div>

      {/* Navigation sits in the middle of the bar: the tabs switch WHICH
          state you are editing, so they belong next to the fixture summary
          rather than on a row of their own above the work. */}
      {center ? (
        <div className="flex flex-1 justify-center">{center}</div>
      ) : (
        <div className="flex-1" />
      )}

      <div className="flex shrink-0 items-center gap-3">
        {isDirty && (
          <span className="flex h-11 items-center gap-1.5 rounded-lg border border-tertiary/30 bg-tertiary/15 px-2.5 font-label text-kicker tracking-widest uppercase text-tertiary">
            <span
              aria-hidden
              className="h-1.5 w-1.5 rounded-full bg-tertiary"
            />
            {tLock("unsaved")}
          </span>
        )}
        {showSubmit && (
          <button
            type="button"
            onClick={onSubmit}
            disabled={!canSubmit || isSubmitting}
            className="flex h-11 items-center gap-2 rounded-lg bg-primary px-5 font-headline font-bold text-sm tracking-tight text-on-primary uppercase shadow-[0_0_15px_rgba(0,228,121,0.3)] transition-colors duration-quick hover:bg-primary-dim disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none"
            data-testid="submit-tactics"
          >
            <AppIcon name="save" className="text-base" />
            {isSubmitting ? t("submitting") : t("submit")}
          </button>
        )}
      </div>
    </header>
  );
}

function formatDuration(seconds: number): string {
  if (seconds <= 0) return "0s";
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${secs}s`;
  return `${secs}s`;
}
