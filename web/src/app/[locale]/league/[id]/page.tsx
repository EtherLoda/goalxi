"use client";

import { AppIcon } from "@/components/icons/AppIcon";
import { useEffect, useMemo, useState, Suspense } from "react";
import { useParams, useSearchParams } from "next/navigation";
import LeftColumn from "@/components/league/LeftColumn";
import RightColumn from "@/components/league/RightColumn";
import LeagueHeader from "@/components/league/LeagueHeader";
import LeagueMoreInfo from "@/components/league/LeagueMoreInfo";
import { useAuth } from "@/contexts/AuthContext";
import { VisitTracker } from "@/components/visits/VisitTracker";
import { VisitorsPanel } from "@/components/visits/VisitorsPanel";
import { GlassPanel } from "@/components/ui/GlassPanel";
import { useGameStore } from "@/stores/gameStore";
import {
  api,
  type VisitList,
  type Standing,
  type LeagueMatchSummary,
  type LeagueNewsItem,
  type LeagueContext,
  type LeagueOverview,
} from "@/lib/api";
import {
  fetchCached,
  getCachedEntry,
  LEAGUE_CACHE_TTL,
  setCachedEntry,
} from "@/lib/client-cache";
import type { LeagueZoneModel } from "@/lib/league-zones";

interface MatchResult {
  id: number;
  homeTeam: string;
  homeTeamShort: string;
  homeTeamId?: number;
  awayTeam: string;
  awayTeamShort: string;
  awayTeamId?: number;
  homeScore: number;
  awayScore: number;
  scheduledAt?: string;
  status?: string;
  currentMinute?: number | null;
}

function toShortName(name: string): string {
  const teamMatch = name.match(/^Team\s+(\d+)$/i);
  if (teamMatch) {
    return `T${teamMatch[1]}`;
  }
  const words = name.split(' ');
  if (words.length === 1) return name.slice(0, 3).toUpperCase();
  return words.map(w => w[0]).join('').slice(0, 3).toUpperCase();
}

function matchToResult(match: LeagueMatchSummary): MatchResult {
  return {
    id: match.id,
    homeTeam: match.homeTeam.name,
    homeTeamShort: toShortName(match.homeTeam.name),
    homeTeamId: match.homeTeam.id,
    awayTeam: match.awayTeam.name,
    awayTeamShort: toShortName(match.awayTeam.name),
    awayTeamId: match.awayTeam.id,
    homeScore: match.homeScore ?? 0,
    awayScore: match.awayScore ?? 0,
    scheduledAt: match.scheduledAt,
    status: match.status,
    currentMinute: match.currentMinute ?? null,
  };
}

function LeaguePage() {
  return (
    <Suspense fallback={<LeaguePageLoading />}>
      <LeaguePageContent />
    </Suspense>
  );
}

