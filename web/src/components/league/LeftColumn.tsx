"use client";

import RecentEvents from "./RecentEvents";
import MatchweekResults from "./MatchweekResults";
import type { LeagueNewsItem } from "@/lib/api";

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

interface LeftColumnProps {
  news: LeagueNewsItem[];
  /** Season-wide item count, for the "view all" link. */
  newsTotal?: number;
  isNewsLoading?: boolean;
  leagueId: number | string;
  /** Season round number of the last completed matchday, or null pre-kickoff. */
  lastRound: number | null;
  /** Season round number of the next scheduled matchday, or null when finished. */
  nextRound: number | null;
  lastRoundResults: MatchResult[];
  nextRoundMatches: MatchResult[];
  userTeamId?: number | null;
  /** Locale for the tactics entry href. */
  locale: string;
}

export default function LeftColumn({
  news,
  newsTotal,
  isNewsLoading,
  leagueId,
  lastRound,
  nextRound,
  lastRoundResults,
  nextRoundMatches,
  userTeamId,
  locale,
}: LeftColumnProps) {
  return (
    <div className="space-y-6">
      <MatchweekResults
        lastRound={lastRound}
        nextRound={nextRound}
        lastRoundResults={lastRoundResults}
        nextRoundMatches={nextRoundMatches}
        userTeamId={userTeamId}
        locale={locale}
      />
      <RecentEvents
        news={news}
        total={newsTotal}
        leagueId={leagueId}
        isLoading={isNewsLoading}
      />
    </div>
  );
}
