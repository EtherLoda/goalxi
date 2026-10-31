"use client";

import { AppIcon } from "@/components/icons/AppIcon";
import { useEffect, useMemo, useState, Suspense } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { useParams, useSearchParams } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { api, MATCH_STATUS, type Match, type Team } from "@/lib/api";
import Link from "next/link";
import { clsx } from "clsx";
import { useGameStore } from "@/stores/gameStore";
import { MatchdayHero } from "@/components/match/MatchdayHero";
import { FixtureTicket } from "@/components/match/FixtureTicket";
import { FormChipStrip, type FormResult } from "@/components/match/FormChipStrip";
import MatchTypeBadge from "@/components/match/MatchTypeBadge";

interface MatchWithResult extends Match {
  result?: "W" | "D" | "L" | null;
  isUserHome?: boolean;
}

const ONE_MONTH_MS = 30 * 24 * 60 * 60 * 1000;

function MatchesPageContent() {
  const { team: myTeam } = useAuth();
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
    const urlTeamId = searchParams.get("team");
    if (!urlTeamId) return;
    if (urlTeamId !== useGameStore.getState().viewTeamId) {
      useGameStore.getState().setViewTeam(urlTeamId);
    }
  }, [searchParams]);

  const myTeamFlag = viewTeamId === null || viewTeamId === teamId;

  const [viewedTeam, setViewedTeam] = useState<Team | null>(null);
  const currentTeam = myTeamFlag ? myTeam : viewedTeam;

  // Fetch viewed team info when teamId changes
  useEffect(() => {
    if (myTeamFlag) {
      setViewedTeam(null);
      return;
    }
    if (viewTeamId) {
      api.teams.getById(viewTeamId).then(setViewedTeam).catch(() => setViewedTeam(null));
    }
  }, [viewTeamId, myTeamFlag]);

  const [allUpcomingMatches, setAllUpcomingMatches] = useState<MatchWithResult[]>([]);
  const [recentMatches, setRecentMatches] = useState<MatchWithResult[]>([]);
  const [upcomingMatches, setUpcomingMatches] = useState<MatchWithResult[]>([]);
  const [liveMatch, setLiveMatch] = useState<MatchWithResult | null>(null);
  const [showAllUpcoming, setShowAllUpcoming] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [leagueName, setLeagueName] = useState<string>("");
  /**
   * Type filter for the matches list. `null` = show all (default).
   * `cup` / `league` filter the upcoming and recent rows. The
   * server already returns all types for the team; this is a
   * client-side filter so the request is identical regardless of
   * the active tab (one fetch, two display views).
   */
  const [typeFilter, setTypeFilter] = useState<"all" | "league" | "cup">("all");
  // Live `now` so the tactics entry button can re-render the lock countdown
  const [now, setNow] = useState<number>(Date.now());

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!currentTeam?.id || !currentTeam?.leagueId) return;

    const fetchMatches = async () => {
      setIsLoading(true);
      try {
        const [completedData, upcomingData, liveData, leagueData] = await Promise.all([
          api.matches.getByTeam(currentTeam.id, { status: MATCH_STATUS.COMPLETED }),
          api.matches.getByTeam(currentTeam.id, { status: MATCH_STATUS.SCHEDULED }),
          api.matches.getByTeam(currentTeam.id, { status: MATCH_STATUS.IN_PROGRESS }),
          api.leagues.getById(currentTeam.leagueId),
        ]);

        setLeagueName(leagueData.name);

        const now = Date.now();
        const oneMonthAgo = now - ONE_MONTH_MS;
        const oneMonthLater = now + ONE_MONTH_MS;

        // Process completed matches and filter to last month.
        // No type filter here — the "recent results" rail is a
        // dense at-a-glance summary, and the form chip strip
        // already shows the W/D/L shape regardless of type.
        const processedRecent = (completedData?.data || [])
          .filter((m: Match) => new Date(m.scheduledAt).getTime() >= oneMonthAgo)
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

        // Filter to next month for display
        const upcomingThisMonth = processedUpcoming.filter(
          (m: MatchWithResult) => new Date(m.scheduledAt).getTime() <= oneMonthLater
        );

        // Process live match
        const processedLive = liveData?.data?.[0]
          ? { ...liveData.data[0], isUserHome: liveData.data[0].homeTeamId === currentTeam.id }
          : null;

        setAllUpcomingMatches(processedUpcoming);
        setUpcomingMatches(upcomingThisMonth);
        setRecentMatches(processedRecent);
        setLiveMatch(processedLive);
      } catch (error) {
        console.error("Failed to fetch matches:", error);
      } finally {
        setIsLoading(false);
      }
    };

    fetchMatches();
  }, [currentTeam?.id, currentTeam?.leagueId]);

  /**
   * Apply the active type filter to the upcoming list. The
   * "all" tab is a no-op (returns the same array). The "league"
   * / "cup" tabs hide the other type's rows. The recent-results
   * rail stays unfiltered (see the comment in the fetch effect).
   */
  const filteredUpcoming = useMemo(() => {
    if (typeFilter === "all") return upcomingMatches;
    return upcomingMatches.filter((m) => m.type === typeFilter);
  }, [upcomingMatches, typeFilter]);

  const filteredAllUpcoming = useMemo(() => {
    if (typeFilter === "all") return allUpcomingMatches;
    return allUpcomingMatches.filter((m) => m.type === typeFilter);
  }, [allUpcomingMatches, typeFilter]);

  const formatDate = (dateStr: string) => {
    const date = new Date(dateStr);
    return format.dateTime(date, {
      weekday: "short",
      month: "short",
      day: "numeric",
    });
  };

  const getOpponentName = (match: MatchWithResult) => {
    return match.homeTeamId === currentTeam?.id ? match.awayTeam?.name : match.homeTeam?.name;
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
  const upcomingRows = filteredUpcoming.filter((m) => m.id !== heroMatchId);
  const allUpcomingRows = filteredAllUpcoming.filter((m) => m.id !== heroMatchId);

  // Recent form chips (last 5 results, oldest → newest)
  const formResults: FormResult[] = recentMatches
    .slice()
    .reverse()
    .map((m) => m.result ?? 'pending');

  // Mini KPIs for the header strip
  const wins = recentMatches.filter((m) => m.result === 'W').length;
  const draws = recentMatches.filter((m) => m.result === 'D').length;
  const losses = recentMatches.filter((m) => m.result === 'L').length;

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

  return (
    <div className="p-6 md:p-8 space-y-8 max-w-6xl mx-auto w-full">
      {/* Page Header */}
      <header className="flex flex-col gap-5">
        <div className="flex items-center justify-between">
          <div>
            <span className="font-label text-[10px] font-black uppercase tracking-[0.3em] text-primary">
              {leagueName || t('title')}
            </span>
            <h1 className="font-headline text-4xl md:text-5xl font-black tracking-tighter text-on-surface uppercase italic mt-1">
              {t('title')}
            </h1>
          </div>
          <Link
            href={`/${locale}/matches/archive`}
            className="group inline-flex items-center gap-2 h-10 px-4 rounded-full glass-panel hover:border-white/20 hover:shadow-[0_0_18px_rgba(0,228,121,0.15)] transition-all"
          >
            <AppIcon name="library_books" className="text-[18px] text-primary" />
            <span className="font-headline text-xs font-black uppercase tracking-[0.2em] text-on-surface">
              {t('archiveCta')}
            </span>
            <AppIcon name="arrow_forward" className="text-base text-on-surface-variant opacity-0 -ml-1 group-hover:opacity-100 group-hover:ml-0 transition-all" />
          </Link>
        </div>

        {/* KPI strip — recent form + record */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {/* Recent form */}
          <div className="glass-panel rounded-2xl p-4 flex items-center gap-4">
            <div className="flex-1 min-w-0">
              <p className="font-label text-[9px] uppercase tracking-[0.25em] text-primary font-black mb-2">
                {t('kpi.recentForm')}
              </p>
              <FormChipStrip results={formResults} />
            </div>
          </div>
          {/* W / D / L record */}
          <div className="glass-panel rounded-2xl p-4 grid grid-cols-3 divide-x divide-white/5">
            <div className="px-2 text-center">
              <p className="font-label text-[9px] uppercase tracking-[0.25em] text-primary font-black">
                W
              </p>
              <p className="font-headline text-2xl font-black text-on-surface">{wins}</p>
            </div>
            <div className="px-2 text-center">
              <p className="font-label text-[9px] uppercase tracking-[0.25em] text-on-surface-variant font-black">
                D
              </p>
              <p className="font-headline text-2xl font-black text-on-surface">{draws}</p>
            </div>
            <div className="px-2 text-center">
              <p className="font-label text-[9px] uppercase tracking-[0.25em] text-error font-black">
                L
              </p>
              <p className="font-headline text-2xl font-black text-on-surface">{losses}</p>
            </div>
          </div>
          {/* Upcoming count + next opponent */}
          <div className="glass-panel rounded-2xl p-4 flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center shrink-0">
              <AppIcon name="event" className="text-primary" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="font-label text-[9px] uppercase tracking-[0.25em] text-primary font-black">
                {t('kpi.fixtures', { count: allUpcomingMatches.length })}
              </p>
              <p className="font-headline text-sm font-bold text-on-surface truncate">
                {t('kpi.nextOpponent')}: {nextUpcoming ? getOpponentName(nextUpcoming) : t('kpi.noMatchScheduled')}
              </p>
            </div>
          </div>
        </div>
      </header>

      {/* Stadium hero — replaces the two-up featured cards */}
      {showHero && (
        <MatchdayHero
          liveMatch={liveMatch}
          completedToday={completedToday}
          nextMatch={nextUpcoming}
          leagueName={leagueName}
          locale={locale}
          now={now}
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
                href={`/${locale}/matches/archive`}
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
                const userScore = match.isUserHome ? match.homeScore : match.awayScore;
                const opponentScore = match.isUserHome ? match.awayScore : match.homeScore;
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
                        <span className="text-on-surface-variant/40">•</span>
                        <span
                          className={clsx(
                            'font-black',
                            isHomeMatch(match) ? 'text-primary' : 'text-secondary',
                          )}
                        >
                          {isHomeMatch(match) ? 'H' : 'A'}
                        </span>
                      </div>
                      <div className="font-headline text-sm font-bold text-on-surface truncate">
                        {match.isUserHome ? match.homeTeam?.name : match.awayTeam?.name} -{' '}
                        {match.isUserHome ? match.awayTeam?.name : match.homeTeam?.name}
                      </div>
                    </div>
                    {/* Right: score */}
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
                        {userScore ?? '-'} - {opponentScore ?? '-'}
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
                onClick={() => setShowAllUpcoming(!showAllUpcoming)}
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
          {/* Type filter tabs. Client-side filter — the API
              already returns all types; this just narrows the
              display without an extra round-trip. */}
          <div className="flex gap-1 px-1">
            {(["all", "league", "cup"] as const).map((f) => {
              const active = typeFilter === f;
              return (
                <button
                  key={f}
                  onClick={() => setTypeFilter(f)}
                  aria-pressed={active}
                  className={clsx(
                    "px-2.5 py-1 rounded-lg font-label text-[10px] font-black uppercase tracking-widest border transition-colors",
                    active
                      ? "bg-primary/10 border-primary/40 text-primary"
                      : "bg-surface-container/30 border-outline-variant/10 text-on-surface-variant hover:text-on-surface hover:border-outline-variant/30",
                  )}
                >
                  {t("filter." + f)}
                </button>
              );
            })}
          </div>

          {upcomingRows.length === 0 ? (
            <div className="glass-panel rounded-2xl p-10 text-center">
              <AppIcon name="event_busy" className="text-5xl text-on-surface-variant/30 mb-2 block" />
              {/* Two different truths: the calendar is empty, or this filter
                  hid every fixture that exists. Saying "no fixtures" while the
                  expand button advertises 24 of them reads as a bug. */}
              <p className="text-on-surface-variant text-sm">
                {allUpcomingMatches.length > 0
                  ? t('empty.noUpcomingForType', { type: t(`filter.${typeFilter}`) })
                  : t('empty.noUpcoming')}
              </p>
              {/* Give the empty state an exit: a filter that hid every
                  fixture is one tap from being undone, and an empty calendar
                  should point at the archive rather than dead-end. */}
              {typeFilter !== 'all' && allUpcomingMatches.length > 0 ? (
                <button
                  type="button"
                  onClick={() => setTypeFilter('all')}
                  className="mt-4 inline-flex items-center gap-1.5 h-9 px-4 rounded-full border border-primary/40 bg-primary/10 text-primary font-headline text-xs font-black hover:bg-primary/15 transition-colors"
                >
                  {t('empty.showAllTypes')}
                  <AppIcon name="arrow_forward" className="text-base" />
                </button>
              ) : (
                <Link
                  href={`/${locale}/matches/archive`}
                  className="mt-4 inline-flex items-center gap-1.5 h-9 px-4 rounded-full border border-white/10 bg-white/5 text-on-surface font-headline text-xs font-black hover:border-white/20 transition-colors"
                >
                  {t('empty.browseArchive')}
                  <AppIcon name="arrow_forward" className="text-base" />
                </Link>
              )}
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
