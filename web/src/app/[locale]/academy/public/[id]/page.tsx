"use client";

import clsx from "clsx";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { AppIcon } from "@/components/icons/AppIcon";
import { FixtureTicket } from "@/components/match/FixtureTicket";
import {
  api,
  type AcademyPublicView,
  type Match,
  type MatchStatus,
  type TeamSummary,
} from "@/lib/api";
import { useGameStore } from "@/stores/gameStore";
import { AcademyProfileSection } from "@/components/academy/AcademyProfileSection";
import { AcademyInvitePanel } from "@/components/academy/AcademyInvitePanel";
import { SectionTitle } from "@/components/academy/AcademyUi";
import { GlassPanel } from "@/components/ui/GlassPanel";
import { displayPlayerName, playerInitials } from "@/lib/player-name";

/**
 * Another club's academy overview (`/academy/public/[id]`).
 * Uses the same two-column + right-sidebar proportions as the Senior Club page,
 * placing direct youth-match invitation controls in the right sidebar while
 * strictly omitting private data (observation points, skills, ceilings, fog).
 */
export default function AcademyPublicPage() {
  const t = useTranslations("youth.academy");
  const tm = useTranslations("matches");
  const tCommon = useTranslations("common");
  const locale = useLocale();
  const params = useParams<{ id: string }>();
  const id = params?.id ?? "";
  const [data, setData] = useState<AcademyPublicView | null>(null);
  const [teamSummary, setTeamSummary] = useState<TeamSummary | null>(null);
  const [failed, setFailed] = useState(false);
  const [now] = useState(() => Date.now());
  const myTeamId = useGameStore((s) => s.teamId);
  const setViewTeam = useGameStore((s) => s.setViewTeam);

  useEffect(() => {
    const ownerTeamId = data?.team?.id;
    if (!ownerTeamId || !myTeamId) return;
    const next = ownerTeamId === myTeamId ? null : ownerTeamId;
    if (useGameStore.getState().viewTeamId !== next) setViewTeam(next);
  }, [data?.team?.id, myTeamId, setViewTeam]);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    api.academy
      .publicView(id)
      .then(async (res) => {
        if (cancelled) return;
        setFailed(false);
        setData(res);
        if (res.team?.id) {
          const summary = await api.teams.getSummary(res.team.id).catch(() => null);
          if (!cancelled) setTeamSummary(summary);
        }
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  if (failed || (data && !data.academy)) {
    return (
      <div className="mx-auto w-full max-w-[720px] p-4 md:p-6">
        <GlassPanel>
          <div className="flex flex-col items-center gap-3 px-6 py-14 text-center">
            <AppIcon name="school" className="text-4xl text-outline" />
            <p className="font-headline text-title font-black text-on-surface">{t("public.notFound")}</p>
            <p className="max-w-[36ch] text-label text-on-surface-variant">{t("public.notFoundHint")}</p>
          </div>
        </GlassPanel>
      </div>
    );
  }

  if (!data?.academy) {
    return (
      <div className="mx-auto w-full max-w-[1040px] p-4 md:p-6 lg:p-8">
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_300px] xl:grid-cols-[minmax(0,1fr)_320px]">
          <div className="space-y-6">
            <div className="h-32 animate-pulse rounded-2xl bg-surface-container-low" />
            <div className="h-28 animate-pulse rounded-2xl bg-surface-container-low" />
            <div className="h-64 animate-pulse rounded-2xl bg-surface-container-low" />
          </div>
          <aside className="space-y-5">
            <div className="h-36 animate-pulse rounded-2xl bg-surface-container-low" />
            <div className="h-56 animate-pulse rounded-2xl bg-surface-container-low" />
          </aside>
        </div>
      </div>
    );
  }

  const academy = data.academy;
  const roster = data.roster ?? [];
  const recent = data.recent ?? [];
  const upcoming = data.upcoming ?? null;
  const upcomingTicketMatch: Match | null = upcoming
    ? {
        id: upcoming.id,
        season: upcoming.season,
        week: upcoming.week,
        type: upcoming.type ?? "friendly",
        isYouth: true,
        youthKind: upcoming.kind,
        status: upcoming.status as MatchStatus,
        scheduledAt: upcoming.scheduledAt ?? new Date(now).toISOString(),
        tacticsLocked: upcoming.tacticsLocked,
        leagueId: 0,
        venue: null,
        homeTeamId:
          upcoming.homeTeamId ??
          (upcoming.isHome ? (data.team?.id ?? 0) : (upcoming.opponent?.id ?? 0)),
        awayTeamId:
          upcoming.awayTeamId ??
          (upcoming.isHome ? (upcoming.opponent?.id ?? 0) : (data.team?.id ?? 0)),
        homeTeam: {
          id:
            upcoming.homeTeam?.id ??
            upcoming.homeTeamId ??
            (upcoming.isHome ? (data.team?.id ?? 0) : (upcoming.opponent?.id ?? 0)),
          name:
            upcoming.homeTeam?.name ??
            (upcoming.isHome
              ? (data.team?.name ?? "")
              : (upcoming.opponent?.name ?? t("fixtures.sparring"))),
          logo: null,
        },
        awayTeam: {
          id:
            upcoming.awayTeam?.id ??
            upcoming.awayTeamId ??
            (upcoming.isHome ? (upcoming.opponent?.id ?? 0) : (data.team?.id ?? 0)),
          name:
            upcoming.awayTeam?.name ??
            (upcoming.isHome
              ? (upcoming.opponent?.name ?? t("fixtures.sparring"))
              : (data.team?.name ?? "")),
          logo: null,
        },
        homeScore: upcoming.homeScore,
        awayScore: upcoming.awayScore,
      }
    : null;

  const seniorTeam = teamSummary
    ? {
        id: teamSummary.id,
        name: teamSummary.name,
        logoUrl: teamSummary.logoUrl,
        country: teamSummary.country,
        province: teamSummary.province,
        jerseyColorPrimary: teamSummary.jerseyColorPrimary,
        jerseyColorSecondary: teamSummary.jerseyColorSecondary,
        jerseyColorTertiary: teamSummary.jerseyColorTertiary,
      }
    : data.team
      ? {
          id: data.team.id,
          name: data.team.name,
          logoUrl: data.team.logoUrl,
        }
      : null;

  const manager =
    teamSummary?.manager?.id && teamSummary.manager.name
      ? { id: teamSummary.manager.id, name: teamSummary.manager.name }
      : null;

  return (
    <div className="mx-auto w-full max-w-[1040px] p-4 md:p-6 lg:p-8">
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_300px] xl:grid-cols-[minmax(0,1fr)_320px]">
        {/* Main Column */}
        <div className="min-w-0 space-y-6">
          <AcademyProfileSection
            locale={locale}
            academy={{
              id: academy.id,
              name: academy.name,
              rating: academy.rating,
              foundedAt: academy.foundedAt,
            }}
            seniorTeam={seniorTeam}
            manager={manager}
            observation={null}
          />

          {upcomingTicketMatch && upcoming && (
            <section className="flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2 px-1">
                <h2 className="font-headline text-sm font-bold text-on-surface flex items-center gap-2">
                  <AppIcon name="event" className="text-base text-primary" />
                  {tm("sections.upcomingFixtures")}
                </h2>
                {seniorTeam && (
                  <Link
                    href={`/${locale}/academy/matches?team=${seniorTeam.id}`}
                    className="flex items-center gap-1 text-[10px] font-label font-black uppercase tracking-widest text-on-surface-variant hover:text-primary transition-colors"
                  >
                    {tm("sections.viewAllResults")}
                    <AppIcon name="chevron_right" className="text-base" />
                  </Link>
                )}
              </div>
              <FixtureTicket
                match={upcomingTicketMatch}
                isHome={upcoming.isHome}
                locale={locale}
                now={now}
                showTactics={false}
              />
            </section>
          )}

          <GlassPanel className="border border-white/[0.06]">
            <SectionTitle icon="groups" count={roster.length}>
              {t("roster")}
            </SectionTitle>
            {roster.length === 0 ? (
              <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-outline-variant/25 bg-surface-container-low/40 px-6 py-12 text-center">
                <AppIcon name="school" className="text-3xl text-on-surface-variant/30" />
                <p className="text-label text-on-surface-variant">{t("emptyRoster")}</p>
              </div>
            ) : (
              <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {roster.map((player) => (
                  <li
                    key={player.id}
                    className="flex items-center gap-3 rounded-xl bg-surface-container/60 px-3 py-2.5"
                  >
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-surface-container-high font-headline text-[13px] font-black text-on-surface-variant">
                      {playerInitials(player.name, player.latinName)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-headline text-body font-semibold text-on-surface">
                        {displayPlayerName(player, locale)}
                      </div>
                      <div className="mt-0.5 font-label text-kicker uppercase tracking-[0.08em] text-on-surface-variant/75">
                        {tCommon("ageFormat", { y: player.age, d: player.ageDays })}
                      </div>
                    </div>
                    <span className="shrink-0 rounded-full border border-outline-variant/25 px-2 py-0.5 font-label text-kicker uppercase tracking-[0.12em] text-on-surface-variant">
                      {player.position ?? "—"}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-4 flex items-center gap-1.5 border-t border-white/5 pt-3 text-[11px] text-outline">
              <AppIcon name="visibility" className="text-[13px]" />
              {t("public.fogNote")}
            </p>
          </GlassPanel>
        </div>

        {/* Right Sidebar: Direct Invite + Recent Matches */}
        <aside className="space-y-5 lg:sticky lg:top-22">
          {seniorTeam && (
            <AcademyInvitePanel targetTeamId={seniorTeam.id} locale={locale} />
          )}

          <GlassPanel className="border border-white/[0.06]">
            <div className="flex items-center justify-between gap-2">
              <SectionTitle icon="history" count={recent.length}>
                {t("fixtures.recent")}
              </SectionTitle>
              {seniorTeam && (
                <Link
                  href={`/${locale}/academy/matches?team=${seniorTeam.id}`}
                  className="mb-3 flex items-center gap-0.5 text-[10px] font-label font-black uppercase tracking-widest text-on-surface-variant hover:text-primary transition-colors"
                >
                  {tm("sections.viewAllResults")}
                  <AppIcon name="chevron_right" className="text-sm" />
                </Link>
              )}
            </div>
            {recent.length === 0 ? (
              <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-outline-variant/25 bg-surface-container-low/40 px-6 py-10 text-center">
                <AppIcon name="history" className="text-3xl text-on-surface-variant/30" />
                <p className="text-label text-on-surface-variant">{t("fixtures.noRecent")}</p>
              </div>
            ) : (
              <ul className="space-y-2">
                {recent.map((row) => {
                  const result =
                    row.homeScore > row.awayScore
                      ? "W"
                      : row.homeScore === row.awayScore
                        ? "D"
                        : "L";
                  return (
                    <li key={row.id}>
                      <Link
                        href={`/${locale}/matches/${row.id}?youth=1`}
                        className="group flex items-center gap-3 rounded-xl border border-transparent bg-surface-container/60 p-2.5 transition-all hover:border-white/15 hover:bg-surface-container-high/70"
                      >
                        <span
                          className={clsx(
                            "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border font-headline text-xs font-black",
                            result === "W" && "border-primary bg-primary text-on-primary",
                            result === "D" && "border-white/10 bg-white/5 text-on-surface-variant",
                            result === "L" && "border-error/30 bg-error/10 text-error",
                          )}
                        >
                          {result === "W"
                            ? t("fixtures.resultW")
                            : result === "D"
                              ? t("fixtures.resultD")
                              : t("fixtures.resultL")}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="font-label text-[10px] uppercase tracking-widest text-on-surface-variant">
                            {t("overview.week", { season: row.season, week: row.week })}
                          </div>
                          <div className="truncate font-headline text-sm font-bold text-on-surface">
                            {row.opponent?.name ?? t("fixtures.sparring")}
                          </div>
                        </div>
                        <span
                          className={clsx(
                            "shrink-0 font-headline text-base font-black tabular-nums",
                            result === "W" && "text-primary",
                            result === "L" && "text-error",
                            result === "D" && "text-on-surface",
                          )}
                        >
                          {row.homeScore} - {row.awayScore}
                        </span>
                        <AppIcon
                          name="chevron_right"
                          className="shrink-0 text-sm text-on-surface-variant/40 group-hover:text-primary transition-colors"
                        />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </GlassPanel>
        </aside>
      </div>
    </div>
  );
}
