"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import clsx from "clsx";
import { AppIcon } from "@/components/icons/AppIcon";
import { FixtureTicket } from "@/components/match/FixtureTicket";
import MatchTypeBadge from "@/components/match/MatchTypeBadge";
import { useOwnTeamAccess } from "@/components/OwnTeamOnlyNotice";
import { AcademyFoundPanel } from "@/components/academy/AcademyFound";
import { AcademyInvitePanel } from "@/components/academy/AcademyInvitePanel";
import { AcademyLoading, Toast } from "@/components/academy/AcademyUi";
import { GlassPanel } from "@/components/ui/GlassPanel";
import { KickerLabel } from "@/components/ui/KickerLabel";
import { useAuth } from "@/contexts/AuthContext";
import { useGameStore } from "@/stores/gameStore";
import {
  api,
  type AcademyFixturesState,
  type AcademyPublicView,
  type AcademyUpcomingMatch,
  type Match,
  type MatchStatus,
} from "@/lib/api";

function buildTicketMatch(
  upcoming: AcademyUpcomingMatch,
  fallbackKickoffIso: string | null,
  fallbackTeam: { id: number; name: string } | null,
  sparringLabel: string,
  now: number,
): Match {
  const kickoffIso = upcoming.scheduledAt ?? fallbackKickoffIso;
  return {
    id: upcoming.id,
    season: upcoming.season,
    week: upcoming.week,
    type: upcoming.type ?? "friendly",
    isYouth: true,
    youthKind: upcoming.kind,
    status: upcoming.status as MatchStatus,
    scheduledAt: kickoffIso ?? new Date(now).toISOString(),
    tacticsLocked: upcoming.tacticsLocked,
    leagueId: 0,
    venue: null,
    homeTeamId:
      upcoming.homeTeamId ??
      (upcoming.isHome ? (fallbackTeam?.id ?? 0) : (upcoming.opponent?.id ?? 0)),
    awayTeamId:
      upcoming.awayTeamId ??
      (upcoming.isHome ? (upcoming.opponent?.id ?? 0) : (fallbackTeam?.id ?? 0)),
    homeTeam: {
      id:
        upcoming.homeTeam?.id ??
        upcoming.homeTeamId ??
        (upcoming.isHome ? (fallbackTeam?.id ?? 0) : (upcoming.opponent?.id ?? 0)),
      name:
        upcoming.homeTeam?.name ??
        (upcoming.isHome
          ? (fallbackTeam?.name ?? "")
          : (upcoming.opponent?.name ?? sparringLabel)),
      logo: null,
    },
    awayTeam: {
      id:
        upcoming.awayTeam?.id ??
        upcoming.awayTeamId ??
        (upcoming.isHome ? (upcoming.opponent?.id ?? 0) : (fallbackTeam?.id ?? 0)),
      name:
        upcoming.awayTeam?.name ??
        (upcoming.isHome
          ? (upcoming.opponent?.name ?? sparringLabel)
          : (fallbackTeam?.name ?? "")),
      logo: null,
    },
    homeScore: upcoming.homeScore,
    awayScore: upcoming.awayScore,
  };
}

