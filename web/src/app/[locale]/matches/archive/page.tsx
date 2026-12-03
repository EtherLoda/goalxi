"use client";

import { AppIcon } from "@/components/icons/AppIcon";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { useParams, useSearchParams } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { api, MATCH_STATUS, type Match, type Team } from "@/lib/api";
import Link from "next/link";
import { clsx } from "clsx";
import { FormChipStrip, type FormResult } from "@/components/match/FormChipStrip";
import MatchTypeBadge from "@/components/match/MatchTypeBadge";
import { useGameStore } from "@/stores/gameStore";
import { isViewingOwnTeam } from "@/lib/team-view";

interface MatchWithResult extends Match {
  result?: "W" | "D" | "L" | null;
  isUserHome?: boolean;
}

function ArchivedMatchesContent() {
  const { team: myTeam, isLoading: authLoading } = useAuth();
  const params = useParams();
  const searchParams = useSearchParams();
  const locale = (params.locale as string) || "en";
  const t = useTranslations('matches.archivePage');
  const format = useFormatter();
  const tSections = useTranslations('matches.sections');
  const tVerdict = useTranslations('matches.verdict');
  const tFilter = useTranslations('matches.filter');
  const tCommon = useTranslations('common');
  const { viewTeamId, setViewTeam, teamId: storeTeamId } = useGameStore();

  useEffect(() => {
    const raw = searchParams.get("team");
    const urlTeamId = raw ? Number(raw) : null;
    if (!urlTeamId || !Number.isFinite(urlTeamId)) return;
    if (urlTeamId !== useGameStore.getState().viewTeamId) {
      setViewTeam(urlTeamId);
    }
  }, [searchParams, setViewTeam]);

  const ownTeamId = myTeam?.id || storeTeamId || null;
  const myTeamFlag = isViewingOwnTeam({
    viewTeamId,
    ownTeamId,
    authLoading,
  });

  const [viewedTeam, setViewedTeam] = useState<Team | null>(null);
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

  const resolvedViewedTeam =
    !myTeamFlag && viewedTeam?.id === viewTeamId ? viewedTeam : null;
  const currentTeam = myTeamFlag ? myTeam : resolvedViewedTeam;

  const [currentSeason, setCurrentSeason] = useState<number>(1);
  const [selectedSeason, setSelectedSeason] = useState<number>(1);
  const [seasons, setSeasons] = useState<number[]>([1]);
  const [matches, setMatches] = useState<MatchWithResult[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  /**
   * Type filter for the match log. `null` = show all (default).
   * The KPI strip + form chips stay unfiltered (season totals
   * span both types) — only the row list is narrowed.
   */
  const [typeFilter, setTypeFilter] = useState<"all" | "league" | "cup">(
    "all",
  );

  const filteredMatches = useMemo(() => {
    if (typeFilter === "all") return matches;
    return matches.filter((m) => m.type === typeFilter);
  }, [matches, typeFilter]);

  useEffect(() => {
    api.game
      .getCurrent()
      .then((current) => {
        setCurrentSeason(current.season);
        setSelectedSeason(current.season);
        const seasonOptions = Array.from(
          { length: current.season },
          (_, i) => current.season - i,
        );
        setSeasons(seasonOptions);
      })
      .catch(console.error);
  }, []);

  useEffect(() => {
    if (!currentTeam?.id || !selectedSeason) return;
    let cancelled = false;

    const fetchMatches = async () => {
      setIsLoading(true);
      try {
        const completedData = await api.matches.getByTeam(currentTeam.id, {
          status: MATCH_STATUS.COMPLETED,
          season: selectedSeason,
        });
        if (cancelled) return;

        const processedMatches = (completedData?.data || [])
          .sort(
            (a: Match, b: Match) =>
              new Date(b.scheduledAt).getTime() -
              new Date(a.scheduledAt).getTime(),
          )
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

        setMatches(processedMatches);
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
  }, [currentTeam?.id, selectedSeason]);

  const formatDate = (dateStr: string) => {
    const date = new Date(dateStr);
    return format.dateTime(date, {
      weekday: "short",
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  };

  const isHomeMatch = (match: MatchWithResult) =>
    match.homeTeamId === currentTeam?.id;

  const stats = {
    total: matches.length,
    wins: matches.filter((m) => m.result === "W").length,
    draws: matches.filter((m) => m.result === "D").length,
    losses: matches.filter((m) => m.result === "L").length,
  };

  // Recent form chips for the hero (oldest → newest)
  const formResults: FormResult[] = matches
    .slice()
    .reverse()
    .map((m) => m.result ?? 'pending');

  const points = stats.wins * 3 + stats.draws;
  const isCurrentSeason = selectedSeason === currentSeason;
  const backHref =
    !myTeamFlag && viewTeamId
      ? `/${locale}/matches?team=${viewTeamId}`
      : `/${locale}/matches`;

  return (
    <div className="p-6 md:p-8 space-y-8 max-w-6xl mx-auto w-full">
      {/* Page Header */}
      <header className="flex flex-col gap-4">
        <div className="flex items-center gap-4">
          <Link
            href={backHref}
            className="group inline-flex items-center justify-center w-10 h-10 rounded-full glass-panel hover:border-white/20 transition-all"
            aria-label="Back to Matches"
          >
            <AppIcon name="arrow_back" className="text-[18px] text-on-surface-variant group-hover:text-primary transition-colors" />
          </Link>
          <div>
            <span className="font-label text-[10px] font-black uppercase tracking-[0.3em] text-primary">
              {!myTeamFlag && currentTeam?.name ? `${currentTeam.name} · ${t('kicker')}` : t('kicker')}
            </span>
            <h1 className="font-headline text-4xl md:text-5xl font-black tracking-tighter text-on-surface uppercase italic mt-1">
              {t('title')}
            </h1>
          </div>
        </div>

        {/* Season segmented control */}
        {seasons.length > 1 && (
          <div className="glass-panel rounded-full p-1 inline-flex items-center gap-1 self-start">
            {seasons.map((season) => {
              const active = selectedSeason === season;
              return (
                <button
                  key={season}
                  onClick={() => setSelectedSeason(season)}
                  className={clsx(
                    'inline-flex items-center gap-1.5 h-8 px-4 rounded-full',
                    'font-headline text-[11px] font-black uppercase tracking-[0.2em]',
                    'transition-all',
                    active
                      ? 'bg-primary text-on-primary shadow-[0_0_14px_rgba(0,228,121,0.45)]'
                      : 'text-on-surface-variant hover:text-on-surface',
                  )}
                >
                  <AppIcon name={active ? 'check_circle' : 'history'} className="text-[14px]" />
                  {t('season', { season })}
                </button>
              );
            })}
          </div>
        )}
      </header>

      {/* Season Hero — large season number + KPI strip */}
      <section className="grid grid-cols-1 lg:grid-cols-5 gap-4">
        {/* Season title card */}
        <div className="glass-panel rounded-2xl p-6 lg:col-span-2 flex flex-col justify-between relative overflow-hidden">
          <div
            className="absolute -top-12 -right-12 w-40 h-40 rounded-full opacity-20 blur-3xl pointer-events-none"
            style={{ background: currentTeam?.jerseyColorPrimary || '#00E479' }}
            aria-hidden
          />
          <div className="relative z-10">
            <p className="font-label text-[10px] uppercase tracking-[0.3em] text-primary font-black">
              {isCurrentSeason ? t('currentSeason') : t('pastSeason')}
            </p>
            <div className="flex items-baseline gap-2 mt-2">
              <span className="font-headline text-7xl md:text-8xl font-black tracking-tighter text-on-surface">
                S{selectedSeason}
              </span>
            </div>
            <p className="font-body text-sm text-on-surface-variant mt-2">
              {tCommon('match', { count: stats.total })} ·
              {' '}
              <span className="text-primary font-bold">{points}</span> {t('pointsShort')}
            </p>
          </div>
          {/* Form chip strip */}
          {formResults.length > 0 && (
            <div className="relative z-10 mt-4 pt-4 border-t border-white/5">
              <p className="font-label text-[9px] uppercase tracking-[0.25em] text-primary font-black mb-2">
                {t('seasonForm')}
              </p>
              <FormChipStrip results={formResults} />
            </div>
          )}
        </div>

        {/* KPI cards — Wins / Draws / Losses / Total */}
        <div className="lg:col-span-3 grid grid-cols-2 md:grid-cols-4 gap-3">
          <KpiCard label={t('played')} value={stats.total} accent="default" />
          <KpiCard label={t('wins')} value={stats.wins} accent="primary" />
          <KpiCard label={t('draws')} value={stats.draws} accent="muted" />
          <KpiCard label={t('losses')} value={stats.losses} accent="error" />
        </div>
      </section>

      {/* Matches List */}
      <section>
        <div className="flex items-center gap-2 px-1 mb-3">
          <h2 className="font-headline text-xs font-black uppercase tracking-[0.25em] text-primary flex items-center gap-2">
            <AppIcon name="history" className="text-base" />
            {tSections('matchLog')}
          </h2>
          {!isLoading && (
            <span className="ml-auto text-on-surface-variant/60 font-label text-[10px]">
              {t('entries', { count: stats.total })}
            </span>
          )}
        </div>
        {/* Type filter tabs. Client-side filter — single fetch, two
            display views. The KPI strip + form chips above are
            type-agnostic, so the filter only narrows the match log
            below. */}
        <div className="flex gap-1 px-1 mb-3">
          {(["all", "league", "cup"] as const).map((f) => {
            const active = typeFilter === f;
            return (
              <button
                key={f}
                onClick={() => setTypeFilter(f)}
                className={clsx(
                  "px-2.5 py-1 rounded-lg font-label text-[10px] font-black uppercase tracking-widest border transition-colors",
                  active
                    ? "bg-primary/10 border-primary/40 text-primary"
                    : "bg-surface-container/30 border-outline-variant/10 text-on-surface-variant hover:text-on-surface hover:border-outline-variant/30",
                )}
              >
                {tFilter(f)}
              </button>
            );
          })}
        </div>

        {isLoading ? (
          <div className="space-y-2">
            {[1, 2, 3, 4, 5].map((i) => (
              <div
                key={i}
                className="h-[72px] glass-panel rounded-2xl animate-pulse"
              />
            ))}
          </div>
        ) : filteredMatches.length === 0 ? (
          <div className="glass-panel rounded-2xl p-12 text-center">
            <AppIcon name="event_busy" className="text-6xl text-on-surface-variant/30 mb-4 block" />
            <p className="text-on-surface-variant text-lg font-medium mb-2">
              {t('noMatchFound')}
            </p>
            <p className="text-on-surface-variant/60 text-sm">
              {isCurrentSeason
                ? t('currentEmpty')
                : t('pastEmpty', { season: selectedSeason })}
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {filteredMatches.map((match) => {
              const userScore = match.isUserHome
                ? match.homeScore
                : match.awayScore;
              const opponentScore = match.isUserHome
                ? match.awayScore
                : match.homeScore;
              return (
                <Link
                  key={match.id}
                  href={`/${locale}/matches/${match.id}`}
                  className="group flex items-center gap-3 p-3 glass-panel rounded-2xl hover:border-white/15 hover:shadow-[0_0_20px_rgba(0,228,121,0.12)] transition-all"
                >
                  {/* Result indicator — glowing chip */}
                  <div
                    className={clsx(
                      'w-11 h-11 rounded-xl flex items-center justify-center font-headline font-black text-sm border shrink-0',
                      match.result === 'W' &&
                        'bg-primary text-on-primary border-primary shadow-[0_0_14px_rgba(0,228,121,0.45)]',
                      match.result === 'D' &&
                        'bg-white/5 text-on-surface-variant border-white/10',
                      match.result === 'L' &&
                        'bg-error/10 text-error border-error/30',
                      !match.result &&
                        'bg-white/5 text-on-surface-variant border-white/10',
                    )}
                  >
                    {match.result ?? '—'}
                  </div>

                  {/* Middle: date + teams + meta */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 text-[10px] font-label uppercase tracking-widest text-on-surface-variant mb-0.5">
                      <MatchTypeBadge
                        type={match.type}
                        cupRound={match.cupRound ?? null}
                      />
                      <AppIcon name="stadium" className="text-[12px]" />
                      <span>{formatDate(match.scheduledAt)}</span>
                      <span className="text-on-surface-variant/40">•</span>
                      <span
                        className={clsx(
                          'font-black',
                          isHomeMatch(match)
                            ? 'text-primary'
                            : 'text-on-surface-variant',
                        )}
                      >
                        {isHomeMatch(match) ? 'H' : 'A'}
                      </span>
                      {match.round && match.type !== 'cup' && (
                        <>
                          <span className="text-on-surface-variant/40">•</span>
                          <span>{tCommon('round', { round: match.round })}</span>
                        </>
                      )}
                    </div>
                    <div className="font-headline text-sm font-bold text-on-surface truncate">
                      {match.homeTeam?.name} - {match.awayTeam?.name}
                    </div>
                  </div>

                  {/* Right: score + verdict */}
                  <div className="text-right shrink-0 flex items-center gap-3">
                    <div>
                      <p
                        className={clsx(
                          'font-headline text-lg font-black',
                          match.result === 'W' && 'text-primary',
                          match.result === 'L' && 'text-error',
                          match.result === 'D' && 'text-on-surface',
                          !match.result && 'text-on-surface-variant',
                        )}
                      >
                        {userScore ?? '-'} - {opponentScore ?? '-'}
                      </p>
                      <p className="font-label text-[10px] uppercase tracking-widest text-on-surface-variant/60">
                        {match.result === 'W'
                          ? tVerdict('victory')
                          : match.result === 'L'
                            ? tVerdict('defeat')
                            : match.result === 'D'
                              ? tVerdict('draw')
                              : '—'}
                      </p>
                    </div>
                    <AppIcon name="chevron_right" className="text-on-surface-variant/40 text-base group-hover:text-primary group-hover:translate-x-0.5 transition-all" />
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

interface KpiCardProps {
  label: string;
  value: number;
  accent: 'primary' | 'error' | 'muted' | 'default';
}

function KpiCard({ label, value, accent }: KpiCardProps) {
  return (
    <div className="glass-panel rounded-2xl p-4 text-center flex flex-col justify-center">
      <p
        className={clsx(
          'font-label text-[9px] uppercase tracking-[0.25em] font-black mb-1',
          accent === 'primary' && 'text-primary',
          accent === 'error' && 'text-error',
          accent === 'muted' && 'text-on-surface-variant',
          accent === 'default' && 'text-primary',
        )}
      >
        {label}
      </p>
      <p
        className={clsx(
          'font-headline text-3xl md:text-4xl font-black',
          accent === 'primary' && 'text-primary',
          accent === 'error' && 'text-error',
          accent === 'muted' && 'text-on-surface',
          accent === 'default' && 'text-on-surface',
        )}
      >
        {value}
      </p>
    </div>
  );
}

export default function ArchivedMatchesPage() {
  return (
    <Suspense fallback={null}>
      <ArchivedMatchesContent />
    </Suspense>
  );
}