"use client";

import { AppIcon } from "@/components/icons/AppIcon";
import { useEffect, useState, Suspense } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { useParams, useSearchParams } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { api, MATCH_STATUS, type Match, type Team } from "@/lib/api";
import Link from "next/link";
import { clsx } from "clsx";
import { useGameStore } from "@/stores/gameStore";
import { isViewingOwnTeam } from "@/lib/team-view";
import { MatchdayHero } from "@/components/match/MatchdayHero";
import { FixtureTicket } from "@/components/match/FixtureTicket";
import MatchTypeBadge from "@/components/match/MatchTypeBadge";

interface MatchWithResult extends Match {
  result?: "W" | "D" | "L" | null;
  isUserHome?: boolean;
}

const DAY_MS = 24 * 60 * 60 * 1000;
/** How far back the results rail looks. */
const RECENT_WINDOW_MS = 30 * DAY_MS;
/**
 * How far ahead the fixtures rail looks by default. Fixtures arrive every
 * two or three game days, so a month's worth was 24 rows of a list nobody
 * reads to the end; a fortnight is roughly the next six matches.
 */
const UPCOMING_WINDOW_MS = 15 * DAY_MS;

function MatchesPageContent() {
  const { team: myTeam, isLoading: authLoading } = useAuth();
  const params = useParams();
  const searchParams = useSearchParams();
  const locale = (params.locale as string) || "en";
  const t = useTranslations('matches');
  const format = useFormatter();
  const { viewTeamId, teamId } = useGameStore();

  // Sync URL params to Zustand on mount. Read the store value via getState()
  // so we don't have to subscribe to it (and so we don't re-sync on store
  // changes that originate from this effect itself).
  useEffect(() => {
    const raw = searchParams.get("team");
    const urlTeamId = raw ? Number(raw) : null;
    if (!urlTeamId || !Number.isFinite(urlTeamId)) return;
    if (urlTeamId !== useGameStore.getState().viewTeamId) {
      useGameStore.getState().setViewTeam(urlTeamId);
    }
  }, [searchParams]);

  const ownTeamId = myTeam?.id || teamId || null;
  const myTeamFlag = isViewingOwnTeam({
    viewTeamId,
    ownTeamId,
    authLoading,
  });

  const [viewedTeam, setViewedTeam] = useState<Team | null>(null);
  const resolvedViewedTeam =
    !myTeamFlag && viewedTeam?.id === viewTeamId ? viewedTeam : null;
  const currentTeam = myTeamFlag ? myTeam : resolvedViewedTeam;

  // Fetch viewed team info when teamId changes
  useEffect(() => {
    if (myTeamFlag || !viewTeamId) return;
    let cancelled = false;
    api.teams
      .getById(viewTeamId)
      .then((next) => {
        if (!cancelled) setViewedTeam(next);
      })
      .catch(() => {
        if (!cancelled) setViewedTeam(null);
      });
    return () => {
      cancelled = true;
    };
  }, [viewTeamId, myTeamFlag]);

  const [allUpcomingMatches, setAllUpcomingMatches] = useState<MatchWithResult[]>([]);
  const [recentMatches, setRecentMatches] = useState<MatchWithResult[]>([]);
  const [upcomingMatches, setUpcomingMatches] = useState<MatchWithResult[]>([]);
  const [liveMatch, setLiveMatch] = useState<MatchWithResult | null>(null);
  const [expandedTeamId, setExpandedTeamId] = useState<number | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [leagueName, setLeagueName] = useState<string>("");
  // Live `now` so the tactics entry button can re-render the lock countdown
  const [now, setNow] = useState<number>(Date.now());
  const showAllUpcoming = Boolean(currentTeam?.id && expandedTeamId === currentTeam.id);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!currentTeam?.id) return;
    let cancelled = false;

    const fetchMatches = async () => {
      setIsLoading(true);
      try {
        const [completedData, upcomingData, liveData, leagueData] = await Promise.all([
          api.matches.getByTeam(currentTeam.id, { status: MATCH_STATUS.COMPLETED }),
          api.matches.getByTeam(currentTeam.id, { status: MATCH_STATUS.SCHEDULED }),
          api.matches.getByTeam(currentTeam.id, { status: MATCH_STATUS.IN_PROGRESS }),
          currentTeam.leagueId
            ? api.leagues.getById(currentTeam.leagueId).catch(() => null)
            : Promise.resolve(null),
        ]);
        if (cancelled) return;

        setLeagueName(leagueData?.name ?? "");

        const now = Date.now();
        const recentCutoff = now - RECENT_WINDOW_MS;
        const upcomingCutoff = now + UPCOMING_WINDOW_MS;

        // Process completed matches and filter to last month.
        // No type filter here — the "recent results" rail is a
        // dense at-a-glance summary, and the form chip strip
        // already shows the W/D/L shape regardless of type.
        const processedRecent = (completedData?.data || [])
          .filter((m: Match) => new Date(m.scheduledAt).getTime() >= recentCutoff)
          .sort((a: Match, b: Match) => new Date(b.scheduledAt).getTime() - new Date(a.scheduledAt).getTime())
          .slice(0, 5)
          .map((match: Match) => {
            const isHome = match.homeTeamId === currentTeam.id;
            const userScore = isHome ? match.homeScore : match.awayScore;
            const opponentScore = isHome ? match.awayScore : match.homeScore;

            let result: "W" | "D" | "L" | null = null;
            if (userScore !== null && opponentScore !== null) {
              if (userScore > opponentScore) result = "W";
              else if (userScore < opponentScore) result = "L";
              else result = "D";
            }

            return { ...match, result, isUserHome: isHome };
          });

        // Process all upcoming matches
        const processedUpcoming = (upcomingData?.data || [])
          .sort((a: Match, b: Match) => new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime())
          .map((match: Match) => ({
            ...match,
            isUserHome: match.homeTeamId === currentTeam.id,
          }));

        // Filter to the next fortnight for display
        const upcomingInWindow = processedUpcoming.filter(
          (m: MatchWithResult) => new Date(m.scheduledAt).getTime() <= upcomingCutoff
        );

        // Process live match
        const processedLive = liveData?.data?.[0]
          ? { ...liveData.data[0], isUserHome: liveData.data[0].homeTeamId === currentTeam.id }
          : null;

        setAllUpcomingMatches(processedUpcoming);
        setUpcomingMatches(upcomingInWindow);
        setRecentMatches(processedRecent);
        setLiveMatch(processedLive);
      } catch (error) {
        if (!cancelled) console.error("Failed to fetch matches:", error);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    fetchMatches();
    return () => {
      cancelled = true;
    };
  }, [currentTeam?.id, currentTeam?.leagueId]);

  const formatDate = (dateStr: string) => {
    const date = new Date(dateStr);
    return format.dateTime(date, {
      weekday: "short",
      month: "short",
      day: "numeric",
    });
  };

  const isHomeMatch = (match: MatchWithResult) => match.homeTeamId === currentTeam?.id;

  // Hero priority: what the manager is living through right now — the live
  // match, else a result from today, else the next fixture. A result from
  // last week is not "today's news", so it no longer takes the card.
  const isSameDay = (iso: string, ref: number) => {
    const a = new Date(iso);
    const b = new Date(ref);
    return (
      a.getFullYear() === b.getFullYear() &&
      a.getMonth() === b.getMonth() &&
      a.getDate() === b.getDate()
    );
  };
  const completedToday = recentMatches.find((m) => isSameDay(m.scheduledAt, now)) ?? null;
  const nextUpcoming = upcomingMatches[0] || null;

  // The hero already carries one match in full detail, so the lists below
  // skip it rather than printing the same fixture twice on one screen.
  const heroMatchId = (liveMatch ?? completedToday ?? nextUpcoming)?.id ?? null;
  const recentRows = recentMatches.filter((m) => m.id !== heroMatchId);
  const upcomingRows = upcomingMatches.filter((m) => m.id !== heroMatchId);
  const allUpcomingRows = allUpcomingMatches.filter((m) => m.id !== heroMatchId);

  if (isLoading) {
    return (
      <div className="p-6 md:p-8 max-w-6xl mx-auto w-full">
        <div className="animate-pulse space-y-6">
          <div className="h-12 w-64 bg-surface-container rounded-lg" />
          <div className="h-[420px] bg-surface-container rounded-2xl" />
        </div>
      </div>
    );
  }

  const showHero = liveMatch || completedToday || nextUpcoming;
  const archiveHref =
    !myTeamFlag && viewTeamId
      ? `/${locale}/matches/archive?team=${viewTeamId}`
      : `/${locale}/matches/archive`;

  return (
    <div className="p-6 md:p-8 space-y-8 max-w-6xl mx-auto w-full">
      <div className="flex items-center justify-end">
        <Link
          href={archiveHref}
          className="group inline-flex items-center gap-2 h-10 px-4 rounded-full glass-panel hover:border-white/20 hover:shadow-[0_0_18px_rgba(0,228,121,0.15)] transition-all"
        >
          <AppIcon name="library_books" className="text-[18px] text-primary" />
          <span className="font-headline text-xs font-black uppercase tracking-[0.2em] text-on-surface">
            {t('archiveCta')}
          </span>
          <AppIcon name="arrow_forward" className="text-base text-on-surface-variant opacity-0 -ml-1 group-hover:opacity-100 group-hover:ml-0 transition-all" />
        </Link>
      </div>

      {/* The page title lives in the nav bar; keep a heading for screen readers. */}
      <h1 className="sr-only">{t('title')}</h1>

      {/* Stadium hero — replaces the two-up featured cards */}
      {showHero && (
        <MatchdayHero
          liveMatch={liveMatch}
          completedToday={completedToday}
          nextMatch={nextUpcoming}
          leagueName={leagueName}
          locale={locale}
          now={now}
          showTactics={myTeamFlag}
        />
      )}

      {/* Recent & Upcoming Lists */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Recent Results List */}
        <div className="lg:col-span-5 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2 px-1">
            <h2 className="font-headline text-sm font-bold text-on-surface flex items-center gap-2">
              <AppIcon name="history" className="text-base text-primary" />
              {t('sections.recentResults')}
              <span className="font-label text-[10px] font-black tracking-widest text-on-surface-variant/60">
                {recentRows.length}
              </span>
            </h2>
            {recentRows.length > 0 && (
              <Link
                href={archiveHref}
                className="flex items-center gap-1 text-[10px] font-label font-black uppercase tracking-widest text-on-surface-variant hover:text-primary transition-colors"
              >
                {t('sections.viewAllResults')}
                <AppIcon name="chevron_right" className="text-base" />
              </Link>
            )}
          </div>

          {recentRows.length === 0 ? (
            <div className="glass-panel rounded-2xl p-10 text-center">
              <AppIcon name="history" className="text-5xl text-on-surface-variant/30 mb-2 block" />
              <p className="text-on-surface-variant text-sm">{t('empty.noRecent')}</p>
            </div>
          ) : (
            <div className="space-y-2">
              {recentRows.map((match) => {
                return (
                  <Link
                    key={match.id}
                    href={`/${locale}/matches/${match.id}`}
                    className="group flex items-center gap-3 p-3 glass-panel rounded-2xl hover:border-white/15 hover:shadow-[0_0_20px_rgba(0,228,121,0.12)] transition-all"
                  >
                    {/* Result indicator — glowing chip */}
                    <div
                      className={clsx(
                        'w-10 h-10 rounded-xl flex items-center justify-center font-headline font-black text-xs border shrink-0',
                        match.result === 'W' &&
                          'bg-primary text-on-primary border-primary shadow-[0_0_14px_rgba(0,228,121,0.45)]',
                        match.result === 'D' &&
                          'bg-white/5 text-on-surface-variant border-white/10',
                        match.result === 'L' &&
                          'bg-error/10 text-error border-error/30',
                        (!match.result) &&
                          'bg-white/5 text-on-surface-variant border-white/10',
                      )}
                    >
                      {match.result ?? '—'}
                    </div>
                    {/* Middle: date + teams + type chip */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 text-[10px] font-label uppercase tracking-widest text-on-surface-variant mb-0.5">
                        <MatchTypeBadge
                          type={match.type}
                          cupRound={match.cupRound ?? null}
                        />
                        <span>{formatDate(match.scheduledAt)}</span>
                      </div>
                      <div className="font-headline text-sm font-bold text-on-surface truncate">
                        {match.homeTeam?.name} - {match.awayTeam?.name}
                      </div>
                    </div>
                    {/* Right: score, in the same home-away order as the names */}
                    <div className="text-right shrink-0">
                      <p
                        className={clsx(
                          'font-headline text-lg font-black',
                          match.result === 'W' && 'text-primary',
                          match.result === 'L' && 'text-error',
                          match.result === 'D' && 'text-on-surface',
                          (!match.result) && 'text-on-surface-variant',
                        )}
                      >
                        {match.homeScore ?? '-'} - {match.awayScore ?? '-'}
                      </p>
                      <AppIcon name="chevron_right" className="text-on-surface-variant/40 text-base group-hover:text-primary group-hover:translate-x-0.5 transition-all" />
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </div>

        {/* Upcoming Fixtures — stadium "departure board" */}
        <div className="lg:col-span-7 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2 px-1">
            <h2 className="font-headline text-sm font-bold text-on-surface flex items-center gap-2">
              <AppIcon name="event" className="text-base text-primary" />
              {t('sections.upcomingFixtures')}
              <span className="font-label text-[10px] font-black tracking-widest text-on-surface-variant/60">
                {upcomingRows.length}
              </span>
            </h2>
            {allUpcomingRows.length > upcomingRows.length && (
              <button
                onClick={() =>
                  setExpandedTeamId(showAllUpcoming ? null : (currentTeam?.id ?? null))
                }
                aria-expanded={showAllUpcoming}
                className="flex items-center gap-1 text-[10px] font-label font-black uppercase tracking-widest text-on-surface-variant hover:text-primary transition-colors"
              >
                {showAllUpcoming ? (
                  <>
                    {t('showLess')}
                    <AppIcon name="expand_less" className="text-base" />
                  </>
                ) : (
                  <>
                    {t('showAllBeyondMonth', { count: allUpcomingRows.length })}
                    <AppIcon name="expand_more" className="text-base" />
                  </>
                )}
              </button>
            )}
          </div>
          {upcomingRows.length === 0 ? (
            <div className="glass-panel rounded-2xl p-10 text-center">
              <AppIcon name="event_busy" className="text-5xl text-on-surface-variant/30 mb-2 block" />
              <p className="text-on-surface-variant text-sm">{t('empty.noUpcoming')}</p>
              <Link
                href={archiveHref}
                className="mt-4 inline-flex items-center gap-1.5 h-9 px-4 rounded-full border border-white/10 bg-white/5 text-on-surface font-headline text-xs font-black hover:border-white/20 transition-colors"
              >
                {t('empty.browseArchive')}
                <AppIcon name="arrow_forward" className="text-base" />
              </Link>
            </div>
          ) : (
            <div className="space-y-2">
              {(showAllUpcoming ? allUpcomingRows : upcomingRows).map((match) => (
                <FixtureTicket
                  key={match.id}
                  match={match}
                  isHome={isHomeMatch(match)}
                  locale={locale}
                  now={now}
                  showTactics={myTeamFlag}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function MatchesPage() {
  return (
    <Suspense fallback={<MatchesPageLoading />}>
      <MatchesPageContent />
    </Suspense>
  );
}

function MatchesPageLoading() {
  return (
    <div className="p-6 md:p-8 max-w-6xl mx-auto w-full">
      <div className="animate-pulse space-y-6">
        <div className="h-12 w-64 bg-surface-container rounded-lg" />
        <div className="h-[420px] bg-surface-container rounded-2xl" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 space-y-2">
            <div className="h-6 w-40 bg-surface-container rounded mb-3" />
            <div className="h-16 bg-surface-container rounded-2xl" />
            <div className="h-16 bg-surface-container rounded-2xl" />
            <div className="h-16 bg-surface-container rounded-2xl" />
          </div>
          <div className="lg:col-span-7 space-y-2">
            <div className="h-6 w-40 bg-surface-container rounded mb-3" />
            <div className="h-20 bg-surface-container rounded-2xl" />
            <div className="h-20 bg-surface-container rounded-2xl" />
            <div className="h-20 bg-surface-container rounded-2xl" />
          </div>
        </div>
      </div>
    </div>
  );
}

export default function MatchesPageWrapper() {
  return (
    <Suspense fallback={null}>
      <MatchesPage />
    </Suspense>
  );
}