function AcademyMatchesContent() {
  const t = useTranslations("youth.academy");
  const tf = useTranslations("youth.academy.fixtures");
  const tm = useTranslations("matches");
  const locale = useLocale();
  const format = useFormatter();
  const searchParams = useSearchParams();
  const { team } = useAuth();
  const { viewTeamId } = useGameStore();
  const { isOwnTeam, authLoading } = useOwnTeamAccess();

  const urlTeamRaw = searchParams.get("team");
  const urlTeamId =
    urlTeamRaw && /^\d+$/.test(urlTeamRaw) ? Number(urlTeamRaw) : null;
  const viewedTeamId = !isOwnTeam ? (urlTeamId ?? viewTeamId ?? null) : null;

  const [state, setState] = useState<AcademyFixturesState | null>(null);
  const [publicView, setPublicView] = useState<AcademyPublicView | null>(null);
  const [founded, setFounded] = useState(true);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  const refresh = useCallback(async () => {
    const ov = await api.academy.overview();
    if (!ov.academy) {
      setFounded(false);
      return;
    }
    setFounded(true);
    setState(await api.academy.fixtures());
  }, []);

  useEffect(() => {
    if (authLoading) return;
    let cancelled = false;
    setLoading(true);

    if (isOwnTeam) {
      api.academy
        .overview()
        .then(async (ov) => {
          if (cancelled) return;
          if (!ov.academy) {
            setFounded(false);
            return;
          }
          setFounded(true);
          const fixtures = await api.academy.fixtures();
          if (!cancelled) {
            setPublicView(null);
            setState(fixtures);
          }
        })
        .catch((err: unknown) => {
          if (!cancelled) {
            setToast({
              kind: "error",
              text: err instanceof Error ? err.message : t("errors.load"),
            });
          }
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    } else if (viewedTeamId) {
      api.academy
        .publicViewByTeam(viewedTeamId)
        .then((res) => {
          if (!cancelled) {
            setState(null);
            setPublicView(res);
          }
        })
        .catch((err: unknown) => {
          if (!cancelled) {
            setPublicView({ academy: null });
            setToast({
              kind: "error",
              text: err instanceof Error ? err.message : t("errors.load"),
            });
          }
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    } else {
      setLoading(false);
    }

    return () => {
      cancelled = true;
    };
  }, [isOwnTeam, authLoading, viewedTeamId, t]);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(id);
  }, [toast]);

  const run = async (fn: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    try {
      await fn();
      await refresh();
      if (done) setToast({ kind: "success", text: done });
    } catch (err: unknown) {
      setToast({
        kind: "error",
        text: err instanceof Error ? err.message : t("errors.action"),
      });
    } finally {
      setBusy(false);
    }
  };

  if (loading || authLoading) {
    return <MatchesSkeleton />;
  }

  // Read-only view mode for another club's academy matches
  if (!isOwnTeam) {
    if (!publicView?.academy) {
      return (
        <div className="mx-auto w-full max-w-[720px] p-4 md:p-6">
          <GlassPanel>
            <div className="flex flex-col items-center gap-3 px-6 py-14 text-center">
              <AppIcon name="school" className="text-4xl text-outline" />
              <p className="font-headline text-title font-black text-on-surface">
                {t("public.notFound")}
              </p>
              <p className="max-w-[36ch] text-label text-on-surface-variant">
                {t("public.notFoundHint")}
              </p>
            </div>
          </GlassPanel>
        </div>
      );
    }

    const viewedTeam = publicView.team
      ? { id: publicView.team.id, name: publicView.team.name }
      : viewedTeamId
        ? { id: viewedTeamId, name: "" }
        : null;
    const pubUpcoming = publicView.upcoming ?? null;
    const pubTicketMatch = pubUpcoming
      ? buildTicketMatch(pubUpcoming, null, viewedTeam, tf("sparring"), now)
      : null;
    const pubRecent = publicView.recent ?? [];

    return (
      <div className="mx-auto w-full max-w-[1040px] p-4 md:p-6 lg:p-8">
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_300px] xl:grid-cols-[minmax(0,1fr)_320px]">
          <div className="min-w-0 space-y-6">
            {/* Upcoming Fixtures */}
            <section className="flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2 px-1">
                <h2 className="font-headline text-sm font-bold text-on-surface flex items-center gap-2">
                  <AppIcon name="event" className="text-base text-primary" />
                  {tm("sections.upcomingFixtures")}
                  <span className="font-label text-[10px] font-black tracking-widest text-on-surface-variant/60">
                    {pubTicketMatch ? 1 : 0}
                  </span>
                </h2>
              </div>

              {pubTicketMatch && pubUpcoming ? (
                <div className="space-y-2">
                  <FixtureTicket
                    match={pubTicketMatch}
                    isHome={pubUpcoming.isHome}
                    locale={locale}
                    now={now}
                    showTactics={false}
                  />
                </div>
              ) : (
                <div className="glass-panel rounded-2xl p-8 text-center">
                  <AppIcon
                    name="event_busy"
                    className="mx-auto mb-2 block text-4xl text-on-surface-variant/30"
                  />
                  <p className="text-sm text-on-surface-variant">
                    {tm("empty.noUpcoming")}
                  </p>
                </div>
              )}
            </section>

            {/* Recent Results */}
            <section className="flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2 px-1">
                <h2 className="font-headline text-sm font-bold text-on-surface flex items-center gap-2">
                  <AppIcon name="history" className="text-base text-primary" />
                  {tm("sections.recentResults")}
                  <span className="font-label text-[10px] font-black tracking-widest text-on-surface-variant/60">
                    {pubRecent.length}
                  </span>
                </h2>
              </div>

              {pubRecent.length === 0 ? (
                <div className="glass-panel rounded-2xl p-8 text-center">
                  <AppIcon
                    name="history"
                    className="mx-auto mb-2 block text-4xl text-on-surface-variant/30"
                  />
                  <p className="text-sm text-on-surface-variant">{tf("noRecent")}</p>
                </div>
              ) : (
                <div className="space-y-2">
                  {pubRecent.map((row) => {
                    const result =
                      row.homeScore > row.awayScore
                        ? "W"
                        : row.homeScore === row.awayScore
                          ? "D"
                          : "L";
                    const homeName =
                      row.homeTeam?.name ??
                      (row.isHome === false
                        ? (row.opponent?.name ?? tf("sparring"))
                        : (viewedTeam?.name ?? ""));
                    const awayName =
                      row.awayTeam?.name ??
                      (row.isHome === false
                        ? (viewedTeam?.name ?? "")
                        : (row.opponent?.name ?? tf("sparring")));
                    const displayHomeScore = row.rawHomeScore ?? row.homeScore;
                    const displayAwayScore = row.rawAwayScore ?? row.awayScore;
                    const dateLabel = row.scheduledAt
                      ? format.dateTime(new Date(row.scheduledAt), {
                          weekday: "short",
                          month: "short",
                          day: "numeric",
                        })
                      : null;

                    return (
                      <Link
                        key={row.id}
                        href={`/${locale}/matches/${row.id}?youth=1`}
                        className="group flex items-center gap-3 p-3 glass-panel rounded-2xl hover:border-white/15 hover:shadow-[0_0_20px_rgba(0,228,121,0.12)] transition-all"
                      >
                        <div
                          className={clsx(
                            "w-10 h-10 rounded-xl flex items-center justify-center font-headline font-black text-xs border shrink-0",
                            result === "W" &&
                              "bg-primary text-on-primary border-primary shadow-[0_0_14px_rgba(0,228,121,0.45)]",
                            result === "D" &&
                              "bg-white/5 text-on-surface-variant border-white/10",
                            result === "L" &&
                              "bg-error/10 text-error border-error/30",
                          )}
                        >
                          {result === "W"
                            ? tf("resultW")
                            : result === "D"
                              ? tf("resultD")
                              : tf("resultL")}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 text-[10px] font-label uppercase tracking-widest text-on-surface-variant mb-0.5">
                            <MatchTypeBadge type="youth" />
                            {dateLabel ? (
                              <>
                                <span>{dateLabel}</span>
                                <span className="text-on-surface-variant/40">•</span>
                              </>
                            ) : null}
                            <span className="whitespace-nowrap">
                              {t("overview.week", {
                                season: row.season,
                                week: row.week,
                              })}
                            </span>
                          </div>
                          <div className="font-headline text-sm font-bold text-on-surface truncate">
                            {homeName} - {awayName}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <p
                            className={clsx(
                              "font-headline text-lg font-black tabular-nums",
                              result === "W" && "text-primary",
                              result === "L" && "text-error",
                              result === "D" && "text-on-surface",
                            )}
                          >
                            {displayHomeScore} - {displayAwayScore}
                          </p>
                          <AppIcon
                            name="chevron_right"
                            className="text-on-surface-variant/40 text-base group-hover:text-primary group-hover:translate-x-0.5 transition-all"
                          />
                        </div>
                      </Link>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          <aside className="space-y-4 lg:sticky lg:top-22">
            {viewedTeam && (
              <AcademyInvitePanel targetTeamId={viewedTeam.id} locale={locale} />
            )}
          </aside>
        </div>
      </div>
    );
  }

  if (!founded) {
    return <AcademyFoundPanel onFounded={refresh} />;
  }

  const played = Boolean(
    state?.recent.some(
      (row) => row.season === state.season && row.week === state.week,
    ),
  );
  const upcomingMatch = !played ? (state?.upcoming ?? null) : null;
  const scheduledRequest =
    !played &&
    state?.request &&
    (state.request.status === "accepted" || state.request.status === "matched")
      ? state.request
      : null;
  const scheduledOpponent =
    upcomingMatch?.opponent ??
    (scheduledRequest
      ? scheduledRequest.fromTeamId === team?.id
        ? scheduledRequest.toTeam ?? null
        : scheduledRequest.fromTeam ?? null
      : null);
  const hasScheduledMatch = Boolean(upcomingMatch || scheduledRequest);
  const isLiveMatch = upcomingMatch?.status === "in_progress";
  const kickoffIso = upcomingMatch?.scheduledAt ?? state?.nextKickoffAt ?? null;
  const kickoffLabel = kickoffIso
    ? format.dateTime(new Date(kickoffIso), {
        weekday: "short",
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : null;

  const upcomingTicketMatch: Match | null = upcomingMatch
    ? buildTicketMatch(
        upcomingMatch,
        state?.nextKickoffAt ?? null,
        team ? { id: team.id, name: team.name } : null,
        tf("sparring"),
        now,
      )
    : null;

  const openRequest =
    !played && !hasScheduledMatch && state?.request && state.request.status === "open"
      ? state.request
      : null;
  const incoming = state?.incoming ?? [];
  const weekRows = state?.recent ?? [];

  return (
    <div className="mx-auto w-full max-w-[1040px] p-4 md:p-6 lg:p-8">
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_300px] xl:grid-cols-[minmax(0,1fr)_320px]">
        {/* Main Column — Upcoming Fixtures & Recent Results (senior UI parity) */}
        <div className="min-w-0 space-y-6">
          {/* Upcoming Fixtures — stadium "departure board" */}
          <section className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2 px-1">
              <h2 className="font-headline text-sm font-bold text-on-surface flex items-center gap-2">
                <AppIcon name="event" className="text-base text-primary" />
                {tm("sections.upcomingFixtures")}
                <span className="font-label text-[10px] font-black tracking-widest text-on-surface-variant/60">
                  {upcomingTicketMatch ? 1 : 0}
                </span>
              </h2>
            </div>

            {upcomingTicketMatch ? (
              <div className="space-y-2">
                <FixtureTicket
                  match={upcomingTicketMatch}
                  isHome={upcomingMatch!.isHome}
                  locale={locale}
                  now={now}
                  showTactics
                />
              </div>
            ) : (
              <div className="glass-panel rounded-2xl p-8 text-center">
                <AppIcon
                  name="event_busy"
                  className="mx-auto mb-2 block text-4xl text-on-surface-variant/30"
                />
                <p className="text-sm text-on-surface-variant">
                  {tm("empty.noUpcoming")}
                </p>
              </div>
            )}
          </section>

          {/* Recent Results */}
          <section className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2 px-1">
              <h2 className="font-headline text-sm font-bold text-on-surface flex items-center gap-2">
                <AppIcon name="history" className="text-base text-primary" />
                {tm("sections.recentResults")}
                <span className="font-label text-[10px] font-black tracking-widest text-on-surface-variant/60">
                  {weekRows.length}
                </span>
              </h2>
            </div>

            {weekRows.length === 0 ? (
              <div className="glass-panel rounded-2xl p-8 text-center">
                <AppIcon
                  name="history"
                  className="mx-auto mb-2 block text-4xl text-on-surface-variant/30"
                />
                <p className="text-sm text-on-surface-variant">{tf("noRecent")}</p>
              </div>
            ) : (
              <div className="space-y-2">
                {weekRows.map((row) => {
                  const result =
                    row.homeScore > row.awayScore
                      ? "W"
                      : row.homeScore === row.awayScore
                        ? "D"
                        : "L";
                  const homeName =
                    row.homeTeam?.name ??
                    (row.isHome === false
                      ? (row.opponent?.name ?? tf("sparring"))
                      : (team?.name ?? ""));
                  const awayName =
                    row.awayTeam?.name ??
                    (row.isHome === false
                      ? (team?.name ?? "")
                      : (row.opponent?.name ?? tf("sparring")));
                  const displayHomeScore = row.rawHomeScore ?? row.homeScore;
                  const displayAwayScore = row.rawAwayScore ?? row.awayScore;
                  const dateLabel = row.scheduledAt
                    ? format.dateTime(new Date(row.scheduledAt), {
                        weekday: "short",
                        month: "short",
                        day: "numeric",
                      })
                    : null;

                  return (
                    <Link
                      key={row.id}
                      href={`/${locale}/matches/${row.id}?youth=1`}
                      className="group flex items-center gap-3 p-3 glass-panel rounded-2xl hover:border-white/15 hover:shadow-[0_0_20px_rgba(0,228,121,0.12)] transition-all"
                    >
                      {/* Result indicator — glowing chip */}
                      <div
                        className={clsx(
                          "w-10 h-10 rounded-xl flex items-center justify-center font-headline font-black text-xs border shrink-0",
                          result === "W" &&
                            "bg-primary text-on-primary border-primary shadow-[0_0_14px_rgba(0,228,121,0.45)]",
                          result === "D" &&
                            "bg-white/5 text-on-surface-variant border-white/10",
                          result === "L" &&
                            "bg-error/10 text-error border-error/30",
                        )}
                      >
                        {result === "W"
                          ? tf("resultW")
                          : result === "D"
                            ? tf("resultD")
                            : tf("resultL")}
                      </div>

                      {/* Middle: youth badge + date/week + home - away */}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 text-[10px] font-label uppercase tracking-widest text-on-surface-variant mb-0.5">
                          <MatchTypeBadge type="youth" />
                          {dateLabel ? (
                            <>
                              <span>{dateLabel}</span>
                              <span className="text-on-surface-variant/40">•</span>
                            </>
                          ) : null}
                          <span className="whitespace-nowrap">
                            {t("overview.week", {
                              season: row.season,
                              week: row.week,
                            })}
                          </span>
                        </div>
                        <div className="font-headline text-sm font-bold text-on-surface truncate">
                          {homeName} - {awayName}
                        </div>
                      </div>

                      {/* Right: score in home-away order + chevron */}
                      <div className="text-right shrink-0">
                        <p
                          className={clsx(
                            "font-headline text-lg font-black tabular-nums",
                            result === "W" && "text-primary",
                            result === "L" && "text-error",
                            result === "D" && "text-on-surface",
                          )}
                        >
                          {displayHomeScore} - {displayAwayScore}
                        </p>
                        <AppIcon
                          name="chevron_right"
                          className="text-on-surface-variant/40 text-base group-hover:text-primary group-hover:translate-x-0.5 transition-all"
                        />
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* Right Sidebar — Pool Matchmaking + Incoming Invites */}
        <aside className="space-y-4 lg:sticky lg:top-22">
          {/* This Week / Join Pool */}
          <GlassPanel className="relative overflow-hidden !p-0 border border-white/[0.06]">
            <div
              aria-hidden
              className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-primary/45 to-transparent"
            />

            <div className="px-5 py-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <AppIcon name="groups" className="text-base text-primary/80" />
                  <KickerLabel>{tf("pool")}</KickerLabel>
                </div>
                {state && (
                  <span className="rounded bg-white/[0.05] px-1.5 py-0.5 font-mono text-kicker font-bold tabular-nums text-on-surface-variant">
                    {t("overview.week", {
                      season: state.season,
                      week: state.week,
                    })}
                  </span>
                )}
              </div>

              {played ? (
                <div className="mt-3 flex items-start gap-2.5 rounded-xl border border-primary/20 bg-primary/[0.06] px-3 py-2.5">
                  <AppIcon
                    name="check_circle"
                    className="mt-0.5 shrink-0 text-base text-primary"
                  />
                  <div>
                    <p className="font-headline text-label font-bold text-on-surface">
                      {tf("alreadyPlayed")}
                    </p>
                    <p className="mt-0.5 text-kicker text-on-surface-variant">
                      {tf("nextWeekHint")}
                    </p>
                  </div>
                </div>
              ) : hasScheduledMatch ? (
                <div className="mt-3 flex items-start gap-2.5 rounded-xl border border-primary/25 bg-primary/[0.08] px-3 py-2.5">
                  <AppIcon
                    name={isLiveMatch ? "sports_soccer" : "calendar_month"}
                    className="mt-0.5 shrink-0 text-base text-primary"
                  />
                  <div className="min-w-0">
                    <p className="font-headline text-label font-bold text-on-surface">
                      {isLiveMatch ? tf("liveNow") : tf("scheduled")}
                    </p>
                    {scheduledOpponent && (
                      <Link
                        href={`/${locale}/teams/${scheduledOpponent.id}`}
                        className="mt-0.5 block truncate text-kicker font-semibold text-primary hover:underline"
                      >
                        {tf("scheduledOpponent", { team: scheduledOpponent.name })}
                      </Link>
                    )}
                    <p className="mt-0.5 text-kicker text-on-surface-variant">
                      {kickoffLabel
                        ? tf("kickoffAt", { time: kickoffLabel })
                        : tf("scheduledHint")}
                    </p>
                  </div>
                </div>
              ) : openRequest ? (
                <div className="mt-3 space-y-3">
                  <div className="flex items-start gap-2.5 rounded-xl border border-signal-amber/25 bg-signal-amber/[0.08] px-3 py-2.5">
                    <AppIcon
                      name={openRequest.kind === "pool" ? "groups" : "mail"}
                      className="mt-0.5 shrink-0 text-base text-signal-amber"
                    />
                    <div>
                      <p className="font-headline text-label font-bold text-signal-amber">
                        {openRequest.kind === "pool"
                          ? tf("inPool")
                          : tf("waiting")}
                      </p>
                      <p className="mt-0.5 text-kicker text-on-surface-variant">
                        {openRequest.kind === "pool"
                          ? tf("poolHint")
                          : openRequest.toTeam?.name
                            ? tf("waitingTarget", { team: openRequest.toTeam.name })
                            : tf("inviteWaitingHint")}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void run(() => api.academy.cancelFixture(openRequest.id))
                    }
                    className="w-full rounded-xl border border-white/10 px-3 py-2 font-label text-label font-bold text-on-surface-variant transition-colors hover:border-error/40 hover:text-error disabled:opacity-40"
                  >
                    {tf("cancel")}
                  </button>
                </div>
              ) : (
                <div className="mt-3 space-y-3">
                  <p className="text-label leading-relaxed text-on-surface-variant">
                    {tf("poolHint")}
                  </p>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void run(() => api.academy.requestFixture("pool"))
                    }
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-primary px-4 py-2.5 font-label text-label font-black text-on-primary transition-all duration-quick hover:bg-primary/90 active:scale-[0.98] disabled:opacity-40"
                  >
                    <AppIcon name="groups" className="text-sm" />
                    <span>{tf("joinPool")}</span>
                  </button>
                  <p className="text-kicker leading-relaxed text-outline">
                    {tf("inviteFromOverviewHint")}
                  </p>
                </div>
              )}
            </div>
          </GlassPanel>

          {/* Incoming Invites */}
          <GlassPanel className="overflow-hidden !p-0 border border-white/[0.06]">
            <div className="flex items-center justify-between gap-2 border-b border-white/[0.05] px-5 py-3">
              <div className="flex items-center gap-2">
                <AppIcon name="mail" className="text-base text-primary/80" />
                <KickerLabel>{tf("incoming")}</KickerLabel>
              </div>
              {incoming.length > 0 && (
                <span className="rounded-full border border-signal-amber/25 bg-signal-amber/10 px-2 py-0.5 font-mono text-kicker font-bold tabular-nums text-signal-amber">
                  {incoming.length}
                </span>
              )}
            </div>

            {incoming.length === 0 ? (
              <div className="flex items-center gap-2.5 px-5 py-3.5 text-label text-on-surface-variant/75">
                <AppIcon name="inbox" className="text-base text-outline" />
                <span>{tf("noIncoming")}</span>
              </div>
            ) : (
              <ul className="divide-y divide-white/[0.05]">
                {incoming.map((row) => (
                  <li key={row.id} className="space-y-2.5 px-5 py-3">
                    <Link
                      href={`/${locale}/teams/${row.fromTeamId}`}
                      className="flex items-center gap-2 text-label text-on-surface transition-colors hover:text-primary"
                    >
                      <AppIcon
                        name="mail"
                        className="shrink-0 text-sm text-signal-amber"
                      />
                      <span className="truncate font-headline font-semibold">
                        {row.fromTeam?.name
                          ? tf("incomingRowFrom", { team: row.fromTeam.name })
                          : tf("incomingRow")}
                      </span>
                    </Link>
                    {!played && !hasScheduledMatch && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void run(
                              () => api.academy.acceptFixture(row.id),
                              t("accepted"),
                            )
                          }
                          className="flex-1 rounded-lg bg-primary px-3 py-1.5 font-label text-kicker font-black text-on-primary transition-opacity hover:opacity-90 disabled:opacity-40"
                        >
                          {t("accept")}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void run(() => api.academy.declineFixture(row.id))
                          }
                          className="flex-1 rounded-lg border border-white/10 px-3 py-1.5 font-label text-kicker font-bold text-on-surface-variant transition-colors hover:border-error/40 hover:text-error disabled:opacity-40"
                        >
                          {t("decline")}
                        </button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </GlassPanel>
        </aside>
      </div>

      {toast ? <Toast kind={toast.kind} text={toast.text} /> : null}
    </div>
  );
}

function MatchesSkeleton() {
  return (
    <div className="mx-auto w-full max-w-[1040px] p-4 md:p-6 lg:p-8">
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_300px] xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-6">
          <div className="space-y-3">
            <div className="h-5 w-32 animate-pulse rounded bg-surface-container" />
            <div className="h-20 animate-pulse rounded-2xl bg-surface-container" />
          </div>
          <div className="space-y-3">
            <div className="h-5 w-32 animate-pulse rounded bg-surface-container" />
            <div className="h-16 animate-pulse rounded-2xl bg-surface-container" />
            <div className="h-16 animate-pulse rounded-2xl bg-surface-container" />
          </div>
        </div>
        <aside className="space-y-4">
          <div className="glass-panel h-36 animate-pulse rounded-2xl border border-white/[0.05]" />
          <div className="glass-panel h-24 animate-pulse rounded-2xl border border-white/[0.05]" />
        </aside>
      </div>
    </div>
  );
}

export default function AcademyMatchesPage() {
  return (
    <Suspense fallback={<AcademyLoading />}>
      <AcademyMatchesContent />
    </Suspense>
  );
}