function LeaguePageContent() {
  const params = useParams();
  const searchParams = useSearchParams();
  const { team: userTeam } = useAuth();
  const { setViewTeam } = useGameStore();
  const leagueId = params.id as string;
  const locale = (params.locale as string) || "en";

  // Sync URL params to Zustand on mount
  useEffect(() => {
    const raw = searchParams.get("team");
    const urlTeamId = raw ? Number(raw) : null;
    if (urlTeamId && Number.isFinite(urlTeamId)) {
      setViewTeam(urlTeamId);
    }
  }, [searchParams, setViewTeam]);

  const [league, setLeague] = useState<{
    name: string;
    tier: number;
    maxTeams?: number;
    promotionSlots?: number;
    playoffSlots?: number;
    relegationSlots?: number;
  } | null>(null);
  /**
   * Pyramid position + neighbours, for the header's navigation strip. The
   * row's own `tier`/`tierDivision` are not enough: "level 4 of 4" and the
   * up/down links come from the whole pyramid, which the league row does not
   * know about.
   */
  const [leagueContext, setLeagueContext] = useState<LeagueContext | null>(
    null,
  );
  const [standings, setStandings] = useState<Standing[]>([]);
  // `week` is a MATCHWEEK (1..totalMatchweeks), not a matchday index.
  const [gameState, setGameState] = useState<{
    season: number;
    week: number;
    /** 1-based ordinal of the current matchday within the season. */
    current: number;
    /** Total matchdays in the season. */
    total: number;
    /** Matchdays already finished. */
    completed: number;
  } | null>(null);
  const [lastRoundResults, setLastRoundResults] = useState<MatchResult[]>([]);
  const [lastRound, setLastRound] = useState<number | null>(null);
  const [nextRound, setNextRound] = useState<number | null>(null);
  const [nextRoundMatches, setNextRoundMatches] = useState<MatchResult[]>([]);
  const [leagueNews, setLeagueNews] = useState<LeagueNewsItem[]>([]);
  const [newsTotal, setNewsTotal] = useState(0);
  const [isNewsLoading, setIsNewsLoading] = useState(true);
  const [isLoading, setIsLoading] = useState(true);
  const [visits, setVisits] = useState<VisitList | null>(null);

  useEffect(() => {
    let cancelled = false;

    const applyOverview = (overview: LeagueOverview) => {
      if (cancelled) return;
      setLeague(overview.league);
      setLeagueContext(overview.context);
      setStandings(overview.standings);
      setGameState(overview.progress);
      setLastRoundResults(overview.lastMatchday.map(matchToResult));
      setNextRoundMatches(overview.nextMatchday.map(matchToResult));
      setLastRound(
        overview.lastRound ?? overview.lastMatchday[0]?.round ?? null,
      );
      setNextRound(
        overview.nextRound ?? overview.nextMatchday[0]?.round ?? null,
      );
      setCachedEntry(
        `league:info:${leagueId}`,
        overview.league,
        LEAGUE_CACHE_TTL.league.staleTimeMs,
        LEAGUE_CACHE_TTL.league.gcTimeMs,
      );
      if (overview.hasLiveMatch) {
        setCachedEntry(
          `league:overview:${leagueId}`,
          overview,
          15_000,
          60_000,
        );
      }
    };

    const overviewCacheHit = getCachedEntry<LeagueOverview>(
      `league:overview:${leagueId}`,
    );
    if (overviewCacheHit) {
      applyOverview(overviewCacheHit.data);
      setIsLoading(false);
    } else {
      setIsLoading(true);
    }

    const newsCacheKey = `league:news:${leagueId}:current:10`;
    const newsCacheHit = getCachedEntry<{ items: LeagueNewsItem[]; total: number }>(
      newsCacheKey,
    );
    if (newsCacheHit) {
      setLeagueNews(newsCacheHit.data.items);
      setNewsTotal(newsCacheHit.data.total);
      setIsNewsLoading(false);
    } else {
      setIsNewsLoading(true);
    }

    const visitsCacheKey = `visits:league:${leagueId}`;
    const visitsCacheHit = getCachedEntry<VisitList>(visitsCacheKey);
    if (visitsCacheHit) {
      setVisits(visitsCacheHit.data);
    }

    // 1. Core overview (single request replaces 5 blocking requests)
    fetchCached(
      `league:overview:${leagueId}`,
      () => api.leagues.getOverview(leagueId),
      {
        ...LEAGUE_CACHE_TTL.overview,
        onRevalidate: applyOverview,
      },
    )
      .then(applyOverview)
      .catch((error) => {
        console.error("[LeaguePage] Failed to fetch league overview:", error);
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    // 2. News feed (parallel & non-blocking)
    fetchCached(
      newsCacheKey,
      () =>
        api.news.getLeagueNews(leagueId, {
          season: "current",
          limit: 10,
        }),
      {
        ...LEAGUE_CACHE_TTL.news,
        onRevalidate: (fresh) => {
          if (cancelled) return;
          setLeagueNews(fresh?.items ?? []);
          setNewsTotal(fresh?.total ?? fresh?.items?.length ?? 0);
        },
      },
    )
      .then((newsData) => {
        if (cancelled) return;
        setLeagueNews(newsData?.items ?? []);
        setNewsTotal(newsData?.total ?? newsData?.items?.length ?? 0);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setIsNewsLoading(false);
      });

    // 3. Visits (parallel & non-blocking decoration)
    fetchCached(
      visitsCacheKey,
      () => api.visits.list("league", leagueId),
      {
        ...LEAGUE_CACHE_TTL.visits,
        onRevalidate: (fresh) => {
          if (!cancelled) setVisits(fresh);
        },
      },
    )
      .then((visitsData) => {
        if (!cancelled) setVisits(visitsData);
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, [leagueId]);

  /**
   * The standings' promotion / relegation cut-offs. `tierCount` comes from
   * the context endpoint, so the top flight can be told apart from a middle
   * division — without it, position 1 would be painted as a promotion even
   * where there is nothing to be promoted to.
   */
  const zoneModel = useMemo<LeagueZoneModel | null>(() => {
    if (!league) return null;
    return {
      tier: league.tier,
      tierCount: leagueContext?.tierCount ?? league.tier,
      maxTeams: league.maxTeams ?? 16,
      promotionSlots: league.promotionSlots ?? 1,
      playoffSlots: league.playoffSlots ?? 4,
      relegationSlots: league.relegationSlots ?? 4,
    };
  }, [league, leagueContext]);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <AppIcon name="progress_activity" className="text-4xl text-primary animate-spin" />
      </div>
    );
  }

  // From the fixture list, not a constant. This was a hardcoded 16 while
  // the page also passed a global matchday index (up to 30) as the current
  // value, so it rendered "Round 30 / 16" and a 100% progress bar.
  const matchdayCount = gameState?.total ?? 0;
  const matchdaysPlayed = gameState?.completed ?? 0;

  return (
    <div className="p-6 md:p-8 space-y-6 max-w-[1600px] mx-auto w-full">
      {/* League hero */}
      <LeagueHeader
        leagueName={league?.name || 'League'}
        season={gameState?.season || 0}
        matchweek={Math.max(1, gameState?.current ?? 1)}
        totalMatchweeks={matchdayCount}
        matchdaysPlayed={matchdaysPlayed}
        locale={locale}
        context={leagueContext}
      />

      {/* Matchday pair · the tables · who stopped by. The page is allowed past
          1280 so the left pair keeps its width once the rail takes a share;
          the standings column gives some up and its rows are tighter, since a
          table of sixteen is scanned by rank, not read line by line. */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-10">
        <div className="lg:col-span-4">
          <LeftColumn
            news={leagueNews}
            newsTotal={newsTotal}
            isNewsLoading={isNewsLoading}
            leagueId={leagueId}
            lastRound={lastRound}
            nextRound={nextRound}
            lastRoundResults={lastRoundResults}
            nextRoundMatches={nextRoundMatches}
            userTeamId={userTeam?.id}
            locale={locale}
          />
        </div>
        <div className="lg:col-span-4">
          <RightColumn
            standings={standings}
            userTeamId={userTeam?.id}
            locale={locale}
            leagueId={leagueId}
            zones={zoneModel}
          />
        </div>
        <aside className="lg:col-span-2 space-y-6">
          <LeagueMoreInfo locale={locale} leagueId={leagueId} />
          <GlassPanel className="overflow-hidden">
            <VisitorsPanel visits={visits} subjectType="league" />
          </GlassPanel>
        </aside>
      </div>

      <VisitTracker subjectType="league" subjectId={leagueId} />
    </div>
  );
}

function LeaguePageLoading() {
  return (
    <div className="flex items-center justify-center h-full">
      <AppIcon name="progress_activity" className="text-4xl text-primary animate-spin" />
    </div>
  );
}

export default function LeaguePageWrapper() {
  return (
    <Suspense fallback={null}>
      <LeaguePage />
    </Suspense>
  );
}
