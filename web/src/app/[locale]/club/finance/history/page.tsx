"use client";

import { AppIcon } from "@/components/icons/AppIcon";
import { OwnTeamOnlyNotice, useOwnTeamAccess } from "@/components/OwnTeamOnlyNotice";
import { useAuth } from "@/contexts/AuthContext";
import { api, type FinanceSeasonSummary } from "@/lib/api";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { Suspense, useEffect, useMemo, useState } from "react";

type MoneyField =
  | "ticketIncome"
  | "sponsorship"
  | "prizeMoney"
  | "transferIn"
  | "otherIncome"
  | "wages"
  | "staffExpenses"
  | "youthTeam"
  | "transferOut"
  | "otherExpense";

const INCOME_ROWS: Array<{ field: MoneyField; key: string }> = [
  { field: "ticketIncome", key: "ticketSales" },
  { field: "sponsorship", key: "sponsorships" },
  { field: "prizeMoney", key: "prizeMoney" },
  { field: "transferIn", key: "playerSales" },
  { field: "otherIncome", key: "otherIncome" },
];

const EXPENSE_ROWS: Array<{ field: MoneyField; key: string }> = [
  { field: "wages", key: "playerWages" },
  { field: "staffExpenses", key: "staffWages" },
  { field: "youthTeam", key: "youthTeam" },
  { field: "transferOut", key: "transferFees" },
  { field: "otherExpense", key: "otherExpense" },
];

function FinanceHistoryContent() {
  const t = useTranslations("finance");
  const tCommon = useTranslations();
  const locale = useLocale();
  const { user, isLoading: authLoading } = useAuth();
  const { isOwnTeam, ownTeamId } = useOwnTeamAccess();

  const [summaries, setSummaries] = useState<FinanceSeasonSummary[]>([]);
  const [selectedSeason, setSelectedSeason] = useState<number | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user || !ownTeamId || !isOwnTeam) return;

    let cancelled = false;

    const load = async () => {
      setIsLoading(true);
      setError(null);
      try {
        // One row per FINISHED season. The season currently being played
        // has no summary yet, so it cannot show up here by construction.
        const rows = await api.finance.getSeasonSummaries();
        if (cancelled) return;
        setSummaries(rows);
        setSelectedSeason(rows.length > 0 ? rows[0].season : null);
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
  }, [user, ownTeamId, isOwnTeam]);

  const seasons = useMemo(
    () => summaries.map((summary) => summary.season),
    [summaries],
  );

  const selected = useMemo(
    () =>
      selectedSeason == null
        ? null
        : (summaries.find((summary) => summary.season === selectedSeason) ??
          null),
    [summaries, selectedSeason],
  );

  const revenueRows = useMemo(
    () =>
      INCOME_ROWS.map((row) => ({
        ...row,
        amount: selected ? selected[row.field] : 0,
      })),
    [selected],
  );

  const expenseRows = useMemo(
    () =>
      EXPENSE_ROWS.map((row) => ({
        ...row,
        amount: selected ? selected[row.field] : 0,
      })),
    [selected],
  );

  const totalIncome = selected?.totalIncome ?? 0;
  const totalExpense = selected?.totalExpense ?? 0;
  const net = selected?.net ?? 0;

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

  if (!isOwnTeam) {
    return <OwnTeamOnlyNotice />;
  }

  if (!user || !ownTeamId) {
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
          {tCommon("dashboard.nav.overview")}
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

      {seasons.length > 0 && (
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
      )}

      <section className="rounded-xl border border-outline-variant/10 bg-surface-container-low p-5">
        {isLoading ? (
          <div className="flex items-center justify-center py-12">
            <div className="animate-pulse font-headline text-xs font-bold uppercase tracking-widest text-on-surface-variant">
              {tCommon("common.loading")}
            </div>
          </div>
        ) : !selected ? (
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
                {t("seasonLabel", { season: selected.season })}
              </h2>
              <span
                className={`rounded-full px-3 py-1 font-label text-[10px] font-bold uppercase tracking-widest ${
                  net >= 0
                    ? "bg-primary/10 text-primary"
                    : "bg-error/10 text-error"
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
                    <div key={row.field}>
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
                  <span className="tabular-nums">
                    {formatMoney(totalIncome)}
                  </span>
                </div>
              </div>

              <div>
                <div className="mb-3 flex items-center gap-2 font-label text-[10px] font-black uppercase tracking-[0.2em] text-on-surface-variant/70">
                  <span className="h-1.5 w-1.5 rounded-full bg-error" />
                  {t("operationalCosts")}
                </div>
                <div className="space-y-2">
                  {expenseRows.map((row) => (
                    <div key={row.field}>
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

export default function FinanceHistoryPage() {
  return (
    <Suspense fallback={null}>
      <FinanceHistoryContent />
    </Suspense>
  );
}
