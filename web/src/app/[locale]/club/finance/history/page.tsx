"use client";

import { AppIcon } from "@/components/icons/AppIcon";
import { useAuth } from "@/contexts/AuthContext";
import { api, type FinanceTransaction } from "@/lib/api";
import { useCurrentTeamId } from "@/stores/gameStore";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useMemo, useState } from "react";

const DEFAULT_SEASON_LENGTH_WEEKS = 11;

type GameClock = {
  season: number;
  week: number;
  seasonLengthWeeks: number;
  regularSeasonWeeks: number;
};

interface WeekRow {
  week: number;
  income: number;
  expense: number;
  net: number;
  entries: number;
}

export default function FinanceHistoryPage() {
  const t = useTranslations("finance");
  const tCommon = useTranslations();
  const locale = useLocale();
  const { user, isLoading: authLoading } = useAuth();
  const currentTeamId = useCurrentTeamId();

  const [clock, setClock] = useState<GameClock | null>(null);
  const [transactions, setTransactions] = useState<FinanceTransaction[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedSeason, setSelectedSeason] = useState(1);

  useEffect(() => {
    if (!user || !currentTeamId) return;

    let cancelled = false;

    const load = async () => {
      setIsLoading(true);
      setError(null);
      try {
        const [gameClock, rows] = await Promise.all([
          api.game.getCurrent(),
          api.finance.getTransactions(),
        ]);
        if (cancelled) return;
        setClock(gameClock);
        setTransactions(rows);
        setSelectedSeason(gameClock.season);
      } catch (err: unknown) {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    void load();

    return () => {
      cancelled = true;
    };
  }, [user, currentTeamId]);

  const seasonLengthWeeks = Math.max(
    1,
    clock?.seasonLengthWeeks || DEFAULT_SEASON_LENGTH_WEEKS,
  );

  const seasons = useMemo(() => {
    const values = new Set<number>(transactions.map((row) => row.season));
    if (clock) values.add(clock.season);
    return Array.from(values).sort((a, b) => b - a);
  }, [transactions, clock]);

  const seasonRows = useMemo(
    () => transactions.filter((row) => row.season === selectedSeason),
    [transactions, selectedSeason],
  );

  const weekRows = useMemo<WeekRow[]>(() => {
    const isCurrentSeason = clock != null && selectedSeason === clock.season;
    const maxDataWeek = seasonRows.reduce(
      (max, row) => Math.max(max, row.week),
      0,
    );
    const upperBase = isCurrentSeason
      ? Math.max(clock.week, maxDataWeek)
      : maxDataWeek;
    const upper = Math.min(seasonLengthWeeks, upperBase);

    return Array.from({ length: Math.max(0, upper) }, (_, index) => {
      const week = index + 1;
      const rows = seasonRows.filter((row) => row.week === week);
      const income = rows
        .filter((row) => row.amount > 0)
        .reduce((sum, row) => sum + row.amount, 0);
      const expense = rows
        .filter((row) => row.amount < 0)
        .reduce((sum, row) => sum - row.amount, 0);
      return {
        week,
        income,
        expense,
        net: income - expense,
        entries: rows.length,
      };
    });
  }, [clock, seasonRows, seasonLengthWeeks, selectedSeason]);

  const totals = useMemo(
    () =>
      weekRows.reduce(
        (sum, row) => ({
          income: sum.income + row.income,
          expense: sum.expense + row.expense,
        }),
        { income: 0, expense: 0 },
      ),
    [weekRows],
  );

  const formatMoney = (value: number) =>
    Math.round(Math.abs(value)).toLocaleString(locale);

  const weekHref = (week: number) =>
    `/${locale}/club/finance?season=${selectedSeason}&week=${week}`;

  if (authLoading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <div className="animate-pulse font-headline text-sm font-bold uppercase tracking-widest text-on-surface-variant">
          {tCommon("common.loading")}
        </div>
      </div>
    );
  }

  if (!user || !currentTeamId) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <div className="font-headline text-sm font-bold uppercase tracking-widest text-error">
          {tCommon("auth.loginRequired")}
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl px-6 py-8 lg:px-10 lg:py-10">
      <Link
        href={`/${locale}/club/finance`}
        className="mb-6 inline-flex items-center gap-2 font-label text-[10px] font-bold uppercase tracking-[0.2em] text-on-surface-variant transition hover:text-primary"
      >
        <AppIcon name="arrow_back" className="h-3.5 w-3.5" />
        {t("backToFinance")}
      </Link>

      <div className="mb-8">
        <div className="mb-3 flex items-center gap-2 font-label text-[10px] font-black uppercase tracking-[0.3em] text-primary/70">
          <AppIcon name="history" className="h-3.5 w-3.5" />
          {tCommon("dashboard.nav.operations")}
        </div>
        <h1 className="font-headline text-4xl font-black uppercase tracking-tight text-on-surface">
          {t("historyTitle")}
        </h1>
        <p className="mt-2 font-body text-sm text-on-surface-variant">
          {t("historySubtitle")}
        </p>
      </div>

      {error && (
        <div className="mb-6 rounded-xl border border-error/30 bg-error/10 px-4 py-3 font-body text-sm text-error">
          {error}
        </div>
      )}

      <div className="mb-5 flex flex-wrap gap-2">
        {seasons.map((season) => {
          const active = season === selectedSeason;
          return (
            <button
              key={season}
              type="button"
              onClick={() => setSelectedSeason(season)}
              className={`rounded-full border px-4 py-1.5 font-label text-[10px] font-bold uppercase tracking-[0.2em] transition ${
                active
                  ? "border-primary/40 bg-primary/10 text-primary"
                  : "border-outline-variant/20 text-on-surface-variant hover:border-primary/30 hover:text-primary"
              }`}
            >
              {t("seasonLabel", { season })}
            </button>
          );
        })}
      </div>

      <section className="rounded-xl border border-outline-variant/10 bg-surface-container-low p-5">
        {isLoading ? (
          <div className="flex items-center justify-center py-12">
            <div className="animate-pulse font-headline text-xs font-bold uppercase tracking-widest text-on-surface-variant">
              {tCommon("common.loading")}
            </div>
          </div>
        ) : weekRows.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 py-12 text-center">
            <AppIcon
              name="history"
              className="h-8 w-8 text-on-surface-variant/40"
            />
            <p className="font-body text-sm text-on-surface-variant">
              {t("noHistory")}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="font-label text-[10px] font-bold uppercase tracking-[0.2em] text-on-surface-variant">
                  <th className="pb-3 pr-4 font-bold">{t("week")}</th>
                  <th className="pb-3 pr-4 text-right font-bold">
                    {t("income")}
                  </th>
                  <th className="pb-3 pr-4 text-right font-bold">
                    {t("expenditure")}
                  </th>
                  <th className="pb-3 pr-4 text-right font-bold">
                    {t("netGrowth")}
                  </th>
                  <th className="pb-3 text-right font-bold">
                    <span className="sr-only">{t("view")}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {weekRows.map((row) => (
                  <tr
                    key={row.week}
                    className="border-t border-outline-variant/5"
                  >
                    <td className="py-3 pr-4 font-headline text-xs font-bold uppercase tracking-widest text-on-surface">
                      {t("weekLabel", { week: row.week })}
                    </td>
                    <td className="py-3 pr-4 text-right font-body text-sm tabular-nums text-primary">
                      {formatMoney(row.income)}
                    </td>
                    <td className="py-3 pr-4 text-right font-body text-sm tabular-nums text-error">
                      {formatMoney(row.expense)}
                    </td>
                    <td
                      className={`py-3 pr-4 text-right font-body text-sm tabular-nums ${
                        row.net >= 0 ? "text-primary" : "text-error"
                      }`}
                    >
                      {row.net >= 0 ? "+" : "-"}
                      {formatMoney(row.net)}
                    </td>
                    <td className="py-3 text-right">
                      {row.entries > 0 ? (
                        <Link
                          href={weekHref(row.week)}
                          className="inline-flex items-center gap-1 font-label text-[10px] font-bold uppercase tracking-[0.2em] text-on-surface-variant transition hover:text-primary"
                        >
                          {t("view")}
                          <AppIcon name="chevron_right" className="h-3 w-3" />
                        </Link>
                      ) : (
                        <span className="font-label text-[10px] uppercase tracking-[0.2em] text-on-surface-variant/30">
                          —
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-outline-variant/20">
                  <td className="pt-4 pr-4 font-headline text-xs font-bold uppercase tracking-widest text-on-surface">
                    {t("seasonTotal")}
                  </td>
                  <td className="pt-4 pr-4 text-right font-headline text-sm font-bold tabular-nums text-primary">
                    {formatMoney(totals.income)}
                  </td>
                  <td className="pt-4 pr-4 text-right font-headline text-sm font-bold tabular-nums text-error">
                    {formatMoney(totals.expense)}
                  </td>
                  <td
                    className={`pt-4 pr-4 text-right font-headline text-sm font-bold tabular-nums ${
                      totals.income - totals.expense >= 0
                        ? "text-primary"
                        : "text-error"
                    }`}
                  >
                    {totals.income - totals.expense >= 0 ? "+" : "-"}
                    {formatMoney(totals.income - totals.expense)}
                  </td>
                  <td className="pt-4" />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
