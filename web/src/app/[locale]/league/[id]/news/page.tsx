"use client";

import { AppIcon, type MaterialIconName } from "@/components/icons/AppIcon";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { clsx } from "clsx";
import { api, type League, type LeagueNewsItem } from "@/lib/api";
import {
  fetchCached,
  getCachedEntry,
  LEAGUE_CACHE_TTL,
} from "@/lib/client-cache";
import { NewsCard } from "@/components/league/RecentEvents";

/** League news expires after 14 days (server-side); one request holds it all. */
const FEED_LIMIT = 500;

type TypeFilter = "ALL" | LeagueNewsItem["type"];

const TYPE_FILTERS: {
  value: TypeFilter;
  icon: MaterialIconName;
  labelKey: string;
}[] = [
  { value: "ALL", icon: "filter_list", labelKey: "league.news.all" },
  { value: "TRANSFER", icon: "swap_horiz", labelKey: "league.recentEvents.types.transfer" },
  { value: "NEW_MANAGER", icon: "person_add", labelKey: "league.recentEvents.types.managerChange" },
  { value: "PROMOTION", icon: "north", labelKey: "league.recentEvents.types.promotion" },
  { value: "RELEGATION", icon: "south", labelKey: "league.recentEvents.types.relegation" },
];

function LeagueNewsContent() {
  const t = useTranslations();
  const router = useRouter();
  const params = useParams();
  const leagueId = params.id as string;
  const locale = (params.locale as string) || "en";

  const [league, setLeague] = useState<League | null>(null);
  const [items, setItems] = useState<LeagueNewsItem[] | null>(null);
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("ALL");
  const [isBooting, setIsBooting] = useState(true);
  const [isLoadingItems, setIsLoadingItems] = useState(false);

  // League + the last 14 days of news (2026-11-24: no season picker).
  useEffect(() => {
    let cancelled = false;
    const infoKey = `league:info:${leagueId}`;
    const newsKey = `league:news:${leagueId}:all:${FEED_LIMIT}`;

    const infoHit = getCachedEntry<League>(infoKey);
    if (infoHit) setLeague(infoHit.data);

    const newsHit = getCachedEntry<{ items: LeagueNewsItem[]; total: number }>(
      newsKey,
    );
    if (newsHit) {
      setItems(newsHit.data.items);
      setIsLoadingItems(false);
      setIsBooting(false);
    } else {
      setIsLoadingItems(true);
    }

    Promise.all([
      fetchCached(infoKey, () => api.leagues.getById(leagueId), {
        ...LEAGUE_CACHE_TTL.league,
        onRevalidate: (d) => !cancelled && setLeague(d),
      }).catch(() => null),
      fetchCached(
        newsKey,
        () => api.news.getLeagueNews(leagueId, { limit: FEED_LIMIT }),
        {
          ...LEAGUE_CACHE_TTL.news,
          onRevalidate: (res) => {
            if (!cancelled) setItems(res?.items ?? []);
          },
        },
      ).catch(() => null),
    ])
      .then(([leagueData, res]) => {
        if (cancelled) return;
        setLeague(leagueData);
        setItems(res?.items ?? []);
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoadingItems(false);
          setIsBooting(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [leagueId]);

  // Per-type counts drive the chips; empty types are hidden, not greyed.
  const counts = useMemo(() => {
    const c: Record<string, number> = { ALL: items?.length ?? 0 };
    for (const it of items ?? []) c[it.type] = (c[it.type] ?? 0) + 1;
    return c;
  }, [items]);

  const visible = useMemo(
    () =>
      (items ?? []).filter((it) => typeFilter === "ALL" || it.type === typeFilter),
    [items, typeFilter],
  );

  const now = new Date();

  if (isBooting) return <Loading full />;

  return (
    <div className="p-6 md:p-8 space-y-6 max-w-4xl mx-auto w-full">
      {/* Header strip — mirrors the history page */}
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <button
          type="button"
          onClick={() => router.push(`/${locale}/league/${leagueId}`)}
          className={clsx(
            "inline-flex items-center gap-1.5 h-8 px-3 rounded-full",
            "glass-panel border border-white/10",
            "font-label text-[10px] font-black uppercase tracking-[0.2em]",
            "text-on-surface-variant hover:text-on-surface hover:border-white/20",
            "transition-colors",
          )}
        >
          <AppIcon name="arrow_back" className="text-base" />
          <span>{t("common.back")}</span>
        </button>

        <div className="text-right">
          <span className="block font-label text-[10px] font-black uppercase tracking-[0.3em] text-primary">
            {league?.name || t("league.hero.kicker")}
          </span>
          <h1 className="font-headline text-3xl md:text-4xl font-black tracking-tighter text-on-surface uppercase italic leading-none mt-1">
            {t("league.news.title")}
          </h1>
          <p className="font-body text-sm text-on-surface-variant mt-2">
            {t("league.news.subtitle")}
          </p>
        </div>
      </div>

      {/* Feed */}
      <section className="glass-panel rounded-2xl p-4 md:p-5 space-y-4">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-1 rounded-xl bg-white/[0.04] p-1 overflow-x-auto">
            {TYPE_FILTERS.filter(
              (f) => f.value === "ALL" || (counts[f.value] ?? 0) > 0,
            ).map((f) => {
              const active = typeFilter === f.value;
              return (
                <button
                  key={f.value}
                  type="button"
                  onClick={() => setTypeFilter(f.value)}
                  aria-pressed={active}
                  className={clsx(
                    "shrink-0 inline-flex h-7 items-center gap-1 rounded-lg px-2.5",
                    "font-label text-[10px] font-black uppercase tracking-[0.14em] tabular-nums transition-colors",
                    active
                      ? "bg-white/10 text-on-surface"
                      : "text-on-surface-variant hover:bg-white/[0.06] hover:text-on-surface",
                  )}
                >
                  <AppIcon name={f.icon} className="text-[14px]" />
                  {t(f.labelKey)}
                  <span className="text-on-surface-variant/50">
                    {counts[f.value] ?? 0}
                  </span>
                </button>
              );
            })}
          </div>
          {items && (
            <span className="font-label text-[10px] font-black uppercase tracking-[0.2em] text-on-surface-variant/60 tabular-nums">
              {t("league.news.count", { count: visible.length })}
            </span>
          )}
        </div>

        {isLoadingItems ? (
          <Loading />
        ) : visible.length > 0 ? (
          <div className="space-y-1.5">
            {visible.map((item) => (
              <NewsCard key={item.id} item={item} now={now} />
            ))}
          </div>
        ) : (
          <div className="flex items-center justify-center py-16 px-6">
            <div className="text-center max-w-sm">
              <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-primary/10 border border-primary/20 mb-4">
                <AppIcon name="inbox" className="text-4xl text-primary" />
              </div>
              <p className="font-headline text-base font-black text-on-surface mb-1">
                {t("league.recentEvents.emptyTitle")}
              </p>
              <p className="font-body text-sm text-on-surface-variant">
                {t("league.news.emptyRecent")}
              </p>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

function Loading({ full = false }: { full?: boolean }) {
  return (
    <div
      className={clsx(
        "flex items-center justify-center",
        full ? "min-h-screen" : "py-16",
      )}
    >
      <AppIcon name="progress_activity" className="text-4xl text-primary animate-spin" />
    </div>
  );
}

export default function LeagueNewsPage() {
  return (
    <Suspense fallback={<Loading full />}>
      <LeagueNewsContent />
    </Suspense>
  );
}
