"use client";

import { AppIcon } from "@/components/icons/AppIcon";
import { useAuth } from "@/contexts/AuthContext";
import { api, type FinanceTransaction } from "@/lib/api";
import { useCurrentTeamId } from "@/stores/gameStore";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useState } from "react";

const DEFAULT_SEASON_LENGTH_WEEKS = 11;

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

type IncomeType = (typeof INCOME_TYPES)[number];
type ExpenseType = (typeof EXPENSE_TYPES)[number];

const INCOME_LABELS: Record<IncomeType, string> = {
  TICKET_INCOME: "ticketSales",
  SPONSORSHIP: "sponsorships",
  PRIZE_MONEY: "prizeMoney",
  TRANSFER_IN: "playerSales",
  OTHER_INCOME: "otherIncome",
};

const EXPENSE_LABELS: Record<ExpenseType, string> = {
  WAGES: "playerWages",
  STAFF_EXPENSES: "staffWages",
  YOUTH_TEAM: "youthTeam",
  TRANSFER_OUT: "transferFees",
  OTHER_EXPENSE: "otherExpense",
};

interface WeekBucket {
  income: Record<IncomeType, number>;
  expense: Record<ExpenseType, number>;
  totalIncome: number;
  totalExpense: number;
  net: number;
}

interface TrendWeek extends WeekBucket {
  week: number;
}

interface GameClock {
  season: number;
  week: number;
  seasonLengthWeeks: number;
  regularSeasonWeeks: number;
}

const emptyBucket = (): WeekBucket => ({
  income: {
    TICKET_INCOME: 0,
    SPONSORSHIP: 0,
    PRIZE_MONEY: 0,
    TRANSFER_IN: 0,
    OTHER_INCOME: 0,
  },
  expense: {
    WAGES: 0,
    STAFF_EXPENSES: 0,
    YOUTH_TEAM: 0,
    TRANSFER_OUT: 0,
    OTHER_EXPENSE: 0,
  },
  totalIncome: 0,
  totalExpense: 0,
  net: 0,
});

function bucketize(rows: FinanceTransaction[]): WeekBucket {
  const bucket = emptyBucket();

  for (const row of rows) {
    const value = Math.abs(row.amount);
    if (row.amount >= 0) {
      const type = row.type as IncomeType;
      if (INCOME_TYPES.includes(type)) bucket.income[type] += value;
      else bucket.income.OTHER_INCOME += value;
    } else {
      const type = row.type as ExpenseType;
      if (EXPENSE_TYPES.includes(type)) bucket.expense[type] += value;
      else bucket.expense.OTHER_EXPENSE += value;
    }
  }

  for (const type of INCOME_TYPES) bucket.totalIncome += bucket.income[type];
  for (const type of EXPENSE_TYPES) bucket.totalExpense += bucket.expense[type];
  bucket.net = bucket.totalIncome - bucket.totalExpense;

  return bucket;
}

