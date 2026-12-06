"use client";

import { AppIcon, type MaterialIconName } from "@/components/icons/AppIcon";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useEffect, useState, Suspense } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { useAuth } from "@/contexts/AuthContext";
import { api, MATCH_STATUS, type Announcement, type Standing, type Match, type Notification, type Team, type Fan } from "@/lib/api";
import { useGameStore } from "@/stores/gameStore";
import { clubHref, isViewingOwnTeam } from "@/lib/team-view";
import {
  getFanEmotionTier,
  FAN_EMOTION_TIER_NAMES,
  FAN_EMOTION_TIER_ICON,
  FAN_EMOTION_TIER_ACCENT,
} from "@/lib/fan-constants";
import { getMoraleTierInfo } from "@/lib/morale";
import DashboardSkeleton from "@/components/dashboard/DashboardSkeleton";
import { getNextMatchTacticsState } from "@/components/dashboard/next-match-tactics";
import { TeamCrest } from "@/components/match/TeamCrest";
import { NotificationRow } from "@/components/notifications/NotificationRow";
import { FormChipStrip } from "@/components/match/FormChipStrip";
import { AnnouncementCard } from "@/components/announcements/AnnouncementCard";

/**
 * The dashboard panel is a summary, not a feed: it shows the freshest few and
 * hands the rest to `/notifications`. Showing everything here was what made
 * the panel a 20-row wall of 16-day-old scorelines.
 */
const DASHBOARD_NOTIFICATION_LIMIT = 5;

