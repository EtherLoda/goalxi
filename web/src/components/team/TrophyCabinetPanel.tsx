"use client";

import { useTranslations } from "next-intl";
import { clsx } from "clsx";
import { AppIcon } from "@/components/icons/AppIcon";
import { GlassPanel } from "@/components/ui/GlassPanel";
import { KickerLabel } from "@/components/ui/KickerLabel";
import type { TeamSummaryTrophy } from "@/lib/api";

interface TrophyCabinetPanelProps {
  trophies: readonly TeamSummaryTrophy[];
}

/**
 * Right-sidebar Trophy Room ("奖杯陈列室").
 *
 * Displays league titles and cup honours on illuminated dark-glass pedestals.
 * When a club has not yet lifted silverware, renders a composed empty cabinet
 * silhouette instead of a bare text line.
 */
export function TrophyCabinetPanel({ trophies }: TrophyCabinetPanelProps) {
  const t = useTranslations("team_profile.trophies");

  const leagueWins = trophies.filter(
    (item) => item.kind === "league" && item.placement === "champion",
  ).length;
  const cupWins = trophies.filter(
    (item) => item.kind === "cup" && item.placement === "champion",
  ).length;
  const hasTrophies = trophies.length > 0;

  return (
    <GlassPanel className="relative overflow-hidden !p-0 border border-white/[0.06]">
      {/* Subtle metallic top hairline */}
      <div
        aria-hidden
        className={clsx(
          "pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent to-transparent",
          hasTrophies ? "via-signal-gold/55" : "via-white/15",
        )}
      />

      {/* Ambient warm showcase glow when silverware is present */}
      {hasTrophies && (
        <div
          aria-hidden
          className="pointer-events-none absolute -top-12 right-0 h-32 w-40 rounded-full bg-signal-gold/[0.07] blur-2xl"
        />
      )}

      <div className="relative px-5 py-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AppIcon
              name="emoji_events"
              className={clsx(
                "text-base",
                hasTrophies ? "text-signal-gold" : "text-outline",
              )}
            />
            <KickerLabel className={hasTrophies ? "!text-signal-gold/90" : ""}>
              {t("title")}
            </KickerLabel>
          </div>

          {hasTrophies && (
            <span className="rounded-full border border-signal-gold/25 bg-signal-gold/10 px-2 py-0.5 font-label text-kicker font-bold tabular-nums text-signal-gold">
              {t("count", { count: trophies.length })}
            </span>
          )}
        </div>

        {hasTrophies ? (
          <>
            {(leagueWins > 0 || cupWins > 0) && (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {leagueWins > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-md border border-white/[0.06] bg-white/[0.03] px-2 py-0.5 font-label text-kicker font-semibold tabular-nums text-on-surface-variant">
                    <AppIcon name="workspace_premium" className="text-[11px] text-primary" />
                    {t("leagueSummary", { count: leagueWins })}
                  </span>
                )}
                {cupWins > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-md border border-signal-gold/20 bg-signal-gold/[0.06] px-2 py-0.5 font-label text-kicker font-semibold tabular-nums text-signal-gold">
                    <AppIcon name="emoji_events" className="text-[11px]" />
                    {t("cupSummary", { count: cupWins })}
                  </span>
                )}
              </div>
            )}

            <ul className="mt-3.5 grid grid-cols-2 gap-2.5">
              {trophies.map((trophy) => {
                const isGold =
                  trophy.placement === "champion" &&
                  (trophy.kind === "cup" || trophy.tier === 1);
                const isEmerald =
                  trophy.placement === "champion" && !isGold;

                return (
                  <li
                    key={trophy.id}
                    title={`${trophy.title} · S${trophy.season}`}
                    className={clsx(
                      "group relative flex flex-col justify-between gap-2.5 rounded-xl border p-3 transition-colors",
                      isGold &&
                        "border-signal-gold/25 bg-gradient-to-b from-signal-gold/[0.09] to-surface-container/60 hover:border-signal-gold/45",
                      isEmerald &&
                        "border-primary/20 bg-gradient-to-b from-primary/[0.07] to-surface-container/60 hover:border-primary/40",
                      !isGold &&
                        !isEmerald &&
                        "border-white/[0.08] bg-surface-container/50 hover:border-white/20",
                    )}
                  >
                    <div className="flex items-start justify-between gap-1.5">
                      <span
                        className={clsx(
                          "flex h-8 w-8 items-center justify-center rounded-lg border",
                          isGold &&
                            "border-signal-gold/30 bg-signal-gold/15 text-signal-gold",
                          isEmerald &&
                            "border-primary/25 bg-primary/10 text-primary",
                          !isGold &&
                            !isEmerald &&
                            "border-white/10 bg-white/[0.05] text-on-surface-variant",
                        )}
                      >
                        <AppIcon
                          name={
                            trophy.placement === "champion"
                              ? "emoji_events"
                              : "military_tech"
                          }
                          fill={trophy.placement === "champion"}
                          className="text-base"
                        />
                      </span>
                      <span className="font-mono text-kicker font-bold tabular-nums text-outline">
                        S{trophy.season}
                      </span>
                    </div>

                    <div className="min-w-0">
                      <p className="truncate font-headline text-label font-bold text-on-surface">
                        {trophy.title}
                      </p>
                      <p
                        className={clsx(
                          "mt-0.5 font-label text-kicker font-semibold",
                          isGold && "text-signal-gold",
                          isEmerald && "text-primary",
                          !isGold && !isEmerald && "text-on-surface-variant",
                        )}
                      >
                        {trophy.placement === "champion"
                          ? t("champion")
                          : t("runnerUp")}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        ) : (
          <div className="mt-3.5">
            {/* Recessed 3-niche display shelf silhouette */}
            <div
              aria-hidden
              className="grid grid-cols-3 gap-2 rounded-xl border border-dashed border-white/[0.07] bg-surface-container-lowest/45 p-3"
            >
              {[0, 1, 2].map((slot) => (
                <div
                  key={slot}
                  className="flex flex-col items-center justify-end gap-1.5 rounded-lg bg-white/[0.02] py-3"
                >
                  <AppIcon
                    name={slot === 1 ? "emoji_events" : "military_tech"}
                    className="text-lg text-outline/30"
                  />
                  <span className="h-0.5 w-6 rounded-full bg-white/[0.07]" />
                </div>
              ))}
            </div>
            <p className="mt-3 text-center font-headline text-label font-bold text-on-surface/80">
              {t("emptyTitle")}
            </p>
            <p className="mt-0.5 text-center text-kicker leading-relaxed text-on-surface-variant/75">
              {t("emptyHint")}
            </p>
          </div>
        )}
      </div>
    </GlassPanel>
  );
}
