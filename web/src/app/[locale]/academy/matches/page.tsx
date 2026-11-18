"use client";

import { AppIcon } from "@/components/icons/AppIcon";
import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { api, type AcademyFixturesState, type SearchTeamResult } from "@/lib/api";
import { AcademyFoundPanel } from "@/components/academy/AcademyFound";
import { PageHeader, Toast } from "@/components/academy/AcademyUi";

export default function AcademyMatchesPage() {
  const t = useTranslations("youth.academy");
  const [state, setState] = useState<AcademyFixturesState | null>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchTeamResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  const [founded, setFounded] = useState(true);

  const load = useCallback(async () => {
    const ov = await api.academy.overview();
    if (!ov.academy) {
      setFounded(false);
      return;
    }
    setFounded(true);
    setState(await api.academy.fixtures());
  }, []);

  useEffect(() => {
    let cancelled = false;
    load().catch((err: unknown) => {
      if (!cancelled) {
        setToast({ kind: "error", text: err instanceof Error ? err.message : "load failed" });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [load]);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(id);
  }, [toast]);

  const run = async (fn: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    try {
      await fn();
      await load();
      if (done) setToast({ kind: "success", text: done });
    } catch (err) {
      setToast({ kind: "error", text: err instanceof Error ? err.message : "action failed" });
    } finally {
      setBusy(false);
    }
  };

  const onSearch = async () => {
    if (query.trim().length < 2) {
      setResults([]);
      return;
    }
    setSearching(true);
    try {
      setResults(await api.search.teams(query.trim()));
    } catch {
      setResults([]);
    } finally {
      setSearching(false);
    }
  };

  const played = state?.request?.status === "accepted" || state?.recent.some((row) => row.season === state?.season && row.week === state?.week);

  if (!founded) {
    return <AcademyFoundPanel onFounded={load} />;
  }

  return (
    <div className="mx-auto flex w-full max-w-[1120px] flex-col gap-gutter p-4 md:p-6">
      <PageHeader
        kicker="ACADEMY MATCHES"
        title={t("fixtures.title")}
        subtitle={t("fixtures.subtitle")}
        right={
          state ? (
            <div className="text-right font-label text-[10px] uppercase tracking-wider text-faint">
              S{state.season} · W{state.week}
            </div>
          ) : null
        }
      />

      <section className="rounded-2xl border border-white/5 bg-surface-container/40 p-5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-headline text-sm font-black uppercase tracking-wider text-frost">
            {t("fixtures.thisWeek")}
          </h2>
          {played ? (
            <span className="rounded border border-primary/30 bg-primary/10 px-2 py-0.5 font-label text-[9px] uppercase tracking-wider text-primary">
              {t("fixtures.alreadyPlayed")}
            </span>
          ) : null}
        </div>

        {state?.request ? (
          <div className="mt-3 rounded-xl border border-white/5 bg-white/[0.02] px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-headline text-[12px] text-muted">
                {state.request.kind === "pool" ? t("fixtures.poolHint") : t("fixtures.waiting")}
              </div>
              {state.request.kind === "pool" ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => run(() => api.academy.cancelFixture(state.request!.id), t("fixtures.cancel"))}
                  className="font-label text-[10px] uppercase tracking-wider text-faint hover:text-red-300"
                >
                  {t("fixtures.cancel")}
                </button>
              ) : null}
            </div>
          </div>
        ) : played ? (
          <p className="mt-3 font-headline text-[12px] text-faint">{t("fixtures.alreadyPlayed")}</p>
        ) : (
          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="rounded-xl border border-white/5 bg-white/[0.02] p-4">
              <div className="font-label text-[9px] uppercase tracking-[0.14em] text-faint">
                {t("fixtures.pool")}
              </div>
              <p className="mt-1 font-headline text-[11px] leading-relaxed text-muted">
                {t("fixtures.poolHint")}
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={() => run(() => api.academy.requestFixture("pool"))}
                className="mt-3 w-full rounded-lg bg-primary px-3 py-2 font-label text-[10px] font-bold uppercase tracking-wider text-on-primary disabled:opacity-40"
              >
                {t("fixtures.pool")}
              </button>
            </div>

            <div className="rounded-xl border border-white/5 bg-white/[0.02] p-4">
              <div className="font-label text-[9px] uppercase tracking-[0.14em] text-faint">
                {t("fixtures.invite")}
              </div>
              <div className="mt-2 flex gap-2">
                <input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") onSearch();
                  }}
                  placeholder={t("fixtures.searchPlaceholder")}
                  className="min-w-0 flex-1 rounded-lg border border-white/10 bg-surface px-2 py-1.5 font-headline text-[12px] text-frost placeholder:text-faint focus:border-primary/40 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={searching}
                  onClick={onSearch}
                  className="rounded-lg border border-white/10 px-2.5 py-1.5 font-label text-[10px] uppercase tracking-wider text-muted hover:border-primary/40 hover:text-primary disabled:opacity-40"
                >
                  <AppIcon name="search" className="text-sm" />
                </button>
              </div>
              {results.length > 0 ? (
                <ul className="mt-2 space-y-1">
                  {results.slice(0, 5).map((team) => (
                    <li key={team.id}>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          run(() => api.academy.requestFixture("invite", team.id), t("fixtures.sent"))
                        }
                        className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-white/[0.04] disabled:opacity-40"
                      >
                        <span className="truncate font-headline text-[12px] text-frost">{team.name}</span>
                        <span className="font-label text-[9px] uppercase tracking-wider text-primary">
                          {t("fixtures.send")}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          </div>
        )}

        {state && state.incoming.length > 0 ? (
          <div className="mt-5 border-t border-white/5 pt-4">
            <div className="font-label text-[9px] uppercase tracking-[0.14em] text-faint">
              {t("fixtures.incoming")}
            </div>
            <ul className="mt-2 space-y-2">
              {state.incoming.map((row) => (
                <li
                  key={row.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/5 bg-white/[0.02] px-3 py-2"
                >
                  <span className="font-headline text-[12px] text-muted">{t("fixtures.incoming")}</span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => run(() => api.academy.acceptFixture(row.id), t("accepted"))}
                      className="rounded-lg bg-primary px-3 py-1.5 font-label text-[10px] font-bold uppercase tracking-wider text-on-primary disabled:opacity-40"
                    >
                      {t("accept")}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => run(() => api.academy.declineFixture(row.id))}
                      className="rounded-lg border border-white/10 px-3 py-1.5 font-label text-[10px] uppercase tracking-wider text-faint hover:border-red-400/40 hover:text-red-300 disabled:opacity-40"
                    >
                      {t("decline")}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </section>

      <section className="rounded-2xl border border-white/5 bg-surface-container/40">
        <header className="border-b border-white/5 px-5 py-3 font-label text-[10px] font-black uppercase tracking-[0.18em] text-muted">
          {t("fixtures.recent")}
        </header>
        {!state || state.recent.length === 0 ? (
          <p className="px-5 py-10 text-center font-headline text-[12px] text-faint">
            {t("fixtures.noRecent")}
          </p>
        ) : (
          <ul className="divide-y divide-white/5">
            {state.recent.map((row) => {
              const won = row.homeScore > row.awayScore;
              const drawn = row.homeScore === row.awayScore;
              return (
                <li key={row.id} className="flex items-center gap-3 px-5 py-3">
                  <span className="w-16 font-label text-[9px] uppercase tracking-wider text-faint">
                    S{row.season} W{row.week}
                  </span>
                  <span className="min-w-0 flex-1 truncate font-headline text-[13px] text-frost">
                    {row.opponent?.name ?? t("fixtures.sparring")}
                  </span>
                  <span className="rounded border border-white/10 px-1.5 py-0.5 font-label text-[8px] uppercase tracking-wider text-faint">
                    {row.kind === "sparring" ? t("fixtures.sparring") : row.kind ?? "—"}
                  </span>
                  <span
                    className={
                      "w-14 text-right font-headline text-sm font-black tabular-nums " +
                      (drawn ? "text-muted" : won ? "text-primary" : "text-red-300")
                    }
                  >
                    {row.homeScore}–{row.awayScore}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {toast ? <Toast kind={toast.kind} text={toast.text} /> : null}
    </div>
  );
}
