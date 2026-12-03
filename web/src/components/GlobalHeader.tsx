"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { api } from "@/lib/api";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useGameStore } from "@/stores/gameStore";
import { AppIcon } from "@/components/icons/AppIcon";
import { WeatherPill } from "@/components/weather/WeatherPill";
import HeaderClock from "@/components/HeaderClock";
import type { Team } from "@/lib/api";
import { formatDatetime, useTimezone } from "@/lib/format-datetime";
import { clubHref, isViewingOwnTeam, ownDashboardHref } from "@/lib/team-view";

interface GameState {
  season: number;
  week: number;
  /** Whole season length in weeks (regular weeks + the playoff week). */
  seasonLengthWeeks: number;
  /** League-only weeks — kept for callers that exclude the playoff week. */
  regularSeasonWeeks: number;
  /** False before the opening Monday (Pre-Season countdown). */
  started?: boolean;
  /** Explicit phase (`pre_season` | `live`). */
  phase?: "pre_season" | "live";
  /** Server opening instant, ISO (UTC midnight). */
  openedAt?: string | null;
  /** Season 1 Week 1 opening instant, ISO (Monday 00:00 UTC). */
  startsAt?: string;
}

interface GlobalHeaderProps {
  locale: string;
}

export default function GlobalHeader({ locale }: GlobalHeaderProps) {
  const { team, isLoading: authLoading } = useAuth();
  const t = useTranslations("header");
  const router = useRouter();
  const searchParams = useSearchParams();
  const { viewTeamId, setViewTeam, clearViewTeam, teamId, teamName } =
    useGameStore();
  const [gameState, setGameState] = useState<GameState | null>(null);
  const [leagueName, setLeagueName] = useState<string | null>(null);
  const [mailUnreadCount, setMailUnreadCount] = useState(0);
  const [friendPendingCount, setFriendPendingCount] = useState(0);

  // Mail & friend-requests are polled rather than pushed (MVP): 120s is the
  // agreed cadence, plus an immediate refresh when the tab regains focus or
  // a mail/friends page dispatches `goalxi:mail-read` / `goalxi:friends-changed`.
  useEffect(() => {
    let cancelled = false;
    const refreshMail = () => {
      api.mail
        .getUnreadCount()
        .then(({ count }) => {
          if (!cancelled) setMailUnreadCount(count);
        })
        .catch(() => null);
    };
    const refreshFriends = () => {
      api.friends
        .getPendingCount()
        .then(({ count }) => {
          if (!cancelled) setFriendPendingCount(count);
        })
        .catch(() => null);
    };
    const refreshAll = () => {
      refreshMail();
      refreshFriends();
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") refreshAll();
    };
    refreshAll();
    const timer = window.setInterval(refreshAll, 120_000);
    window.addEventListener("goalxi:mail-read", refreshMail);
    window.addEventListener("goalxi:friends-changed", refreshFriends);
    window.addEventListener("focus", refreshAll);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener("goalxi:mail-read", refreshMail);
      window.removeEventListener("goalxi:friends-changed", refreshFriends);
      window.removeEventListener("focus", refreshAll);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  const ownTeamId = team?.id ?? (teamId || null);
  const isViewingMyTeam = isViewingOwnTeam({
    viewTeamId,
    ownTeamId,
    authLoading,
  });

  // The URL owns "whose dashboard is this" — react to query changes, not just
  // the first mount, or a ?team=A -> ?team=B navigation leaves the header
  // showing the previous club.
  const urlTeamIdRaw = searchParams.get("team");
  const urlTeamId = urlTeamIdRaw ? Number(urlTeamIdRaw) : null;
  useEffect(() => {
    if (urlTeamId && Number.isFinite(urlTeamId)) {
      setViewTeam(urlTeamId);
    }
  }, [urlTeamId, setViewTeam]);

  // Fetch viewed team info when viewing another team. State holds only the
  // fetched club; "am I viewing someone else" is derived, so the effect never
  // has to reset state synchronously.
  const [fetchedViewTeam, setFetchedViewTeam] = useState<Team | null>(null);
  useEffect(() => {
    if (isViewingMyTeam || !viewTeamId) return;
    let cancelled = false;
    api.teams
      .getById(viewTeamId)
      .then((t) => {
        if (!cancelled) setFetchedViewTeam(t);
      })
      .catch(() => {
        if (!cancelled) setFetchedViewTeam(null);
      });
    return () => {
      cancelled = true;
    };
  }, [viewTeamId, isViewingMyTeam]);

  const viewedTeam =
    !isViewingMyTeam && fetchedViewTeam?.id === viewTeamId
      ? fetchedViewTeam
      : null;

  // The header chrome describes YOU, never the club you happen to be looking
  // at. `useAuth().team` is your own club; `viewedTeam` is the other one, and
  // it belongs in its own chip so the two can never be confused.
  const ownTeamName = team?.name ?? (teamName || null);

  useEffect(() => {
    api.game.getCurrent().then(setGameState).catch(() => null);
  }, []);

  useEffect(() => {
    const ownLeagueId = team?.leagueId;
    if (ownLeagueId) {
      api.leagues.getById(ownLeagueId).then((league) => setLeagueName(league.name)).catch(() => null);
    }
  }, [team?.leagueId]);

  // From the API, not a literal. This used to be a hardcoded 16, so once
  // the season was compressed to 11 weeks the badge read "MW16/16" for
  // the rest of the season and the progress was meaningless.
  //
  // The denominator is the WHOLE season — `SEASON_LENGTH_WEEKS` = 11, i.e.
  // 10 league matchweeks plus the playoff week — because that is the range
  // `currentSeasonWeek` returns (1..11). Counting to the regular season
  // alone (10) printed "MW11/10" during the playoff week, which reads as an
  // overflow in the one week the badge matters most.
  const totalWeeks = gameState?.seasonLengthWeeks ?? 0;

  const goHome = () => {
    clearViewTeam();
    router.push(ownDashboardHref(locale));
  };

  return (
    <header className="h-16 bg-surface/70 backdrop-blur-2xl border-b border-white/5 flex items-center px-6 relative">
      {/* Left: your league + your club. These are identity, not navigation
          context — showing the browsed club here made the header claim you
          had switched jobs. */}
      <div className="flex items-center gap-6">
        {team?.leagueId && leagueName ? (
          <Link
            href={`/${locale}/league/${team.leagueId}`}
            onClick={() => clearViewTeam()}
            className="font-headline font-black text-sm uppercase tracking-[0.2em] text-primary hover:text-primary/80 transition-colors"
          >
            {leagueName}
          </Link>
        ) : (
          <span className="font-headline font-black text-sm uppercase tracking-[0.2em] text-primary/50">
            League
          </span>
        )}
        <span className="text-on-surface/20">|</span>
        <button
          type="button"
          onClick={goHome}
          title={t("myClub")}
          className="font-headline font-black text-sm uppercase tracking-[0.2em] text-on-surface hover:text-primary transition-colors"
        >
          {ownTeamName || "Team"}
        </button>

        {/* The browsed club, kept clearly separate from your own name and
            always exitable — this is the way back that view mode was missing. */}
        {!isViewingMyTeam && viewTeamId && (
          <span className="flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 pl-3 pr-1 py-1">
            <span className="font-label text-kicker font-black uppercase tracking-widest text-primary/80">
              {t("viewing")}
            </span>
            <Link
              href={clubHref(locale, viewTeamId)}
              className="font-headline text-label font-bold text-on-surface truncate max-w-[160px] hover:text-primary transition-colors"
            >
              {viewedTeam?.name ?? "…"}
            </Link>
            <button
              type="button"
              onClick={goHome}
              aria-label={t("exitView")}
              title={t("exitView")}
              className="w-6 h-6 rounded-full flex items-center justify-center text-primary hover:bg-primary/20 transition-colors"
            >
              <AppIcon name="close" className="text-sm" />
            </button>
          </span>
        )}
      </div>

      {/* Spacer */}
      <div className="flex-1" />

      {/* Right: Season Badge + Icons */}
      <div className="flex items-center gap-4">
        <HeaderClock label={t("beijingTime")} locale={locale} />

        {gameState && (gameState.phase === "pre_season" || gameState.started === false) && gameState.startsAt ? (
          <OpeningCountdown
            startsAt={gameState.startsAt}
            openedAt={gameState.openedAt}
            locale={locale}
          />
        ) : gameState && (
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-surface-container border border-white/5">
            <span className="font-label text-[10px] font-black uppercase tracking-widest text-primary">
              S{gameState.season}
            </span>
            <span className="w-px h-3 bg-white/10" />
            <span className="font-label text-[10px] font-black uppercase tracking-widest text-on-surface-variant">
              MW{gameState.week}/{totalWeeks}
            </span>
          </div>
        )}

        <WeatherPill />

        {/* Market icon */}
        <Link
          href={`/${locale}/transfers`}
          aria-label="Market"
          className="w-9 h-9 rounded-full flex items-center justify-center text-on-surface-variant hover:text-primary hover:bg-white/5 transition-colors"
        >
          <AppIcon name="storefront" />
        </Link>

        {/* Friends icon — opens friends list and pending requests. */}
        <Link
          href={`/${locale}/friends`}
          aria-label={t("friends")}
          title={
            friendPendingCount > 0
              ? t("friendsPending", { count: friendPendingCount })
              : t("friends")
          }
          className="relative w-9 h-9 rounded-full flex items-center justify-center text-on-surface-variant hover:text-primary hover:bg-white/5 transition-colors"
        >
          <AppIcon name="group" />
          {friendPendingCount > 0 && (
            <span className="absolute -right-0.5 -top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-primary px-1 font-label text-[9px] font-black leading-none text-on-primary">
              {friendPendingCount > 99 ? "99+" : friendPendingCount}
            </span>
          )}
        </Link>

        {/* Mail icon — opens the dedicated mailbox. The badge is the real
            unread mail count (0 hides it); Team News keeps its own inbox on
            the dashboard and is intentionally separate. */}
        <Link
          href={`/${locale}/mail`}
          aria-label={t("mail")}
          title={mailUnreadCount > 0 ? t("mailUnread", { count: mailUnreadCount }) : t("mail")}
          className="relative w-9 h-9 rounded-full flex items-center justify-center text-on-surface-variant hover:text-primary hover:bg-white/5 transition-colors"
        >
          <AppIcon name="mail" />
          {mailUnreadCount > 0 && (
            <span className="absolute -right-0.5 -top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-primary px-1 font-label text-[9px] font-black leading-none text-on-primary">
              {mailUnreadCount > 99 ? "99+" : mailUnreadCount}
            </span>
          )}
        </Link>

        {/* Search icon */}
        <Link
          href={`/${locale}/search`}
          aria-label="Search"
          className="w-9 h-9 rounded-full flex items-center justify-center text-on-surface-variant hover:text-primary hover:bg-white/5 transition-colors"
        >
          <AppIcon name="search" />
        </Link>
      </div>
    </header>
  );
}

/**
 * Pre-open badge (2026-11-23): "Season 1 opens <local date/time> · 3d 04h".
 * The date is printed in the user's own timezone; the countdown ticks each
 * minute and reloads the page once the opening passes so every view picks
 * up the live season.
 */
function OpeningCountdown({
  startsAt,
  openedAt,
  locale,
}: {
  startsAt: string;
  openedAt?: string | null;
  locale: string;
}) {
  const t = useTranslations("header");
  const timeZone = useTimezone();
  const [now, setNow] = useState(() => Date.now());
  const target = new Date(startsAt).getTime();

  useEffect(() => {
    const id = window.setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (current >= target) window.location.reload();
    }, 30_000);
    return () => window.clearInterval(id);
  }, [target]);

  const left = Math.max(0, target - now);
  const days = Math.floor(left / 86_400_000);
  const hours = Math.floor((left % 86_400_000) / 3_600_000);
  const minutes = Math.floor((left % 3_600_000) / 60_000);
  const when = formatDatetime(startsAt, { locale, timeZone });
  const countdown =
    days > 0
      ? t("opensInDays", { days, hours })
      : t("opensInHours", { hours, minutes });
  const tooltip = openedAt
    ? t("preSeasonTooltip", {
        opened: formatDatetime(openedAt, { locale, timeZone }),
        when,
      })
    : t("opensAt", { when });

  return (
    <div
      className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-primary/10 border border-primary/30"
      title={tooltip}
    >
      <span className="font-label text-[10px] font-black uppercase tracking-widest text-primary">
        {t("preOpen")}
      </span>
      <span className="w-px h-3 bg-primary/20" />
      <span className="font-label text-[10px] font-bold tracking-wide text-on-surface tabular-nums">
        {t("opensAt", { when })}
      </span>
      <span className="font-label text-[10px] font-black tabular-nums text-primary">{countdown}</span>
    </div>
  );
}

