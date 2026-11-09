"use client";

import { AppIcon } from "@/components/icons/AppIcon";
import { useAuth } from "@/contexts/AuthContext";
import { api, type FinanceTransaction } from "@/lib/api";
import { useCurrentTeamId } from "@/stores/gameStore";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useMemo, useState } from "react";

type GameClock = {
  season: number;
  week: number;
  seasonLengthWeeks: number;
  regularSeasonWeeks: number;
};

const INCOME_TYPES = [
  "TICKET_INCOME",
  "SPONSORSHIP",
  "PRIZE_MONEY",
  "TRANSFER_IN",
  "OTHER_INCOME",
] as const;

const EXPENSE_TYPES = [
  "WAGES",
  "STAFF_EXPENSES",
  "YOUTH_TEAM",
  "TRANSFER_OUT",
  "OTHER_EXPENSE",
] as const;

const INCOME_LABELS: Record<string, string> = {
  TICKET_INCOME: "ticketSales",
  SPONSORSHIP: "sponsorships",
  PRIZE_MONEY: "prizeMoney",
  TRANSFER_IN: "playerSales",
  OTHER_INCOME: "otherIncome",
};

const EXPENSE_LABELS: Record<string, string> = {
  WAGES: "playerWages",
  STAFF_EXPENSES: "staffWages",
  YOUTH_TEAM: "youthTeam",
  TRANSFER_OUT: "transferFees",
  OTHER_EXPENSE: "otherExpense",
};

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

        const completed = rows
          .map((row) => row.season)
          .filter((season) => season < gameClock.season);
        setSelectedSeason(
          completed.length > 0 ? Math.max(...completed) : gameClock.season,
        );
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

  const seasons = useMemo(() => {
    const values = new Set<number>(transactions.map((row) => row.season));
    if (clock) values.add(clock.season);
    return Array.from(values).sort((a, b) => b - a);
  }, [transactions, clock]);

  const seasonRows = useMemo(
    () => transactions.filter((row) => row.season === selectedSeason),
    [transactions, selectedSeason],
  );

  const revenueRows = useMemo(
    () =>
      INCOME_TYPES.map((type) => ({
        type,
        key: INCOME_LABELS[type],
        amount: seasonRows
          .filter((row) => row.type === type && row.amount > 0)
          .reduce((sum, row) => sum + row.amount, 0),
      })),
    [seasonRows],
  );

  const expenseRows = useMemo(
    () =>
      EXPENSE_TYPES.map((type) => ({
        type,
        key: EXPENSE_LABELS[type],
        amount: Math.abs(
          seasonRows
            .filter((row) => row.type === type && row.amount < 0)
            .reduce((sum, row) => sum + row.amount, 0),
        ),
      })),
    [seasonRows],
  );

  const totalIncome = revenueRows.reduce((sum, row) => sum + row.amount, 0);
  const totalExpense = expenseRows.reduce((sum, row) => sum + row.amount, 0);
  const net = totalIncome - totalExpense;

  const formatMoney = (value: number) =>
    Math.round(Math.abs(value)).toLocaleString(locale);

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

      <div className="mb-6 flex flex-wrap gap-2">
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
        ) : seasonRows.length === 0 ? (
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
          <>
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <h2 className="font-headline text-sm font-bold uppercase tracking-widest text-on-surface">
                {t("seasonLabel", { season: selectedSeason })}
              </h2>
              <span
                className={`rounded-full px-3 py-1 font-label text-[10px] font-bold uppercase tracking-widest ${
                  net >= 0 ? "bg-primary/10 text-primary" : "bg-error/10 text-error"
                }`}
              >
                {t("seasonNet")}: {net >= 0 ? "+" : "-"}
                {formatMoney(net)}
              </span>
            </div>

            <div className="mt-6 grid gap-8 lg:grid-cols-2">
              <div>
                <div className="mb-3 flex items-center gap-2 font-label text-[10px] font-black uppercase tracking-[0.2em] text-on-surface-variant/70">
                  <span className="h-1.5 w-1.5 rounded-full bg-primary" />
                  {t("revenue")}
                </div>
                <div className="space-y-2">
                  {revenueRows.map((row) => (
                    <div key={row.type}>
                      <div className="flex items-baseline justify-between gap-2 font-body text-sm">
                        <span className="text-on-surface-variant">
                          {t(row.key)}
                        </span>
                        <span
                          className={`font-label tabular-nums ${
                            row.amount === 0
                              ? "text-on-surface-variant/40"
                              : "text-on-surface"
                          }`}
                        >
                          {formatMoney(row.amount)}
                        </span>
                      </div>
                      {row.amount > 0 && (
                        <div className="mt-1 h-0.5 rounded-full bg-surface-container">
                          <div
                            className="h-0.5 rounded-full bg-primary/40"
                            style={{
                              width: `${(row.amount / Math.max(1, totalIncome)) * 100}%`,
                            }}
                          />
                        </div>
                      )}
                    </div>
                  ))}
                </div>
                <div className="mt-4 flex items-baseline justify-between gap-2 font-label text-[11px] font-bold uppercase tracking-widest text-primary">
                  <span>{t("total")}</span>
                  <span className="tabular-nums">{formatMoney(totalIncome)}</span>
                </div>
              </div>

              <div>
                <div className="mb-3 flex items-center gap-2 font-label text-[10px] font-black uppercase tracking-[0.2em] text-on-surface-variant/70">
                  <span className="h-1.5 w-1.5 rounded-full bg-error" />
                  {t("operationalCosts")}
                </div>
                <div className="space-y-2">
                  {expenseRows.map((row) => (
                    <div key={row.type}>
                      <div className="flex items-baseline justify-between gap-2 font-body text-sm">
                        <span className="text-on-surface-variant">
                          {t(row.key)}
                        </span>
                        <span
                          className={`font-label tabular-nums ${
                            row.amount === 0
                              ? "text-on-surface-variant/40"
                              : "text-on-surface"
                          }`}
                        >
                          {formatMoney(row.amount)}
                        </span>
                      </div>
                      {row.amount > 0 && (
                        <div className="mt-1 h-0.5 rounded-full bg-surface-container">
                          <div
                            className="h-0.5 rounded-full bg-error/40"
                            style={{
                              width: `${(row.amount / Math.max(1, totalExpense)) * 100}%`,
                            }}
                          />
                        </div>
                      )}
                    </div>
                  ))}
                </div>
                <div className="mt-4 flex items-baseline justify-between gap-2 font-label text-[11px] font-bold uppercase tracking-widest text-error">
                  <span>{t("total")}</span>
                  <span className="tabular-nums">
                    {formatMoney(totalExpense)}
                  </span>
                </div>
              </div>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
