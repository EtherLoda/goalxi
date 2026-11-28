"use client";

import { AppIcon } from "@/components/icons/AppIcon";
import type { MaterialIconName } from "@/components/icons/AppIcon";
import { clsx } from "clsx";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import {
  api,
  type League,
  type LeagueBoard,
  type LeagueBoardMetric,
} from "@/lib/api";
import {
  fetchCached,
  getCachedEntry,
  invalidateCache,
  LEAGUE_CACHE_TTL,
} from "@/lib/client-cache";
import { useAuth } from "@/contexts/AuthContext";

const METRICS: LeagueBoardMetric[] = [
  "goals",
  "assists",
  "saves",
  "tackles",
];

const ICON: Record<LeagueBoardMetric, MaterialIconName> = {
  goals: "sports_soccer",
  assists: "sports_handshake",
  saves: "back_hand",
  tackles: "sports_boot",
  cards: "workspace_premium",
};

/**
 * One board, whole.
 *
 * The data page ships ten names per board because that is what a card holds.
 * A manager who wants to see the rest — or check where somebody sits on the
 * fringes of the top ten — lands here. Same season resolution as the summary
 * page: the server decides when the URL does not say.
 */
export default function LeagueBoardPage() {
  const t = useTranslations();
  const params = useParams();
  const router = useRouter();
  const leagueId = params.id as string;
  const locale = (params.locale as string) || "en";
  const rawMetric = params.metric as string;
  const metric = METRICS.includes(rawMetric as LeagueBoardMetric)
    ? (rawMetric as LeagueBoardMetric)
    : null;
  const { team } = useAuth();

  const [league, setLeague] = useState<League | null>(null);
  const [board, setBoard] = useState<LeagueBoard | null>(null);
  const [season, setSeason] = useState<number | null>(null);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!metric) router.replace(`/${locale}/league/${leagueId}/stats`);
  }, [metric, locale, leagueId, router]);

  useEffect(() => {
    let cancelled = false;
    const infoKey = `league:info:${leagueId}`;
    const hit = getCachedEntry<League>(infoKey);
    if (hit) setLeague(hit.data);

    fetchCached(infoKey, () => api.leagues.getById(leagueId), {
      ...LEAGUE_CACHE_TTL.league,
      onRevalidate: (data) => {
        if (!cancelled) setLeague(data);
      },
    })
      .then((data) => {
        if (!cancelled) setLeague(data);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [leagueId]);

  useEffect(() => {
    if (!metric) return;
    let cancelled = false;
    const cacheKey = `league:board:${leagueId}:${metric}:s${season ?? "current"}`;
    const isHistorical =
      season != null &&
      board?.seasons?.[0] != null &&
      season < board.seasons[0];
    const ttl = isHistorical
      ? LEAGUE_CACHE_TTL.statsHistory
      : LEAGUE_CACHE_TTL.statsCurrent;

    const applyData = (data: LeagueBoard) => {
      if (cancelled) return;
      setBoard(data);
      setFailed(false);
      setPending(false);
      setSeason((current) => current ?? data.season);
    };

    const hit = getCachedEntry<LeagueBoard>(cacheKey);
    if (hit) applyData(hit.data);

    fetchCached(
      cacheKey,
      () =>
        api.leagues.getStatsBoard(
          leagueId,
          metric,
          season == null ? undefined : { season },
        ),
      {
        ...ttl,
        onRevalidate: applyData,
      },
    )
      .then(applyData)
      .catch(() => {
        if (cancelled) return;
        setFailed(true);
        setPending(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leagueId, metric, season, attempt]);

  if (!metric) return null;

  const rows = board
    ? board.metric === "cards"
      ? board.cardEntries
      : board.entries
    : [];
  const isCards = board?.metric === "cards";

  return (
    <div className="p-6 md:p-8 space-y-6 max-w-[1000px] mx-auto w-full">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <Link
          href={`/${locale}/league/${leagueId}/stats`}
          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full glass-panel border border-white/10 font-label text-[10px] font-black uppercase tracking-[0.2em] text-on-surface-variant hover:text-on-surface hover:border-white/20 transition-colors"
        >
          <AppIcon name="arrow_back" className="text-base" />
          <span>{t("league.stats.board.back")}</span>
        </Link>

        <div className="text-right">
          <span className="block font-label text-[10px] font-black uppercase tracking-[0.3em] text-primary">
            {league?.name || t("league.hero.kicker")}
          </span>
          <h1 className="font-headline text-3xl md:text-4xl font-black tracking-tighter text-on-surface uppercase italic leading-none mt-1">
            {t(`league.stats.boards.${metric}`)}
          </h1>
        </div>
      </div>

      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <AppIcon name={ICON[metric]} className="text-base text-primary" />
          {board && (
            <span className="font-label text-[10px] uppercase tracking-[0.15em] text-on-surface-variant/60">
              {t("league.stats.board.caption", { count: board.total })}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {board && board.seasons.length > 1 && (
            <label className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full glass-panel border border-white/10">
              <span className="font-label text-[9px] font-black uppercase tracking-[0.18em] text-on-surface-variant/70">
                {t("league.stats.season")}
              </span>
              <select
                value={season ?? board.season}
                onChange={(event) => {
                  setPending(true);
                  setSeason(Number(event.target.value));
                }}
                className="bg-transparent font-label text-[10px] font-black uppercase tracking-[0.1em] text-on-surface outline-none"
              >
                {board.seasons.map((entry) => (
                  <option key={entry} value={entry} className="bg-ink-900">
                    {t("league.stats.seasonOption", { season: entry })}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      </div>

      {failed ? (
        <div className="glass-panel rounded-2xl border border-white/5 py-14 flex flex-col items-center gap-3">
          <AppIcon
            name="wifi_off"
            className="text-3xl text-on-surface-variant"
          />
          <p className="font-headline text-sm font-black text-on-surface">
            {t("league.stats.error.title")}
          </p>
          <p className="font-body text-xs text-on-surface-variant max-w-sm text-center">
            {t("league.stats.error.desc")}
          </p>
          <button
            type="button"
            onClick={() => {
              invalidateCache(`league:board:${leagueId}:${metric}`);
              setPending(true);
              setFailed(false);
              setAttempt((value) => value + 1);
            }}
            className="mt-1 inline-flex items-center gap-1.5 h-8 px-4 rounded-full bg-primary text-on-primary font-label text-[10px] font-black uppercase tracking-[0.15em]"
          >
            <AppIcon name="refresh" className="text-base" />
            {t("league.stats.error.retry")}
          </button>
        </div>
      ) : !board ? (
        <div className="glass-panel rounded-2xl border border-white/5 py-16 flex items-center justify-center">
          <span
            className="inline-block h-6 w-6 rounded-full border-2 border-white/15 border-t-primary animate-spin"
            aria-hidden
          />
        </div>
      ) : rows.length === 0 ? (
        <div className="glass-panel rounded-2xl border border-white/5 py-14 text-center font-body text-xs text-on-surface-variant/70">
          {t("league.stats.board.empty")}
        </div>
      ) : (
        <div
          className={clsx(
            "glass-panel rounded-2xl border border-white/5 overflow-hidden",
            pending && "opacity-60 transition-opacity",
          )}
        >
          <div className="grid grid-cols-[34px_1fr_auto] items-center gap-3 px-4 py-2 border-b border-white/5 font-label text-[9px] font-black uppercase tracking-[0.15em] text-on-surface-variant/60">
            <span>{t("league.stats.board.rank")}</span>
            <span>{t("league.stats.board.player")}</span>
            <span className="text-right">
              {isCards
                ? t("league.stats.board.cards")
                : t("league.stats.board.value")}
            </span>
          </div>

          <ol>
            {rows.map((row, index) => {
              const mine = !!team?.id && row.teamId === team.id;
              return (
                <li
                  key={row.playerId}
                  className={clsx(
                    "grid grid-cols-[34px_1fr_auto] items-center gap-3 px-4 py-2 border-t border-white/[0.04] first:border-t-0",
                    mine && "bg-primary/[0.07]",
                  )}
                >
                  <span className="font-label text-[10px] tabular-nums text-on-surface-variant/50">
                    {index + 1}
                  </span>
                  <span className="min-w-0">
                    <Link
                      href={`/${locale}/players/${row.playerId}`}
                      className="block truncate font-body text-xs font-semibold text-on-surface hover:text-primary transition-colors"
                    >
                      {row.name}
                    </Link>
                    <span className="block truncate font-label text-[10px] text-on-surface-variant/70">
                      {row.teamId && row.teamName ? (
                        <Link
                          href={`/${locale}/teams/${row.teamId}`}
                          className="hover:text-primary transition-colors"
                        >
                          {row.teamName}
                        </Link>
                      ) : (
                        row.teamName
                      )}
                    </span>
                  </span>
                  {isCards ? (
                    <CardTally row={row as { yellow: number; red: number }} />
                  ) : (
                    <span className="flex items-baseline gap-2">
                      <span className="font-label text-[10px] tabular-nums text-on-surface-variant/60">
                        {"appearances" in row
                          ? `${row.appearances} ${t("league.stats.board.appearances")}`
                          : ""}
                      </span>
                      <span className="font-headline text-sm font-black tabular-nums text-on-surface">
                        {"value" in row ? row.value : ""}
                      </span>
                    </span>
                  )}
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </div>
  );
}

function CardTally({ row }: { row: { yellow: number; red: number } }) {
  const t = useTranslations("league.stats");

  return (
    <span className="flex items-center gap-1 font-label text-[10px] font-black tabular-nums">
      <span
        className="inline-flex h-4 min-w-4 items-center justify-center rounded bg-tertiary/15 px-1 text-tertiary"
        title={t("cards.yellow")}
      >
        {row.yellow}
      </span>
      <span
        className="inline-flex h-4 min-w-4 items-center justify-center rounded bg-error/15 px-1 text-error"
        title={t("cards.red")}
      >
        {row.red}
      </span>
    </span>
  );
}
