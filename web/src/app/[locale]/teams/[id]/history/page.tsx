"use client";

import { use, useEffect, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { clsx } from "clsx";
import { AppIcon } from "@/components/icons/AppIcon";
import { TeamCrest } from "@/components/match/TeamCrest";
import { GlassPanel } from "@/components/ui/GlassPanel";
import { api, type TeamSummary } from "@/lib/api";
import { formatDate, formatFoundedDate } from "@/lib/format-datetime";
import { useGameStore } from "@/stores/gameStore";

interface PageProps {
  params: Promise<{ locale: string; id: string }>;
}

/**
 * Dedicated Club History timeline page (`/teams/[id]/history`).
 *
 * Shows chronological season-by-season milestones: Season X, exact recorded
 * date, league finished in, final position, and promotion / relegation
 * outcomes, followed by club founding / managerial takeover milestone.
 */
export default function TeamHistoryPage({ params }: PageProps) {
  const resolved = use(params);
  const locale = resolved.locale;
  const teamId = resolved.id;
  const t = useTranslations("team_profile.history");
  const tProfile = useTranslations("team_profile");

  const myTeamId = useGameStore((s) => s.teamId);
  const setViewTeam = useGameStore((s) => s.setViewTeam);

  useEffect(() => {
    const numericTeamId = teamId ? Number(teamId) : null;
    if (!numericTeamId || !Number.isFinite(numericTeamId) || !myTeamId) return;
    const next = numericTeamId === myTeamId ? null : numericTeamId;
    if (useGameStore.getState().viewTeamId !== next) setViewTeam(next);
  }, [teamId, myTeamId, setViewTeam]);

  const [result, setResult] = useState<{
    id: string;
    data?: TeamSummary;
    failed?: boolean;
  } | null>(null);

  useEffect(() => {
    if (!teamId) return;
    let cancelled = false;

    api.teams
      .getSummary(teamId)
      .then((data) => {
        if (!cancelled) setResult({ id: teamId, data });
      })
      .catch(() => {
        if (!cancelled) setResult({ id: teamId, failed: true });
      });

    return () => {
      cancelled = true;
    };
  }, [teamId]);

  const settled = result && result.id === teamId ? result : null;

  if (settled?.failed) {
    return (
      <div className="mx-auto w-full max-w-[820px] p-4 md:p-6 lg:p-8">
        <GlassPanel>
          <div className="flex flex-col items-center gap-3 px-6 py-14 text-center">
            <AppIcon name="history" className="text-4xl text-outline" />
            <p className="font-headline text-title font-black text-on-surface">
              {tProfile("notFound")}
            </p>
            <p className="max-w-[36ch] text-label text-on-surface-variant">
              {tProfile("notFoundHint")}
            </p>
          </div>
        </GlassPanel>
      </div>
    );
  }

  if (!settled?.data) {
    return (
      <div className="mx-auto w-full max-w-[760px] space-y-6 p-4 md:p-6 lg:p-8">
        <div className="h-9 w-28 animate-pulse rounded-full bg-white/[0.05]" />
        <div className="glass-panel h-24 animate-pulse rounded-2xl border border-white/[0.05]" />
        <div className="space-y-3">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="glass-panel h-24 animate-pulse rounded-2xl border border-white/[0.05]"
            />
          ))}
        </div>
      </div>
    );
  }

  const team = settled.data;
  const history = team.seasonHistory ?? [];

  const promotions = history.filter((row) => row.promoted).length;
  const relegations = history.filter((row) => row.relegated).length;
  const titles = history.filter((row) => row.finalPosition === 1).length;

  const foundedText = formatFoundedDate(team.managerSince, team.foundedYear, {
    locale,
  });
  const managerSinceText = team.managerSince
    ? formatDate(team.managerSince, { locale })
    : null;

  return (
    <div className="mx-auto w-full max-w-[760px] space-y-6 p-4 md:p-6 lg:p-8">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <Link
          href={`/${locale}/teams/${team.id}`}
          className="inline-flex h-8 items-center gap-1.5 rounded-full glass-panel border border-white/10 px-3 font-label text-kicker font-black uppercase tracking-[0.18em] text-on-surface-variant transition-colors hover:border-primary/40 hover:text-primary"
        >
          <AppIcon name="arrow_back" className="text-base" />
          <span>{t("backToClub")}</span>
        </Link>

        {history.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.08] bg-surface-container/70 px-3 py-1 font-label text-kicker font-bold tabular-nums text-on-surface-variant">
              <AppIcon name="history" className="text-xs text-outline" />
              {t("seasonsCount", { count: history.length })}
            </span>
            {titles > 0 && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-signal-gold/25 bg-signal-gold/10 px-3 py-1 font-label text-kicker font-bold tabular-nums text-signal-gold">
                <AppIcon name="emoji_events" className="text-xs" />
                {t("titlesBadge", { count: titles })}
              </span>
            )}
            {promotions > 0 && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/25 bg-primary/10 px-3 py-1 font-label text-kicker font-bold tabular-nums text-primary">
                <AppIcon name="north" className="text-xs" />
                {t("promotionsBadge", { count: promotions })}
              </span>
            )}
            {relegations > 0 && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-error/25 bg-error/10 px-3 py-1 font-label text-kicker font-bold tabular-nums text-error">
                <AppIcon name="south" className="text-xs" />
                {t("relegationsBadge", { count: relegations })}
              </span>
            )}
          </div>
        )}
      </div>

      {/* Header Card */}
      <GlassPanel className="border border-white/[0.06] sm:p-6">
        <div className="flex items-center gap-4">
          <TeamCrest
            name={team.name}
            logo={team.logoUrl}
            tone="home"
            size={56}
          />
          <div className="min-w-0 flex-1">
            <Link
              href={`/${locale}/teams/${team.id}`}
              className="font-label text-kicker font-black uppercase tracking-[0.22em] text-primary hover:underline"
            >
              {team.name}
            </Link>
            <h1 className="mt-1 font-headline text-2xl font-black tracking-tight text-on-surface sm:text-3xl">
              {t("title")}
            </h1>
            <p className="mt-1 text-label text-on-surface-variant">
              {t("pageSubtitle")}
            </p>
          </div>
        </div>
      </GlassPanel>

      {/* Chronological Timeline */}
      <section className="relative">
        {history.length === 0 ? (
          <GlassPanel className="border border-white/[0.06] sm:p-6">
            <div className="flex flex-col items-center gap-3 py-8 text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-white/[0.08] bg-surface-container-high/60 text-outline">
                <AppIcon name="history" className="text-3xl" />
              </div>
              <p className="font-headline text-title font-black text-on-surface">
                {t("emptyTitle")}
              </p>
              <p className="max-w-[44ch] text-label leading-relaxed text-on-surface-variant">
                {t("emptyHint")}
              </p>
            </div>

            {(foundedText || managerSinceText) && (
              <div className="mt-4 border-t border-white/[0.06] pt-5">
                <FoundingMilestone
                  managerName={team.manager?.name ?? null}
                  managerId={team.manager?.id ?? null}
                  managerSinceText={managerSinceText}
                  foundedText={foundedText}
                  locale={locale}
                />
              </div>
            )}
          </GlassPanel>
        ) : (
          <div className="relative pl-6 sm:pl-8">
            {/* Vertical timeline rail */}
            <div
              aria-hidden
              className="pointer-events-none absolute top-3 bottom-3 left-[9px] w-px bg-gradient-to-b from-primary/40 via-white/10 to-transparent sm:left-[11px]"
            />

            <ol className="space-y-4">
              {history.map((row) => {
                const isChampion = row.finalPosition === 1;
                const dateLabel = row.recordedAt
                  ? formatDate(row.recordedAt, { locale })
                  : null;

                const dotClass = isChampion
                  ? "border-signal-gold bg-signal-gold shadow-[0_0_10px_rgba(251,191,36,0.55)]"
                  : row.promoted
                    ? "border-primary bg-primary shadow-[0_0_10px_rgba(0,228,121,0.45)]"
                    : row.relegated
                      ? "border-error bg-error shadow-[0_0_10px_rgba(255,180,171,0.35)]"
                      : "border-outline-variant bg-surface-container-highest";

                return (
                  <li key={row.season} className="relative">
                    {/* Milestone dot */}
                    <span
                      aria-hidden
                      className={clsx(
                        "absolute -left-6 top-6 h-3 w-3 -translate-x-1/2 rounded-full border-2 sm:-left-8 sm:h-3.5 sm:w-3.5",
                        dotClass,
                      )}
                    />

                    <GlassPanel className="border border-white/[0.06] transition-colors hover:border-white/[0.12] sm:p-5">
                      {/* Season + Exact Date row */}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center rounded-md border border-primary/25 bg-primary/10 px-2.5 py-0.5 font-headline text-label font-black tracking-wide text-primary">
                            {t("seasonTitle", { season: row.season })}
                          </span>
                          <Link
                            href={`/${locale}/league/${row.leagueId}/history?season=${row.season}`}
                            className="inline-flex items-center gap-1.5 font-headline text-label font-bold text-on-surface transition-colors hover:text-primary hover:underline"
                          >
                            <span>{row.leagueName}</span>
                            <span className="rounded bg-white/[0.06] px-1.5 py-0.2 font-mono text-[10px] font-bold text-outline">
                              L{row.leagueTier}
                            </span>
                          </Link>
                        </div>

                        {dateLabel && (
                          <span className="inline-flex items-center gap-1 font-mono text-kicker tabular-nums text-on-surface-variant">
                            <AppIcon name="event" className="text-xs text-outline" />
                            {dateLabel}
                          </span>
                        )}
                      </div>

                      {/* Outcome events: final position + promotion/relegation */}
                      <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.05] pt-3.5">
                        <div className="space-y-1.5">
                          {/* Final finish */}
                          <div className="flex items-center gap-2 text-body text-on-surface">
                            <AppIcon
                              name={isChampion ? "emoji_events" : "flag"}
                              className={clsx(
                                "text-base shrink-0",
                                isChampion ? "text-signal-gold" : "text-outline",
                              )}
                            />
                            <span>
                              {t("finishedPosition", {
                                position: row.finalPosition,
                              })}
                            </span>
                          </div>

                          {/* Promotion / relegation / stayed */}
                          {row.promoted && (
                            <div className="flex items-center gap-2 text-label font-semibold text-primary">
                              <AppIcon name="north" className="text-base shrink-0" />
                              <span>{t("promotedEvent")}</span>
                            </div>
                          )}
                          {row.relegated && (
                            <div className="flex items-center gap-2 text-label font-semibold text-error">
                              <AppIcon name="south" className="text-base shrink-0" />
                              <span>{t("relegatedEvent")}</span>
                            </div>
                          )}
                        </div>

                        {/* Right status chips */}
                        <div className="flex shrink-0 items-center gap-2">
                          {row.promoted && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary/15 px-2.5 py-1 font-label text-kicker font-black text-primary">
                              <AppIcon name="north" className="text-xs" />
                              {t("promoted")}
                            </span>
                          )}
                          {row.relegated && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-error/30 bg-error/15 px-2.5 py-1 font-label text-kicker font-black text-error">
                              <AppIcon name="south" className="text-xs" />
                              {t("relegated")}
                            </span>
                          )}
                          {!row.promoted && !row.relegated && (
                            <span className="inline-flex items-center rounded-full border border-white/[0.08] bg-white/[0.04] px-2.5 py-1 font-label text-kicker font-semibold text-on-surface-variant">
                              {t("stayed")}
                            </span>
                          )}
                          <span
                            className={clsx(
                              "min-w-[44px] rounded-xl px-2.5 py-1 text-center font-headline text-title font-black tabular-nums",
                              isChampion
                                ? "border border-signal-gold/35 bg-signal-gold/15 text-signal-gold"
                                : "border border-white/[0.08] bg-surface-container-high/70 text-on-surface",
                            )}
                          >
                            #{row.finalPosition}
                          </span>
                        </div>
                      </div>
                    </GlassPanel>
                  </li>
                );
              })}

              {/* Founding / Manager Appointment Milestone at bottom */}
              {(foundedText || managerSinceText) && (
                <li className="relative">
                  <span
                    aria-hidden
                    className="absolute -left-6 top-5 h-3 w-3 -translate-x-1/2 rounded-full border-2 border-primary/60 bg-surface sm:-left-8 sm:h-3.5 sm:w-3.5"
                  />
                  <GlassPanel className="border border-white/[0.06] sm:p-5">
                    <FoundingMilestone
                      managerName={team.manager?.name ?? null}
                      managerId={team.manager?.id ?? null}
                      managerSinceText={managerSinceText}
                      foundedText={foundedText}
                      locale={locale}
                    />
                  </GlassPanel>
                </li>
              )}
            </ol>
          </div>
        )}
      </section>
    </div>
  );
}

function FoundingMilestone({
  managerName,
  managerId,
  managerSinceText,
  foundedText,
  locale,
}: {
  managerName: string | null;
  managerId: number | string | null;
  managerSinceText: string | null;
  foundedText: string | null;
  locale: string;
}) {
  const t = useTranslations("team_profile.history");
  const dateDisplay = managerSinceText ?? foundedText;

  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-2.5 text-body text-on-surface">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-primary/20 bg-primary/10 text-primary">
          <AppIcon name="shield" className="text-base" />
        </span>
        <div>
          {managerName && managerId && managerSinceText ? (
            <span>
              {t("managerAppointedPrefix")}{" "}
              <Link
                href={`/${locale}/managers/${managerId}`}
                className="font-bold text-primary hover:underline"
              >
                {managerName}
              </Link>{" "}
              {t("managerAppointedSuffix")}
            </span>
          ) : (
            <span>{t("clubFoundedEvent")}</span>
          )}
        </div>
      </div>

      {dateDisplay && (
        <span className="inline-flex items-center gap-1 font-mono text-kicker tabular-nums text-on-surface-variant">
          <AppIcon name="event" className="text-xs text-outline" />
          {dateDisplay}
        </span>
      )}
    </div>
  );
}