function DashboardPageContent() {
  const t = useTranslations();
  const tn = useTranslations("notification");
  const ta = useTranslations("announcements");
  const params = useParams();
  const searchParams = useSearchParams();
  const { user, team, isLoading: authLoading } = useAuth();
  const { viewTeamId, setViewTeam, clearViewTeam, teamId } = useGameStore();

  // The URL owns "whose dashboard is this". This used to run once on mount
  // with a captured `viewTeamId`, so a navigation that only changed the query
  // (?team=A -> ?team=B, or browser back/forward) left the store pointing at
  // the previous club and the page looked frozen.
  const urlTeamIdRaw = searchParams.get("team");
  const urlTeamId = urlTeamIdRaw ? Number(urlTeamIdRaw) : null;
  useEffect(() => {
    if (urlTeamId && Number.isFinite(urlTeamId) && urlTeamId !== useGameStore.getState().viewTeamId) {
      setViewTeam(urlTeamId);
    }
  }, [urlTeamId, setViewTeam]);

  const ownTeamId = team?.id || teamId || null;
  const myTeam = isViewingOwnTeam({ viewTeamId, ownTeamId, authLoading });
  const isViewingMyTeam = myTeam;

  const [viewedTeam, setViewedTeam] = useState<Team | null>(null);
  /** The viewed club could not be loaded — distinct from "still loading". */
  const [viewedTeamFailed, setViewedTeamFailed] = useState(false);
  const [standings, setStandings] = useState<Standing[]>([]);
  const [upcomingMatch, setUpcomingMatch] = useState<Match | null>(null);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [teamNotifications, setTeamNotifications] = useState<Notification[]>([]);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [fanData, setFanData] = useState<Fan | null>(null);
  const [freshTeam, setFreshTeam] = useState<Team | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  // Fetch viewed team info when teamId changes.
  //
  // A failed fetch used to leave `viewedTeam` null with no way to tell the two
  // states apart, so the whole dashboard rendered empty and the click that got
  // you here looked like it had done nothing. Track the failure explicitly.
  useEffect(() => {
    if (myTeam) {
      setViewedTeam(null);
      setViewedTeamFailed(false);
      return;
    }
    if (!viewTeamId) return;

    let cancelled = false;
    setViewedTeamFailed(false);
    api.teams
      .getById(viewTeamId)
      .then((next) => {
        if (!cancelled) setViewedTeam(next);
      })
      .catch(() => {
        if (cancelled) return;
        setViewedTeam(null);
        setViewedTeamFailed(true);
      });

    return () => {
      cancelled = true;
    };
  }, [viewTeamId, myTeam]);

  // Use viewedTeam when viewing another team, otherwise use team from auth
  const resolvedViewedTeam =
    !myTeam && viewedTeam?.id === viewTeamId ? viewedTeam : null;
  const currentTeam = myTeam ? team : resolvedViewedTeam;

  // Inbox state lives here so the panel header can show "N 条未读" and offer
  // one-click read; rows report back through `onRead`.
  const markAllNotificationsRead = () => {
    if (unreadNotifications === 0) return;
    const now = Date.now();
    setTeamNotifications((prev) =>
      prev.map((n) => (n.readAt ? n : { ...n, readAt: now })),
    );
    setUnreadNotifications(0);
    window.dispatchEvent(new CustomEvent("goalxi:notification-read"));
    void api.notifications.markAllRead().catch(() => undefined);
  };

  const handleNotificationRead = (id: string) => {
    setTeamNotifications((prev) =>
      prev.map((n) =>
        n.id === id && !n.readAt ? { ...n, readAt: Date.now() } : n,
      ),
    );
    setUnreadNotifications((prev) => Math.max(0, prev - 1));
  };

  // Fetch dashboard data - depends on viewedTeam to re-run when team data is loaded
  useEffect(() => {
    if (!currentTeam?.leagueId) return;
    let cancelled = false;

    setIsLoading(true);

    Promise.all([
      api.leagues.getStandings(currentTeam.leagueId),
      api.matches.getByTeam(currentTeam.id, { status: MATCH_STATUS.SCHEDULED }),
      isViewingMyTeam
        ? api.notifications.getNotifications(1, 50).catch(() => ({ items: [] }))
        : Promise.resolve({ items: [] }),
      api.fans.getByTeam(currentTeam.id).catch(() => null),
      api.teams.getById(currentTeam.id).catch(() => null),
    ])
      .then(([standingsData, upcomingData, notificationsData, fan, teamDetail]) => {
        if (cancelled) return;
        setStandings(standingsData);
        // Sort by `scheduledAt` to find the actual next match. The
        // old `round ?? week*2` sort put every cup match (which
        // has `round=0..N-1` AND `week=0`) at the front of the
        // queue regardless of when it actually kicks off — so
        // the dashboard's "Next match" hero could show a cup
        // tie from two weeks ago while ignoring tomorrow's
        // league fixture. `scheduledAt` is the only field that
        // orders correctly across types.
        const sortedUpcoming = [...(upcomingData?.data || [])].sort(
          (a, b) =>
            new Date(a.scheduledAt).getTime() -
            new Date(b.scheduledAt).getTime(),
        );
        const upcoming = sortedUpcoming[0] || null;
        setUpcomingMatch(upcoming);
        // Set team notifications (personal notifications)
        setTeamNotifications(notificationsData?.items || []);
        setUnreadNotifications(
          (notificationsData as unknown as { meta?: { unreadCount?: number } })
            ?.meta?.unreadCount ?? 0,
        );
        // Fan record (raw — the card displays the exact count, no cap)
        setFanData(fan);
        setFreshTeam(teamDetail);
      })
      .catch((err) => {
        if (!cancelled) console.error(err);
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [currentTeam?.id, currentTeam?.leagueId, isViewingMyTeam, resolvedViewedTeam]);

  const userStanding = standings.find((s) => s.teamId === currentTeam?.id);
  const resolvedTeam =
    freshTeam && freshTeam.id === currentTeam?.id ? freshTeam : currentTeam;

  const locale = (params?.locale as string) ?? "en";

  // Announcements are staff posts, not team data — load them once per locale
  // instead of tying them to the viewed club.
  useEffect(() => {
    let cancelled = false;
    api.announcements
      .list(locale, 1, 3)
      .then((res) => {
        if (!cancelled) setAnnouncements(res.items);
      })
      .catch(() => {
        if (!cancelled) setAnnouncements([]);
      });
    return () => {
      cancelled = true;
    };
  }, [locale]);

  // Cup ties are the exception, not the rule — default to league when the list
  // endpoint omits `type`.
  const nextCompetition = upcomingMatch?.type ?? "league";
  const nextIsCup = nextCompetition !== "league";
  const nextIsHome = Boolean(
    upcomingMatch && currentTeam && upcomingMatch.homeTeamId === currentTeam.id,
  );
  const nextTacticsState = upcomingMatch
    ? getNextMatchTacticsState(upcomingMatch, currentTeam?.id)
    : null;

  // A skeleton is only honest while a fetch is genuinely in flight. The
  // dashboard effect bails out early when the team has no league, which
  // leaves `isLoading` parked on its initial `true` forever — so gating
  // on that flag alone would strand a league-less team (and a teamless
  // user mid-redirect) on a permanent skeleton. Gate on "a league exists,
  // therefore a fetch is running" instead.
  const awaitingLeague = Boolean(currentTeam?.leagueId);
  const showSkeleton = authLoading || (isLoading && awaitingLeague);

  const getOpponentName = (match: Match) => {
    if (!currentTeam) return "";
    return match.homeTeamId === currentTeam.id ? match.awayTeam?.name : match.homeTeam?.name;
  };

  /** The badge art of whoever we play next, whichever end of the fixture they are. */
  const upcomingOpponentId =
    upcomingMatch && currentTeam
      ? upcomingMatch.homeTeamId === currentTeam.id
        ? upcomingMatch.awayTeamId
        : upcomingMatch.homeTeamId
      : null;

  const upcomingOpponentLogo = upcomingMatch
    ? upcomingMatch.homeTeamId === currentTeam?.id
      ? upcomingMatch.awayTeam?.logo
      : upcomingMatch.homeTeam?.logo
    : null;

  /**
   * Kickoff as the manager expects to read it: local date + weekday + time.
   * The previous hard-coded `en-US` formatter printed "Sat 02:00 PM" inside a
   * Chinese UI, and dropped the date entirely.
   */
  const formatKickoff = (dateStr: string) => {
    const date = new Date(dateStr);
    const day = date.toLocaleDateString(locale, { month: "short", day: "numeric" });
    const weekday = date.toLocaleDateString(locale, { weekday: "short" });
    const time = date.toLocaleTimeString(locale, {
      hour: "2-digit",
      minute: "2-digit",
    });
    // `toLocaleString` drops the space between 日 and 周六 in zh; compose the
    // three parts so both locales read cleanly.
    return `${day} ${weekday} ${time}`;
  };

  if (showSkeleton) {
    return <DashboardSkeleton />;
  }

  // Someone followed a club link and the club would not load. Say so and offer
  // the way out, rather than rendering an empty dashboard that reads as a
  // broken click.
  if (!myTeam && viewedTeamFailed) {
    return (
      <div className="p-6 max-w-7xl mx-auto w-full">
        <div className="glass-panel rounded-2xl flex flex-col items-center gap-3 px-6 py-20 text-center">
          <AppIcon name="error" className="text-3xl text-outline" />
          <p className="font-headline text-lg font-black text-on-surface">
            {t("dashboard.viewTeamFailed")}
          </p>
          <p className="text-sm text-on-surface-variant max-w-md">
            {t("dashboard.viewTeamFailedHint")}
          </p>
          <Link
            href={`/${(params?.locale as string) ?? "en"}/dashboard`}
            onClick={() => clearViewTeam()}
            className="mt-2 h-9 rounded-lg bg-primary px-4 font-label text-label font-bold text-on-primary transition hover:bg-primary/90 flex items-center"
          >
            {t("dashboard.backToMyTeam")}
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 space-y-6 max-w-7xl mx-auto w-full">
          {/* Hero Grid: Next Match + Squad Status + Fan & Mood */}
          <section className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-6">
            {/* Next Match Card */}
            <div className="xl:col-span-2 glass-panel rounded-2xl overflow-hidden relative">
              <div className="absolute inset-0 bg-gradient-to-br from-primary/8 via-transparent to-transparent" />
              <div className="relative z-10 p-6 sm:p-8 flex h-full flex-col justify-between gap-6">
                {/* Competition · round · kickoff */}
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-label text-[10px] font-black uppercase tracking-[0.16em] ${
                      nextIsCup
                        ? "border-tertiary/25 bg-tertiary/10 text-tertiary"
                        : "border-white/10 bg-white/[0.04] text-on-surface-variant"
                    }`}
                  >
                    <AppIcon
                      name={nextIsCup ? "emoji_events" : "workspace_premium"}
                      className="text-[11px]"
                    />
                    {nextIsCup
                      ? t("dashboard.competitionCup")
                      : t("dashboard.competitionLeague")}
                  </span>
                  {/* Cup ties carry `round = 0..N-1`, which reads as a bogus
                      matchday number — the competition chip already says it
                      all, so only league fixtures get a round badge. */}
                  {!nextIsCup && upcomingMatch?.round ? (
                    <span className="inline-flex items-center rounded-full border border-white/5 bg-surface-container-low/70 px-2.5 py-1 font-label text-[10px] font-black uppercase tracking-[0.16em] text-on-surface-variant">
                      {t("dashboard.round", { round: upcomingMatch.round })}
                    </span>
                  ) : null}
                  <span className="ml-auto font-label text-[11px] tracking-wide text-on-surface-variant">
                    {upcomingMatch ? formatKickoff(upcomingMatch.scheduledAt) : "-- : --"}
                  </span>
                </div>

                <div className="flex flex-1 flex-col md:flex-row md:items-center justify-between gap-7">
                  {/* Opponent */}
                  <div className="min-w-0 text-center md:text-left">
                    <p className="font-label text-[9px] font-black uppercase tracking-[0.22em] text-primary mb-2">
                      {t("dashboard.nextMatch")}
                    </p>
                    <h2 className="font-headline text-3xl sm:text-4xl font-black tracking-tight leading-[1.08] text-on-surface line-clamp-2">
                      {upcomingMatch && upcomingOpponentId ? (
                        <Link
                          href={clubHref(locale, upcomingOpponentId)}
                          onClick={() => setViewTeam(upcomingOpponentId)}
                          className="rounded-sm transition-colors hover:text-primary hover:underline underline-offset-4 focus-visible:text-primary focus-visible:outline-none"
                        >
                          {getOpponentName(upcomingMatch).toUpperCase()}
                        </Link>
                      ) : upcomingMatch ? (
                        getOpponentName(upcomingMatch).toUpperCase()
                      ) : (
                        "NO MATCHES"
                      )}
                    </h2>
                    {upcomingMatch?.stadiumId ? (
                      <div className="mt-2 flex justify-center md:justify-start">
                        <Link
                          href={`/${locale}/stadium/${upcomingMatch.stadiumId}`}
                          className="group inline-flex items-center gap-1.5 rounded-sm text-xs text-on-surface-variant transition-colors hover:text-primary hover:underline underline-offset-4 focus-visible:text-primary focus-visible:outline-none"
                        >
                          <AppIcon
                            name="stadium"
                            className="text-[13px] text-on-surface-variant/70 transition-colors group-hover:text-primary"
                          />
                          {upcomingMatch.venue || "TBD"}
                        </Link>
                      </div>
                    ) : (
                      <p className="mt-2 flex items-center justify-center md:justify-start gap-1.5 text-xs text-on-surface-variant">
                        <AppIcon name="stadium" className="text-[13px] text-on-surface-variant/70" />
                        {upcomingMatch?.venue || "TBD"}
                      </p>
                    )}
                  </div>

                  {/* VS block */}
                  <div className="flex shrink-0 items-center justify-center gap-4 sm:gap-5">
                    <TeamCrest
                      name={currentTeam?.name ?? ""}
                      logo={resolvedTeam?.logoUrl ?? currentTeam?.logoUrl}
                      tone={nextIsHome ? "home" : "away"}
                      shape="round"
                      size={88}
                    />
                    <div className="font-headline font-black text-xl text-on-surface-variant/30">
                      VS
                    </div>
                    {upcomingMatch && upcomingOpponentId ? (
                      <Link
                        href={clubHref(locale, upcomingOpponentId)}
                        onClick={() => setViewTeam(upcomingOpponentId)}
                        className="rounded-full transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                        aria-label={getOpponentName(upcomingMatch)}
                      >
                        <TeamCrest
                          name={getOpponentName(upcomingMatch)}
                          logo={upcomingOpponentLogo}
                          tone={nextIsHome ? "away" : "home"}
                          shape="round"
                          size={88}
                        />
                      </Link>
                    ) : (
                      <TeamCrest
                        name={upcomingMatch ? getOpponentName(upcomingMatch) : ""}
                        logo={upcomingOpponentLogo}
                        tone={nextIsHome ? "away" : "home"}
                        shape="round"
                        size={88}
                      />
                    )}
                  </div>
                </div>

                {/* Readiness + way in. Reflects locked, submitted (`homeTacticsSet` /
                    `awayTacticsSet`), or pending so saving tactics updates the card. */}
                {upcomingMatch ? (
                  <div className="flex items-center justify-between gap-4 border-t border-white/5 pt-4">
                    {!isViewingMyTeam ? (
                      <span />
                    ) : nextTacticsState === "locked" ? (
                      <span className="inline-flex items-center gap-2 font-label text-[10px] font-black uppercase tracking-[0.16em] text-on-surface-variant">
                        <AppIcon name="lock" className="text-[13px] text-tertiary" />
                        {t("dashboard.tacticsLocked")}
                      </span>
                    ) : nextTacticsState === "submitted" ? (
                      <Link
                        href={`/${locale}/matches/${upcomingMatch.id}/tactics`}
                        className="group inline-flex items-center gap-2 rounded-md font-label text-[10px] font-black uppercase tracking-[0.16em] text-primary underline-offset-4 transition hover:text-primary/80 hover:underline"
                      >
                        <AppIcon
                          name="check_circle"
                          className="text-[13px] transition-transform group-hover:scale-110"
                        />
                        {t("dashboard.tacticsSubmitted")}
                      </Link>
                    ) : (
                      /* Straight into the editor: the row is the tactics
                         call-to-action, not a label. */
                      <Link
                        href={`/${locale}/matches/${upcomingMatch.id}/tactics`}
                        className="group inline-flex items-center gap-2 rounded-md font-label text-[10px] font-black uppercase tracking-[0.16em] text-tertiary underline-offset-4 transition hover:text-tertiary/80 hover:underline"
                      >
                        <AppIcon
                          name="tactics"
                          className="text-[13px] transition-transform group-hover:scale-110"
                        />
                        {t("dashboard.tacticsPending")}
                      </Link>
                    )}
                    <Link
                      href={`/${locale}/matches/${upcomingMatch.id}`}
                      className="inline-flex items-center gap-1 font-label text-[10px] font-black uppercase tracking-[0.16em] text-primary transition hover:text-primary/80"
                    >
                      {t("dashboard.openMatch")}
                      <AppIcon name="chevron_right" className="text-[12px]" />
                    </Link>
                  </div>
                ) : null}
              </div>
            </div>

            {/* Squad Status */}
            <div className="glass-panel rounded-2xl p-6 flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-center justify-between mb-4">
                  <h3 className="font-headline font-black text-xs uppercase tracking-[0.2em] text-primary">
                    {t("dashboard.squadStatus")}
                  </h3>
                </div>
                <div className="flex items-center gap-4 mb-4">
                  <span className="font-headline text-6xl font-black text-on-surface tracking-tighter leading-none">
                    {userStanding ? `#${userStanding.position}` : "--"}
                  </span>
                  <div className="space-y-1">
                    {userStanding && userStanding.position <= 4 ? (
                      <div className="flex items-center gap-2 text-primary">
                        <AppIcon name="trending_up" className="text-sm" />
                        <span className="font-label text-[10px] font-black uppercase tracking-wider">
                          Playoff Zone
                        </span>
                      </div>
                    ) : userStanding && userStanding.position > 12 ? (
                      <div className="flex items-center gap-2 text-error">
                        <AppIcon name="trending_down" className="text-sm" />
                        <span className="font-label text-[10px] font-black uppercase tracking-wider">
                          Relegation Zone
                        </span>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2 text-on-surface-variant">
                        <AppIcon name="trending_flat" className="text-sm" />
                        <span className="font-label text-[10px] font-black uppercase tracking-wider">
                          Mid Table
                        </span>
                      </div>
                    )}
                    <p className="font-body text-[10px] text-on-surface-variant font-bold uppercase tracking-widest">
                      {userStanding
                        ? `${userStanding.points} ${t("dashboard.points")} | ${userStanding.played} ${t("dashboard.games")}`
                        : "Loading..."}
                    </p>
                  </div>
                </div>

                {/* Power Rating (literal label, intentionally not localized) */}
                <div className="flex items-center justify-between rounded-xl border border-white/[0.06] bg-white/[0.025] px-3.5 py-2.5">
                  <div className="flex items-center gap-2">
                    <AppIcon name="bolt" className="text-sm text-primary" />
                    <span className="font-label text-[10px] font-black uppercase tracking-[0.16em] text-on-surface-variant">
                      Power Rating
                    </span>
                  </div>
                  <span className="font-headline text-2xl font-black tabular-nums leading-none text-on-surface">
                    {resolvedTeam?.powerRating != null
                      ? resolvedTeam.powerRating
                      : "--"}
                  </span>
                </div>
              </div>

              {/* Recent Form — taken from the league table row, so this card and
                  the standings page always agree. */}
              <div className="space-y-3">
                <p className="font-label text-[9px] uppercase tracking-[0.2em] text-primary font-black">
                  {t("dashboard.recentForm")}
                </p>
                {userStanding?.recentMatches?.length ? (
                  <FormChipStrip
                    results={userStanding.recentMatches.map((m) => m.result)}
                    highlightLatest={false}
                    variant="glyph"
                    size="md"
                    links={userStanding.recentMatches.map((m) =>
                      m.matchId
                        ? {
                            href: `/${locale}/matches/${m.matchId}`,
                            fixture: m.isHome
                              ? `${currentTeam?.name ?? ""} ${m.homeScore} - ${m.awayScore} ${m.opponentName}`
                              : `${m.opponentName} ${m.homeScore} - ${m.awayScore} ${currentTeam?.name ?? ""}`,
                            date: new Date(m.scheduledAt).toLocaleDateString(
                              locale,
                              { month: "short", day: "numeric" },
                            ),
                          }
                        : null,
                    )}
                  />
                ) : (
                  <span className="font-label text-[10px] uppercase tracking-widest text-on-surface-variant/60">
                    {t("dashboard.noRecentMatches")}
                  </span>
                )}
                <div className="pt-3 border-t border-white/5 flex justify-between items-center">
                  <span className="font-label text-[10px] text-on-surface-variant font-bold uppercase">
                    {upcomingMatch
                      ? `${t("dashboard.next")}: ${getOpponentName(upcomingMatch)}`
                      : t("dashboard.noUpcomingMatches")}
                  </span>
                  <Link
                    href={
                      currentTeam?.leagueId
                        ? `/${locale}/league/${currentTeam.leagueId}?team=${currentTeam.id}`
                        : `/${locale}/league`
                    }
                    className="font-label text-[10px] font-black text-primary uppercase tracking-widest hover:underline"
                  >
                    {t("dashboard.fullTable")} →
                  </Link>
                </div>
              </div>
            </div>

            {/* Fan & Mood + Morale */}
            <FanMoodCard
              fan={fanData}
              moraleLevel={resolvedTeam?.moraleLevel}
              locale={typeof params.locale === 'string' ? params.locale : 'en'}
            />
          </section>

          {/* Second Grid */}
          <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Team News - Action Required */}
            <div className="space-y-4" id="team-news">
              <div className="flex items-center justify-between px-2">
                <h3 className="font-headline font-black text-xs uppercase tracking-[0.2em] text-primary flex items-center gap-2">
                  <AppIcon name="assignment_late" className="text-lg" />
                  {isViewingMyTeam ? tn("teamNews") : `${currentTeam?.name || "Team"} News`}
                </h3>
                {isViewingMyTeam && (
                  <div className="flex items-center gap-3">
                    <span className="font-label text-[10px] font-black text-on-surface-variant uppercase tracking-widest">
                      {unreadNotifications > 0
                        ? tn("unreadCount", { count: unreadNotifications })
                        : tn("updatesCount", { count: teamNotifications.length })}
                    </span>
                    {unreadNotifications > 0 && (
                      <button
                        type="button"
                        onClick={markAllNotificationsRead}
                        className="flex items-center gap-1 font-label text-[10px] font-black uppercase tracking-widest text-primary/80 transition hover:text-primary"
                      >
                        <AppIcon name="done_all" className="text-sm" />
                        {tn("markAllRead")}
                      </button>
                    )}
                  </div>
                )}
              </div>
              <div className="bg-surface-container-low/75 backdrop-blur-xl border border-white/5 rounded-2xl overflow-hidden shadow-glass divide-y divide-white/5">
                {!isViewingMyTeam ? (
                  <div className="p-8 text-center">
                    <AppIcon name="visibility" className="text-4xl text-on-surface-variant/30 mb-2 block" />
                    <p className="font-body text-sm text-on-surface-variant">
                      You are viewing {currentTeam?.name || "this team"}&apos;s dashboard
                    </p>
                  </div>
                ) : teamNotifications.length === 0 ? (
                  <div className="p-8 text-center">
                    <AppIcon name="check_circle" className="text-4xl text-on-surface-variant/30 mb-2 block" />
                    <p className="font-body text-sm text-on-surface-variant">
                      No team news at this time
                    </p>
                  </div>
                ) : (
                  teamNotifications.slice(0, DASHBOARD_NOTIFICATION_LIMIT).map((notification) => (
                    <NotificationRow
                      key={notification.id}
                      notification={notification}
                      onRead={handleNotificationRead}
                    />
                  ))
                )}
              </div>
              {isViewingMyTeam &&
                teamNotifications.length > DASHBOARD_NOTIFICATION_LIMIT && (
                  <Link
                    href={`/${(params?.locale as string) ?? "en"}/notifications`}
                    className="flex items-center justify-center gap-1.5 rounded-xl border border-white/5 bg-surface-container-low/50 px-4 py-2.5 font-label text-[11px] font-black uppercase tracking-widest text-on-surface-variant transition hover:border-primary/30 hover:text-primary"
                  >
                    {tn("viewAll")}
                    <AppIcon name="arrow_forward" className="text-sm" />
                  </Link>
                )}
            </div>

            {/* System Announcements */}
            {/* System Announcements — staff posts, not match events. */}
            <div className="space-y-4">
              <div className="flex items-center justify-between px-2">
                <h3 className="font-headline font-black text-xs uppercase tracking-[0.2em] text-primary flex items-center gap-2">
                  <AppIcon name="campaign" className="text-lg" />
                  {ta("title")}
                </h3>
                <Link
                  href={`/${locale}/announcements`}
                  className="font-label text-[10px] font-black text-on-surface-variant uppercase tracking-widest hover:text-primary transition-colors"
                >
                  {ta("archive")}
                </Link>
              </div>
              <div className="space-y-4 overflow-visible">
                {announcements.length === 0 ? (
                  <div className="bg-surface-container-low/75 backdrop-blur-xl border border-white/5 rounded-2xl p-8 text-center shadow-glass">
                    <AppIcon name="newsmode" className="text-4xl text-on-surface-variant/30 mb-2 block" />
                    <p className="font-body text-sm text-on-surface-variant">
                      {ta("empty")}
                    </p>
                  </div>
                ) : (
                  announcements.map((item) => (
                    <AnnouncementCard
                      key={item.id}
                      announcement={item}
                      locale={locale}
                      compact
                    />
                  ))
                )}
              </div>
            </div>
          </section>
        </div>
  );
}

/**
 * Fan & Morale panel — shows the exact fan count (no K/M abbrev, no cap) plus
 * two paired 10-step bars: Fan Mood (supporter temperature) and Team Morale
 * (club-wide integer 0–10 tier). Keeps the exact vertical rhythm of Squad Status.
 */
function FanMoodCard({
  fan,
  moraleLevel,
  locale,
}: {
  fan: Fan | null;
  moraleLevel?: number;
  locale: string;
}) {
  const t = useTranslations();
  const lang = locale === 'zh' ? 'zh' : 'en';
  const totalFans = fan?.totalFans ?? 0;
  const emotion = fan?.fanEmotion ?? 0;
  const tier = getFanEmotionTier(emotion);
  const tierName = FAN_EMOTION_TIER_NAMES[tier][lang];
  const tierIcon = FAN_EMOTION_TIER_ICON[tier] as MaterialIconName;
  const accent = FAN_EMOTION_TIER_ACCENT[tier];
  const morale = getMoraleTierInfo(moraleLevel);

  return (
    <div className="glass-panel rounded-2xl p-6 flex flex-col justify-between gap-4">
      <div>
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-headline font-black text-xs uppercase tracking-[0.2em] text-primary flex items-center gap-2">
            <AppIcon name="groups" className="text-base" />
            {t('dashboard.fanMood')}
          </h3>
        </div>

        {/* Exact fan count + latest weekly delta badge (+23 / -15). */}
        <div className="flex flex-wrap items-baseline gap-2">
          <span className="font-headline text-3xl font-black text-on-surface tracking-tighter tabular-nums leading-none">
            {totalFans.toLocaleString()}
          </span>
          <span className="font-label text-[10px] font-black text-on-surface-variant uppercase tracking-widest">
            {t('dashboard.fans')}
          </span>
          {fan?.lastWeeklyChange != null && fan.lastWeeklyChange !== 0 ? (
            <span
              className={`ml-auto inline-flex items-center rounded-md border px-1.5 py-0.5 font-label text-[10px] font-black tabular-nums ${
                fan.lastWeeklyChange > 0
                  ? 'border-primary/25 bg-primary/10 text-primary'
                  : 'border-error/25 bg-error/10 text-error'
              }`}
            >
              {fan.lastWeeklyChange > 0
                ? `+${fan.lastWeeklyChange.toLocaleString()}`
                : fan.lastWeeklyChange.toLocaleString()}
            </span>
          ) : null}
        </div>
      </div>

      {/* Paired Fan Mood + Team Morale blocks */}
      <div className="space-y-3.5 border-t border-white/5 pt-3.5">
        {/* Fan Emotion (1–10 temperature tiers) */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="font-label text-[9px] uppercase tracking-[0.2em] text-primary font-black">
              {t('dashboard.fanMoodTier')}
            </span>
            {fan ? (
              <span
                className={`font-label text-[9px] font-black uppercase tracking-widest px-1.5 py-0.5 rounded-md border tabular-nums ${accent.chip}`}
              >
                {tier}/10
              </span>
            ) : null}
          </div>
          <div className={`flex items-center gap-2 ${accent.text}`}>
            <AppIcon name={tierIcon} className="text-xl" />
            <span className="font-headline text-xl font-black tracking-tight leading-none">
              {tierName}
            </span>
          </div>
          <div
            className="flex items-center gap-1 pt-0.5"
            aria-label={`Fan mood tier ${tier} of 10`}
          >
            {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((i) => (
              <div
                key={i}
                className={`h-1.5 flex-1 rounded-full transition-colors ${
                  i <= tier ? accent.dot : 'bg-white/10'
                }`}
                style={i > tier ? { opacity: 0.35 } : undefined}
              />
            ))}
          </div>
        </div>

        {/* Team Morale (0–10 integer tiers) */}
        <div className="space-y-1.5 border-t border-white/5 pt-3">
          <div className="flex items-center justify-between gap-2">
            <span className="font-label text-[9px] uppercase tracking-[0.2em] text-primary font-black">
              {t('dashboard.teamMorale')}
            </span>
            <span
              className={`font-label text-[9px] font-black uppercase tracking-widest px-1.5 py-0.5 rounded-md border tabular-nums ${morale.chipClass}`}
            >
              {morale.level}/10
            </span>
          </div>
          <div className={`flex items-center gap-2 ${morale.textClass}`}>
            <AppIcon name="local_fire_department" className="text-xl" />
            <span className="font-headline text-xl font-black tracking-tight leading-none">
              {morale.label[lang]}
            </span>
          </div>
          <div
            className="flex items-center gap-1 pt-0.5"
            aria-label={`Team morale level ${morale.level} of 10`}
          >
            {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((i) => (
              <div
                key={i}
                className={`h-1.5 flex-1 rounded-full transition-colors ${
                  i <= morale.level ? morale.barClass : 'bg-white/10'
                }`}
                style={i > morale.level ? { opacity: 0.35 } : undefined}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function DashboardPage() {
  return (
    <Suspense fallback={<DashboardPageLoading />}>
      <DashboardPageContent />
    </Suspense>
  );
}

function DashboardPageLoading() {
  return (
    <div className="p-6 space-y-6 max-w-7xl mx-auto w-full">
      <div className="animate-pulse space-y-6">
        <div className="h-12 w-64 bg-surface-container rounded-lg" />
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
          <div className="xl:col-span-2 h-48 bg-surface-container-highest rounded-2xl" />
          <div className="h-48 bg-surface-container-highest rounded-2xl" />
        </div>
      </div>
    </div>
  );
}

export default function DashboardPageWrapper() {
  return (
    <Suspense fallback={null}>
      <DashboardPage />
    </Suspense>
  );
}

