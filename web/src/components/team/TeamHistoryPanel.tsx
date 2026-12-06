"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { AppIcon } from "@/components/icons/AppIcon";

interface TeamHistoryPanelProps {
  teamId: number;
  seasonCount: number;
  locale: string;
}

/**
 * Right-sidebar Club History button ("球队历史").
 * Navigates to the dedicated `/teams/[id]/history` timeline page.
 */
export function TeamHistoryPanel({
  teamId,
  seasonCount,
  locale,
}: TeamHistoryPanelProps) {
  const t = useTranslations("team_profile.history");

  return (
    <Link
      href={`/${locale}/teams/${teamId}/history`}
      className="group glass-panel flex w-full items-center gap-3.5 rounded-2xl border border-white/[0.06] px-5 py-4 transition-all duration-quick hover:border-primary/35 hover:bg-surface-container/70 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
    >
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-primary/20 bg-primary/10 text-primary transition-colors group-hover:border-primary/40 group-hover:bg-primary/15">
        <AppIcon name="history" className="text-xl" />
      </span>

      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="font-headline text-title font-black text-on-surface transition-colors group-hover:text-primary">
            {t("title")}
          </span>
          {seasonCount > 0 && (
            <span className="rounded-full border border-white/[0.08] bg-white/[0.04] px-2 py-0.5 font-mono text-kicker font-bold tabular-nums text-on-surface-variant">
              {t("seasonsCount", { count: seasonCount })}
            </span>
          )}
        </div>
        <p className="mt-0.5 truncate text-kicker text-on-surface-variant/80">
          {t("entrySubtitle")}
        </p>
      </div>

      <AppIcon
        name="chevron_right"
        className="shrink-0 text-lg text-outline transition-transform duration-quick group-hover:translate-x-0.5 group-hover:text-primary"
      />
    </Link>
  );
}
