"use client";

import { AppIcon } from "@/components/icons/AppIcon";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { api, type League, type LeagueStats } from "@/lib/api";
import {
  fetchCached,
  getCachedEntry,
  invalidateCache,
  LEAGUE_CACHE_TTL,
} from "@/lib/client-cache";
import { useAuth } from "@/contexts/AuthContext";
import LeagueStatsBoard from "@/components/league/LeagueStatsBoard";

/**
 * What the season produced: who scored, who saved, which club is efficient.
 *
 * The season in the URL is the season on screen. The server decides which one
 * that is when the URL does not say — it asks the world clock, so a division
 * that only recently opened still lands on the season being played rather
 * than on whatever happens to be in its own tables.
 */
export default function LeagueStatsPage() {
  const t = useTranslations();
  const params = useParams();
  const leagueId = params.id as string;
  const locale = (params.locale as string) || "en";
  const { team } = useAuth();

  const [league, setLeague] = useState<League | null>(null);
  const [stats, setStats] = useState<LeagueStats | null>(null);
  const [season, setSeason] = useState<number | null>(null);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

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
    let cancelled = false;
    const cacheKey = `league:stats:${leagueId}:s${season ?? "current"}`;
    const isHistorical =
      season != null &&
      stats?.seasons?.[0] != null &&
      season < stats.seasons[0];
    const ttl = isHistorical
      ? LEAGUE_CACHE_TTL.statsHistory
      : LEAGUE_CACHE_TTL.statsCurrent;

    const applyData = (data: LeagueStats) => {
      if (cancelled) return;
      setStats(data);
      setFailed(false);
      setPending(false);
      // The first payload carries the server's idea of the current season;
      // that is what the selector should show as selected.
      setSeason((current) => current ?? data.season);
    };

    const hit = getCachedEntry<LeagueStats>(cacheKey);
    if (hit) applyData(hit.data);

    fetchCached(
      cacheKey,
      () =>
        api.leagues.getStats(leagueId, season == null ? undefined : { season }),
      {
        ...ttl,
        onRevalidate: applyData,
      },
    )
      .then(applyData)
      .catch(() => {
        // A dead API used to leave the spin animation forever, which reads as
        // "still loading" rather than "nothing came back". Say what happened
        // and offer the retry that a manager would otherwise do by hand.
        if (cancelled) return;
        setFailed(true);
        setPending(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leagueId, season, attempt]);

  return (
    <div className="p-6 md:p-8 space-y-6 max-w-[1280px] mx-auto w-full">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <Link
          href={`/${locale}/league/${leagueId}`}
          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full glass-panel border border-white/10 font-label text-[10px] font-black uppercase tracking-[0.2em] text-on-surface-variant hover:text-on-surface hover:border-white/20 transition-colors"
        >
          <AppIcon name="arrow_back" className="text-base" />
          <span>{t("common.back")}</span>
        </Link>

        <div className="text-right">
          <span className="block font-label text-[10px] font-black uppercase tracking-[0.3em] text-primary">
            {league?.name || t("league.hero.kicker")}
          </span>
          <h1 className="font-headline text-3xl md:text-4xl font-black tracking-tighter text-on-surface uppercase italic leading-none mt-1">
            {t("league.moreInfo.statistics")}
          </h1>
        </div>
      </div>

      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <AppIcon name="leaderboard" className="text-base text-primary" />
          <span className="font-label text-[10px] font-black uppercase tracking-[0.25em] text-on-surface-variant">
            {t("league.stats.kicker")}
          </span>
        </div>

        {stats && stats.seasons.length > 0 && (
          <label className="inline-flex items-center gap-2">
            <span className="font-label text-[10px] uppercase tracking-[0.15em] text-on-surface-variant/60">
              {t("league.stats.season")}
            </span>
            <select
              value={season ?? stats.season}
              onChange={(event) => {
                // Dim the board while the new season is on its way; the set
                // happens in the handler rather than in the effect so the
                // render pass stays pure.
                setPending(true);
                setFailed(false);
                setSeason(Number(event.target.value));
              }}
              disabled={stats.seasons.length < 2}
              className="h-8 rounded-full glass-panel border border-white/10 bg-transparent px-3 font-label text-[11px] font-black text-on-surface outline-none focus:border-primary/40 disabled:opacity-60"
            >
              {stats.seasons.map((value) => (
                <option key={value} value={value} className="bg-ink-900">
                  {t("league.stats.seasonOption", { season: value })}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {stats === null ? (
        failed ? (
          <div className="glass-panel rounded-2xl flex items-center justify-center border border-white/5 py-16">
            <div className="text-center max-w-sm">
              <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-error/10 border border-error/20 mb-4">
                <AppIcon name="wifi_off" className="text-4xl text-error" />
              </div>
              <p className="font-headline text-sm font-black text-on-surface mb-1">
                {t("league.stats.error.title")}
              </p>
              <p className="font-body text-xs text-on-surface-variant mb-4">
                {t("league.stats.error.desc")}
              </p>
              <button
                type="button"
                onClick={() => {
                  invalidateCache(`league:stats:${leagueId}`);
                  setFailed(false);
                  setAttempt((value) => value + 1);
                }}
                className="inline-flex h-8 items-center gap-1.5 rounded-full border border-white/10 px-3 font-label text-[10px] font-black uppercase tracking-[0.2em] text-on-surface hover:border-primary/40 hover:text-primary transition-colors"
              >
                <AppIcon name="refresh" className="text-base" />
                {t("league.stats.error.retry")}
              </button>
            </div>
          </div>
        ) : (
          <div className="glass-panel rounded-2xl p-12 flex items-center justify-center">
            <AppIcon
              name="progress_activity"
              className="text-4xl text-primary animate-spin"
            />
          </div>
        )
      ) : (
        <div
          className={
            pending ? "opacity-60 transition-opacity" : "transition-opacity"
          }
        >
          <LeagueStatsBoard
            stats={stats}
            locale={locale}
            leagueId={leagueId}
            userTeamId={team?.id}
          />
        </div>
      )}
    </div>
  );
}