export default function FinancePage() {
  const t = useTranslations("finance");
  const tCommon = useTranslations();
  const locale = useLocale();
  const { user, isLoading: authLoading } = useAuth();
  const currentTeamId = useCurrentTeamId();

  const [clock, setClock] = useState<GameClock | null>(null);
  const [transactions, setTransactions] = useState<FinanceTransaction[]>([]);
  const [balance, setBalance] = useState(0);
  const [lockedCash, setLockedCash] = useState(0);
  const [financialStatus, setFinancialStatus] = useState<
    "healthy" | "warning" | "critical" | "bankrupt"
  >("healthy");
  const [floorWeeks, setFloorWeeks] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedSeason, setSelectedSeason] = useState(1);
  const [selectedWeek, setSelectedWeek] = useState(1);

  useEffect(() => {
    if (!user || !currentTeamId) return;

    let cancelled = false;

    const load = async () => {
      setIsLoading(true);
      setError(null);
      try {
        const [gameClock, rows, wallet] = await Promise.all([
          api.game.getCurrent(),
          api.finance.getTransactions(),
          api.finance.getBalance(),
        ]);
        if (cancelled) return;
        setClock(gameClock);
        setTransactions(rows);
        setBalance(wallet.balance);
        setLockedCash(wallet.lockedCash);
        setFinancialStatus(wallet.financialStatus);
        setFloorWeeks(wallet.floorWeeks);
        const requested = new URLSearchParams(window.location.search);
        const requestedSeason = Number(requested.get("season"));
        const requestedWeek = Number(requested.get("week"));
        const knownSeasons = new Set(rows.map((row) => row.season));
        knownSeasons.add(gameClock.season);
        const hasRequestedSeason =
          Number.isInteger(requestedSeason) && knownSeasons.has(requestedSeason);
        setSelectedSeason(
          hasRequestedSeason ? requestedSeason : gameClock.season,
        );
        setSelectedWeek(
          hasRequestedSeason &&
            Number.isInteger(requestedWeek) &&
            requestedWeek >= 1
            ? requestedWeek
            : gameClock.week,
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

  const formatMoney = useCallback(
    (value: number) => {
      const rounded = Math.round(value);
      const sign = rounded < 0 ? "-" : "";
      return `${sign}${Math.abs(rounded).toLocaleString(locale)}`;
    },
    [locale],
  );

  const formatCompact = useCallback(
    (value: number) => {
      const sign = value < 0 ? "-" : "";
      const formatted = new Intl.NumberFormat(locale, {
        notation: "compact",
        maximumFractionDigits: 1,
      }).format(Math.abs(value));
      return `${sign}${formatted.toUpperCase()}`;
    },
    [locale],
  );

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

  const trend = useMemo<TrendWeek[]>(() => {
    const buckets = new Map<number, FinanceTransaction[]>();
    for (const row of seasonRows) {
      const list = buckets.get(row.week);
      if (list) list.push(row);
      else buckets.set(row.week, [row]);
    }
    return Array.from({ length: seasonLengthWeeks }, (_, index) => {
      const week = index + 1;
      return { week, ...bucketize(buckets.get(week) ?? []) };
    });
  }, [seasonRows, seasonLengthWeeks]);

  const weekOptions = useMemo(() => {
    const current = clock != null && selectedSeason === clock.season;
    const maxDataWeek = seasonRows.reduce(
      (max, row) => Math.max(max, row.week),
      0,
    );
    const upper = current
      ? Math.min(Math.max(clock.week, 1), seasonLengthWeeks)
      : Math.max(maxDataWeek, 1);
    return Array.from(
      { length: Math.min(upper, seasonLengthWeeks) },
      (_, index) => index + 1,
    );
  }, [clock, seasonRows, seasonLengthWeeks, selectedSeason]);

  const effectiveWeek = weekOptions.includes(selectedWeek)
    ? selectedWeek
    : (weekOptions[weekOptions.length - 1] ?? 1);

  const currentRows = useMemo(
    () => seasonRows.filter((row) => row.week === effectiveWeek),
    [seasonRows, effectiveWeek],
  );

  const currentBucket = useMemo(() => bucketize(currentRows), [currentRows]);

  const lastWeekRef = useMemo(() => {
    if (effectiveWeek > 1) {
      return { season: selectedSeason, week: effectiveWeek - 1 };
    }
    if (selectedSeason > 1) {
      return { season: selectedSeason - 1, week: seasonLengthWeeks };
    }
    return null;
  }, [effectiveWeek, selectedSeason, seasonLengthWeeks]);

  const lastBucket = useMemo(() => {
    if (!lastWeekRef) return null;
    return bucketize(
      transactions.filter(
        (row) =>
          row.season === lastWeekRef.season && row.week === lastWeekRef.week,
      ),
    );
  }, [transactions, lastWeekRef]);

  const isCurrentSeason = clock != null && selectedSeason === clock.season;

  const netGrowth =
    lastBucket && lastBucket.net !== 0
      ? ((currentBucket.net - lastBucket.net) / Math.abs(lastBucket.net)) * 100
      : null;

  const weeksWithData = useMemo(
    () =>
      trend.filter((week) => week.totalIncome > 0 || week.totalExpense > 0),
    [trend],
  );

  const average = useMemo(() => {
    if (weeksWithData.length === 0) {
      return { income: 0, expense: 0 };
    }
    const income =
      weeksWithData.reduce((sum, week) => sum + week.totalIncome, 0) /
      weeksWithData.length;
    const expense =
      weeksWithData.reduce((sum, week) => sum + week.totalExpense, 0) /
      weeksWithData.length;
    return { income, expense };
  }, [weeksWithData]);

  const seasonNet = useMemo(
    () => trend.reduce((sum, week) => sum + week.net, 0),
    [trend],
  );

  const projectedSeasonEnd = useMemo(() => {
    const elapsed = isCurrentSeason
      ? Math.min(Math.max(clock?.week ?? 1, 1), seasonLengthWeeks)
      : seasonLengthWeeks;
    const netSoFar = trend
      .slice(0, elapsed)
      .reduce((sum, week) => sum + week.net, 0);
    const averageNet = elapsed > 0 ? netSoFar / elapsed : 0;
    const remaining = Math.max(0, seasonLengthWeeks - elapsed);
    return balance + averageNet * remaining;
  }, [balance, clock, isCurrentSeason, seasonLengthWeeks, trend]);

  const trendMax = useMemo(
    () =>
      Math.max(
        1,
        ...trend.map((week) => Math.max(week.totalIncome, week.totalExpense)),
      ),
    [trend],
  );

  const handleSeasonChange = (value: string) => {
    const season = Number(value);
    setSelectedSeason(season);

    if (clock && season === clock.season) {
      setSelectedWeek(clock.week);
      return;
    }

    const maxDataWeek = transactions
      .filter((row) => row.season === season)
      .reduce((max, row) => Math.max(max, row.week), 0);
    setSelectedWeek(
      Math.max(1, Math.min(seasonLengthWeeks, maxDataWeek || seasonLengthWeeks)),
    );
  };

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

  const renderBreakdown = (
    title: string,
    bucket: WeekBucket,
    subtitle: string,
    growth: number | null,
  ) => {
    const incomeRows = INCOME_TYPES.map((type) => ({
      type,
      key: INCOME_LABELS[type],
      amount: bucket.income[type],
    }));

    const expenseRows = EXPENSE_TYPES.map((type) => ({
      type,
      key: EXPENSE_LABELS[type],
      amount: bucket.expense[type],
    }));

    return (
      <section className="rounded-xl border border-outline-variant/10 bg-surface-container-low p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-headline text-sm font-bold uppercase tracking-widest text-on-surface">
              {title}
            </h2>
            <p className="mt-1 font-body text-xs text-on-surface-variant">
              {subtitle}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {growth !== null && (
              <span
                className={`rounded-full px-2 py-0.5 font-label text-[10px] font-bold uppercase tracking-widest ${
                  growth >= 0
                    ? "bg-primary/10 text-primary"
                    : "bg-error/10 text-error"
                }`}
              >
                {growth >= 0 ? "▲" : "▼"} {Math.abs(growth).toFixed(1)}%
              </span>
            )}
            <span
              className={`font-label text-sm font-bold tabular-nums ${
                bucket.net >= 0 ? "text-primary" : "text-error"
              }`}
            >
              {bucket.net >= 0 ? "+" : "-"}
              {formatMoney(Math.abs(bucket.net))}
            </span>
          </div>
        </div>

        <div className="mt-5 grid gap-6 sm:grid-cols-2">
          <div className="space-y-2.5">
            <div className="flex items-center gap-2 font-label text-[10px] font-black uppercase tracking-[0.2em] text-primary/70">
              <span className="h-1.5 w-1.5 rounded-full bg-primary" />
              {t("revenue")}
            </div>
            {incomeRows.map((row) => (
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
                      className="h-0.5 rounded-full bg-primary/50"
                      style={{
                        width: `${(row.amount / Math.max(1, bucket.totalIncome)) * 100}%`,
                      }}
                    />
                  </div>
                )}
              </div>
            ))}
            <div className="flex items-baseline justify-between gap-2 pt-2 font-label text-[11px] font-bold uppercase tracking-widest text-primary">
              <span>{t("total")}</span>
              <span className="tabular-nums">
                {formatMoney(bucket.totalIncome)}
              </span>
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center gap-2 font-label text-[10px] font-black uppercase tracking-[0.2em] text-error/80">
              <span className="h-1.5 w-1.5 rounded-full bg-error" />
              {t("operationalCosts")}
            </div>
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
                        width: `${(row.amount / Math.max(1, bucket.totalExpense)) * 100}%`,
                      }}
                    />
                  </div>
                )}
              </div>
            ))}
            <div className="flex items-baseline justify-between gap-2 pt-2 font-label text-[11px] font-bold uppercase tracking-widest text-error">
              <span>{t("total")}</span>
              <span className="tabular-nums">
                {formatMoney(bucket.totalExpense)}
              </span>
            </div>
          </div>
        </div>
      </section>
    );
  };

  const kpis = [
    {
      key: "budget",
      label: t("currentBudget"),
      value: formatMoney(balance),
      sub:
        lockedCash > 0
          ? `${t("lockedInBids")}: ${formatMoney(lockedCash)}`
          : undefined,
      icon: "account_balance_wallet",
      tone: "text-on-surface",
    },
    {
      key: "income",
      label: t("thisWeekIncome"),
      value: formatMoney(currentBucket.totalIncome),
      sub: `${t("avgWeeklyIncome")}: ${formatMoney(average.income)}`,
      icon: "trending_up",
      tone: "text-primary",
    },
    {
      key: "expense",
      label: t("thisWeekExpense"),
      value: formatMoney(currentBucket.totalExpense),
      sub: `${t("avgWeeklyExpense")}: ${formatMoney(average.expense)}`,
      icon: "trending_down",
      tone: "text-error",
    },
    {
      key: "net",
      label: t("thisWeekNet"),
      value: `${currentBucket.net >= 0 ? "+" : "-"}${formatMoney(Math.abs(currentBucket.net))}`,
      sub:
        netGrowth !== null
          ? `${t("vsLastWeek")}: ${netGrowth >= 0 ? "▲" : "▼"} ${Math.abs(netGrowth).toFixed(1)}%`
          : `${t("seasonNet")}: ${formatMoney(seasonNet)}`,
      icon: "payments",
      tone: currentBucket.net >= 0 ? "text-primary" : "text-error",
    },
  ] as const;

  return (
    <div className="mx-auto max-w-5xl px-6 py-8 lg:px-10 lg:py-10">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="mb-3 flex items-center gap-2 font-label text-[10px] font-black uppercase tracking-[0.3em] text-primary/70">
            <AppIcon name="payments" className="h-3.5 w-3.5" />
            {tCommon("dashboard.nav.operations")}
          </div>
          <h1 className="font-headline text-4xl font-black uppercase tracking-tight text-on-surface">
            {t("title")}
          </h1>
          <p className="mt-2 font-body text-sm text-on-surface-variant">
            {t("subtitle")}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="relative">
            <span className="sr-only">{t("seasonLabel", { season: selectedSeason })}</span>
            <select
              aria-label={t("seasonLabel", { season: selectedSeason })}
              value={selectedSeason}
              onChange={(event) => handleSeasonChange(event.target.value)}
              className="appearance-none rounded-xl border border-outline-variant/30 bg-surface-container py-2.5 pl-3 pr-9 font-headline text-xs font-bold uppercase tracking-widest text-on-surface transition hover:border-primary/40 focus:border-primary/60 focus:outline-none"
            >
              {seasons.map((season) => (
                <option key={season} value={season}>
                  {t("seasonLabel", { season })}
                </option>
              ))}
            </select>
            <AppIcon
              name="expand_more"
              className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-on-surface-variant"
            />
          </label>

          <label className="relative">
            <span className="sr-only">{t("weekLabel", { week: effectiveWeek })}</span>
            <select
              aria-label={t("weekLabel", { week: effectiveWeek })}
              value={effectiveWeek}
              onChange={(event) => setSelectedWeek(Number(event.target.value))}
              className="appearance-none rounded-xl border border-outline-variant/30 bg-surface-container py-2.5 pl-3 pr-9 font-headline text-xs font-bold uppercase tracking-widest text-on-surface transition hover:border-primary/40 focus:border-primary/60 focus:outline-none"
            >
              {weekOptions.map((week) => (
                <option key={week} value={week}>
                  {t("weekLabel", { week })}
                </option>
              ))}
            </select>
            <AppIcon
              name="expand_more"
              className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-on-surface-variant"
            />
          </label>

          <Link
            href={`/${locale}/club/finance/history`}
            className="inline-flex items-center gap-2 rounded-xl border border-outline-variant/30 bg-surface-container px-3 py-2.5 font-headline text-xs font-bold uppercase tracking-widest text-on-surface transition hover:border-primary/40 hover:text-primary"
          >
            <AppIcon name="history" className="h-4 w-4" />
            {t("viewHistory")}
          </Link>
        </div>
      </div>

      {error && (
        <div className="mb-6 rounded-xl border border-error/30 bg-error/10 px-4 py-3 font-body text-sm text-error">
          {error}
        </div>
      )}

      {(financialStatus === "warning" ||
        financialStatus === "critical") && (
        <div
          className={`mb-6 rounded-xl border px-4 py-3 font-body text-sm ${
            financialStatus === "critical"
              ? "border-error/40 bg-error/15 text-error"
              : "border-amber-500/40 bg-amber-500/10 text-amber-300"
          }`}
          data-testid="finance-health-banner"
        >
          <p className="font-headline text-xs font-bold uppercase tracking-widest">
            {financialStatus === "critical"
              ? t("health.criticalTitle")
              : t("health.warningTitle")}
          </p>
          <p className="mt-1">
            {financialStatus === "critical"
              ? t("health.criticalBody")
              : t("health.warningBody")}
          </p>
          {floorWeeks > 0 && (
            <p className="mt-1 text-xs opacity-80">
              {t("health.floorWeeks", { count: floorWeeks })}
            </p>
          )}
        </div>
      )}

      {isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((item) => (
            <div
              key={item}
              className="h-28 animate-pulse rounded-xl border border-outline-variant/10 bg-surface-container/30"
            />
          ))}
        </div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {kpis.map((kpi) => (
              <div
                key={kpi.key}
                className="rounded-xl border border-outline-variant/10 bg-surface-container-low p-5"
              >
                <div className="flex items-center justify-between">
                  <span className="font-label text-[10px] font-black uppercase tracking-[0.2em] text-on-surface-variant/70">
                    {kpi.label}
                  </span>
                  <AppIcon
                    name={kpi.icon}
                    className="h-4 w-4 text-on-surface-variant/40"
                  />
                </div>
                <div
                  className={`mt-3 font-headline text-2xl font-black tabular-nums tracking-tight ${kpi.tone}`}
                >
                  {kpi.value}
                </div>
                <div className="mt-1 font-body text-[11px] text-on-surface-variant/70">
                  {kpi.sub ?? "\u00A0"}
                </div>
              </div>
            ))}
          </div>

          <div className="mt-8 grid gap-4 lg:grid-cols-2">
            {renderBreakdown(
              t("thisWeeksBreakdown"),
              currentBucket,
              `${t("weekLabel", { week: effectiveWeek })} · ${t("seasonLabel", { season: selectedSeason })}`,
              netGrowth,
            )}
            {renderBreakdown(
              t("lastWeeksBreakdown"),
              lastBucket ?? emptyBucket(),
              lastWeekRef
                ? `${t("weekLabel", { week: lastWeekRef.week })} · ${t("seasonLabel", { season: lastWeekRef.season })}`
                : "—",
              null,
            )}
          </div>

          <section className="mt-8 rounded-xl border border-outline-variant/10 bg-surface-container-low p-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h2 className="font-headline text-sm font-bold uppercase tracking-widest text-on-surface">
                  {t("financialTrend")}
                </h2>
                <p className="mt-1 font-body text-xs text-on-surface-variant">
                  {t("cashFlowAnalysis")}
                </p>
              </div>
              <div className="flex items-center gap-4 font-label text-[10px] font-bold uppercase tracking-widest text-on-surface-variant/70">
                <span className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-sm bg-primary" />
                  {t("income")}
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-sm bg-error/60" />
                  {t("expenditure")}
                </span>
              </div>
            </div>

            <div className="mt-6 flex h-56 items-end gap-1 sm:gap-1.5">
              {trend.map((week) => {
                const isCurrent =
                  isCurrentSeason && clock != null && week.week === clock.week;
                const isFuture =
                  isCurrentSeason && clock != null && week.week > clock.week;
                const monthLabel = `W${String(week.week).padStart(2, "0")}`;
                return (
                  <div
                    key={week.week}
                    className="group flex flex-1 flex-col items-center gap-2"
                  >
                    <div className="flex h-44 w-full items-end justify-center gap-0.5">
                      <div
                        title={`${t("income")} ${formatCompact(week.totalIncome)}`}
                        className={`w-1/2 max-w-3 rounded-t-sm bg-primary/60 transition-all ${
                          isCurrent ? "bg-primary" : ""
                        }`}
                        style={{
                          height: isFuture ? "0%" : `${Math.max(2, (week.totalIncome / trendMax) * 100)}%`,
                        }}
                      />
                      <div
                        title={`${t("expenditure")} ${formatCompact(week.totalExpense)}`}
                        className={`w-1/2 max-w-3 rounded-t-sm bg-error/40 transition-all ${
                          isCurrent ? "bg-error/70" : ""
                        }`}
                        style={{
                          height: isFuture ? "0%" : `${Math.max(2, (week.totalExpense / trendMax) * 100)}%`,
                        }}
                      />
                    </div>
                    <span
                      className={`font-label text-[10px] tabular-nums tracking-wider ${
                        isCurrent
                          ? "font-bold text-primary"
                          : isFuture
                            ? "text-on-surface-variant/25"
                            : "text-on-surface-variant/60"
                      }`}
                    >
                      {monthLabel}
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="mt-5 flex items-baseline justify-between">
              <span className="font-label text-[10px] font-black uppercase tracking-[0.2em] text-on-surface-variant/60">
                {isCurrentSeason ? t("projectedYearEnd") : t("seasonNet")}
              </span>
              <span
                className={`font-headline text-sm font-bold tabular-nums ${
                  (isCurrentSeason ? projectedSeasonEnd : seasonNet) >= 0
                    ? "text-on-surface"
                    : "text-error"
                }`}
              >
                {formatMoney(isCurrentSeason ? projectedSeasonEnd : seasonNet)}
              </span>
            </div>
          </section>

        </>
      )}
    </div>
  );
}
