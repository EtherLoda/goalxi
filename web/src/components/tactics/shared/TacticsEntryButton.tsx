"use client";

import { AppIcon } from "@/components/icons/AppIcon";
import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { clsx } from "clsx";
import { formatLockCountdown, getMatchLockInfo } from "@/lib/match-lock";

interface TacticsEntryButtonProps {
  matchId: number | string;
  matchStatus: string;
  scheduledAt: string;
  /** Render as a small "icon-only" button (for list rows) or full CTA. */
  variant?: "icon" | "full" | "compact";
  /** Locale for the link href. */
  locale: string;
  className?: string;
  /** Live tick — pass `Date.now()` from a parent interval to auto-refresh. */
  now?: number;
  /** Marks youth academy fixtures so the sidebar highlights youth matches immediately. */
  isYouth?: boolean;
}

/**
 * The "Set Tactics" entry button for scheduled matches.
 *
 * - `canSet` (status=scheduled, outside the 30-min UI window): solid primary
 *   pill with neon glow
 * - Locked (inside the window, or already started): a neutral greyed-out pill
 *   with a lock glyph. Disabled has to read as "this is not an action any
 *   more", not as an amber warning to acknowledge — the amber version looked
 *   clickable and, on the fixtures list, competed with the real score badges.
 * - Finished: returns null (no entry shown)
 */
export function TacticsEntryButton({
  matchId,
  matchStatus,
  scheduledAt,
  variant = "icon",
  locale,
  className = "",
  now,
  isYouth = false,
}: TacticsEntryButtonProps) {
  const t = useTranslations("tactics.entry");
  // Lazy initializer: Date.now() only runs once on mount, so the function
  // stays pure across re-renders. Production callers always pass `now` from
  // a parent interval tick; the default only matters for tests / SSR.
  const [fallbackNow, setFallbackNow] = useState(() => Date.now());
  // Callers that pass `now` own the tick (one timer for a whole list). The
  // league fixtures board does not pass one, and without a timer of our own a
  // row that mounted 40 minutes before kickoff would stay clickable right
  // through the deadline.
  useEffect(() => {
    if (now !== undefined) return;
    const id = window.setInterval(() => setFallbackNow(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, [now]);
  const effectiveNow = now ?? fallbackNow;
  const info = getMatchLockInfo(matchStatus, scheduledAt, effectiveNow);
  const href = `/${locale}/matches/${matchId}/tactics${isYouth ? "?youth=1" : ""}`;

  if (info.isFinished) return null;

  // -- Compact: a bare glyph that rides alongside a club name -----------
  // No background, no fixed box. It sits INSIDE the name cell, so anything
  // with a footprint would either push the name into truncation or overlap
  // it. A 16px glyph with a colour glow is still unambiguous, and the
  // title/aria-label carry the full sentence.
  if (variant === "compact") {
    const label = info.canSet
      ? t("setTactics")
      : info.hasStarted
        ? t("locked")
        : t("locksIn", {
            time: formatLockCountdown(info.secondsUntilLock) ?? "0s",
          });

    if (!info.canSet) {
      return (
        <span
          className={clsx(
            "inline-flex shrink-0 items-center justify-center text-outline/60",
            className,
          )}
          title={label}
          aria-label={label}
          aria-disabled="true"
          data-testid="tactics-entry-locked"
        >
          <AppIcon name="lock" className="text-[13px]" />
        </span>
      );
    }

    return (
      <Link
        href={href}
        className={clsx(
          "inline-flex shrink-0 items-center justify-center text-primary",
          "drop-shadow-[0_0_6px_rgba(0,228,121,0.65)]",
          "transition-[filter] hover:brightness-125",
          className,
        )}
        title={label}
        aria-label={label}
        data-testid="tactics-entry"
      >
        <AppIcon name="tune" className="text-[15px]" />
      </Link>
    );
  }

  // -- Locked (within 30 min or already started) -----------------------
  if (!info.canSet) {
    const title = info.hasStarted
      ? t("locked")
      : t("locksIn", {
          time: formatLockCountdown(info.secondsUntilLock) ?? "0s",
        });

    if (variant === "icon") {
      return (
        <span
          className={clsx(
            "inline-flex items-center justify-center w-9 h-9 rounded-full",
            "bg-white/[0.04] border border-white/10 text-outline",
            "cursor-not-allowed",
            className,
          )}
          title={title}
          aria-label={title}
          aria-disabled="true"
          data-testid="tactics-entry-locked"
        >
          {/* V10: no pulse and no dot — a locked button is a fact, not an
              event, and the grey itself carries the meaning. */}
          <AppIcon name="lock" className="text-base" />
        </span>
      );
    }
    return (
      <span
        className={clsx(
          "inline-flex items-center gap-2 px-4 h-10 rounded-full",
          "bg-white/[0.04] border border-white/10 text-outline",
          "cursor-not-allowed font-headline text-xs font-black uppercase tracking-wider",
          className,
        )}
        title={title}
        aria-disabled="true"
        data-testid="tactics-entry-locked"
      >
        <AppIcon name="lock" className="text-base" />
        <span>{title}</span>
      </span>
    );
  }

  // -- Active ----------------------------------------------------------
  if (variant === "icon") {
    return (
      <Link
        href={href}
        className={clsx(
          "group inline-flex items-center justify-center w-9 h-9 rounded-full",
          "bg-primary text-on-primary",
          "shadow-[0_0_18px_rgba(0,228,121,0.45)] hover:shadow-[0_0_24px_rgba(0,228,121,0.7)]",
          "hover:scale-105 active:scale-95 transition-[transform,box-shadow] duration-quick",
          className,
        )}
        title={t("setTactics")}
        aria-label={t("setTactics")}
        data-testid="tactics-entry"
      >
        <AppIcon name="tune" className="text-base" />
      </Link>
    );
  }
  return (
    <Link
      href={href}
      className={clsx(
        "group inline-flex items-center gap-2 px-5 h-10 rounded-full",
        "bg-primary text-on-primary",
        "shadow-[0_0_18px_rgba(0,228,121,0.45)] hover:shadow-[0_0_28px_rgba(0,228,121,0.75)]",
        "hover:scale-[1.02] active:scale-[0.98] transition-[transform,box-shadow] duration-quick",
        "font-headline text-xs font-black uppercase tracking-wider",
        className,
      )}
      data-testid="tactics-entry"
    >
      <AppIcon name="tune" className="text-base" />
      <span>{t("setTactics")}</span>
      <AppIcon
        name="arrow_forward"
        className="text-base opacity-0 -ml-1 group-hover:opacity-100 group-hover:ml-0 transition-[opacity,margin] duration-quick"
      />
    </Link>
  );
}
