"use client";

import { AppIcon } from "@/components/icons/AppIcon";
import { OwnTeamOnlyNotice, useOwnTeamAccess } from "@/components/OwnTeamOnlyNotice";
import { Suspense, useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { api, type AcademyFixturesState, type SearchTeamResult } from "@/lib/api";
import { AcademyFoundPanel } from "@/components/academy/AcademyFound";
import clsx from "clsx";
import { AcademyLoading, SectionTitle, Toast } from "@/components/academy/AcademyUi";

function AcademyMatchesContent() {
  const t = useTranslations("youth.academy");
  const { isOwnTeam, authLoading } = useOwnTeamAccess();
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
    if (!isOwnTeam) return;
    let cancelled = false;
    load().catch((err: unknown) => {
      if (!cancelled) {
        setToast({ kind: "error", text: err instanceof Error ? err.message : t("errors.load") });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isOwnTeam, load, t]);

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
      setToast({ kind: "error", text: err instanceof Error ? err.message : t("errors.action") });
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

  if (!authLoading && !isOwnTeam) {
    return <OwnTeamOnlyNotice message={t("ownTeamOnly")} />;
  }

  if (!founded) {
    return <AcademyFoundPanel onFounded={load} />;
  }

  const weekRows = state?.recent ?? [];

  return (
    <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-5 p-4 md:p-6">

      <div className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-12">
        {/* This week — the hero card, like the senior next-match card */}
        <section className="glass-panel relative overflow-hidden rounded-2xl lg:col-span-7">
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-br from-primary/8 via-transparent to-transparent" />
          <div className="relative flex h-full flex-col p-5">
            <div className="mb-4 flex min-h-[24px] flex-wrap items-center gap-2">
              <h2 className="mr-auto flex items-center gap-2 font-headline text-sm font-bold text-on-surface">
                <AppIcon name="calendar_month" className="text-base text-primary" />
                {t("fixtures.thisWeek")}
              </h2>
              {played ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-1 font-label text-[10px] font-black uppercase tracking-[0.16em] text-primary">
                  <AppIcon name="check_circle" className="text-[11px]" />
                  {t("fixtures.alreadyPlayed")}
                </span>
              ) : state?.request ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-signal-amber/25 bg-signal-amber/10 px-2.5 py-1 font-label text-[10px] font-black uppercase tracking-[0.16em] text-signal-amber">
                  <AppIcon name="schedule" className="text-[11px]" />
                  {state.request.kind === "pool" ? t("fixtures.inPool") : t("fixtures.waiting")}
                </span>
              ) : null}
            </div>

            {played ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-2 py-6 text-center">
                <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                  <AppIcon name="sports_soccer" className="text-2xl" />
                </span>
                <p className="font-headline text-lg font-black text-on-surface">{t("fixtures.alreadyPlayed")}</p>
                <p className="text-label text-on-surface-variant">{t("fixtures.nextWeekHint")}</p>
              </div>
            ) : state?.request ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-3 py-6 text-center">
                <span className="relative flex h-14 w-14 items-center justify-center rounded-2xl bg-signal-amber/10 text-signal-amber">
                  <AppIcon name={state.request.kind === "pool" ? "groups" : "mail"} className="text-2xl" />
                  <span className="absolute -right-1 -top-1 h-3 w-3 animate-pulse rounded-full bg-signal-amber" />
                </span>
                <p className="font-headline text-lg font-black text-on-surface">
                  {state.request.kind === "pool" ? t("fixtures.inPool") : t("fixtures.waiting")}
                </p>
                <p className="max-w-sm text-label text-on-surface-variant">
                  {state.request.kind === "pool" ? t("fixtures.poolHint") : t("fixtures.inviteWaitingHint")}
                </p>
                {state.request.kind === "pool" ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => run(() => api.academy.cancelFixture(state.request!.id))}
                    className="mt-1 rounded-lg border border-white/10 px-3 py-1.5 font-label text-[10px] font-bold uppercase tracking-wider text-on-surface-variant transition-colors hover:border-error/40 hover:text-error disabled:opacity-40"
                  >
                    {t("fixtures.cancel")}
                  </button>
                ) : null}
              </div>
            ) : (
              <div className="grid flex-1 grid-cols-1 gap-3 md:grid-cols-2">
                <div className="flex flex-col rounded-xl border border-white/[0.06] bg-surface-container-lowest/60 p-4">
                  <div className="flex items-center gap-2">
                    <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
                      <AppIcon name="groups" className="text-[16px]" />
                    </span>
                    <span className="font-headline text-body font-bold text-on-surface">{t("fixtures.pool")}</span>
                  </div>
                  <p className="mt-2 flex-1 text-label leading-relaxed text-on-surface-variant">{t("fixtures.poolHint")}</p>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => run(() => api.academy.requestFixture("pool"))}
                    className="mt-4 w-full rounded-lg bg-primary px-3 py-2 font-label text-[11px] font-bold uppercase tracking-wider text-on-primary transition-opacity hover:opacity-90 disabled:opacity-40"
                  >
                    {t("fixtures.joinPool")}
                  </button>
                </div>

                <div className="flex flex-col rounded-xl border border-white/[0.06] bg-surface-container-lowest/60 p-4">
                  <div className="flex items-center gap-2">
                    <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-secondary/10 text-secondary">
                      <AppIcon name="mail" className="text-[16px]" />
                    </span>
                    <span className="font-headline text-body font-bold text-on-surface">{t("fixtures.invite")}</span>
                  </div>
                  <p className="mt-2 text-label leading-relaxed text-on-surface-variant">{t("fixtures.inviteHint")}</p>
                  <div className="mt-4 flex gap-2">
                    <input
                      value={query}
                      onChange={(event) => setQuery(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") onSearch();
                      }}
                      placeholder={t("fixtures.searchPlaceholder")}
                      className="min-w-0 flex-1 rounded-lg border border-outline-variant/30 bg-surface px-2.5 py-1.5 font-headline text-[12px] text-on-surface placeholder:text-outline focus:border-primary/40 focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={searching}
                      onClick={onSearch}
                      aria-label={t("fixtures.searchPlaceholder")}
                      className="rounded-lg border border-outline-variant/30 px-2.5 py-1.5 text-on-surface-variant transition-colors hover:border-primary/40 hover:text-primary disabled:opacity-40"
                    >
                      <AppIcon name="search" className="text-sm" />
                    </button>
                  </div>
                  <ul className="mt-2 space-y-1">
                    {results.slice(0, 5).map((team) => (
                      <li key={team.id}>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => run(() => api.academy.requestFixture("invite", team.id), t("fixtures.sent"))}
                          className="group flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-white/[0.04] disabled:opacity-40"
                        >
                          <span className="truncate font-headline text-[12px] text-on-surface">{team.name}</span>
                          <span className="inline-flex items-center gap-0.5 font-label text-[9px] font-bold uppercase tracking-wider text-primary">
                            {t("fixtures.send")}
                            <AppIcon name="chevron_right" className="text-[12px]" />
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Incoming invites */}
        <section className="glass-panel flex flex-col rounded-2xl p-5 lg:col-span-5">
          <SectionTitle icon="mail" count={state?.incoming.length ?? 0}>
            {t("fixtures.incoming")}
          </SectionTitle>
          {!state || state.incoming.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-outline-variant/25 bg-surface-container-low/40 px-6 py-10 text-center">
              <AppIcon name="inbox" className="text-3xl text-on-surface-variant/30" />
              <p className="text-label text-on-surface-variant">{t("fixtures.noIncoming")}</p>
            </div>
          ) : (
            <ul className="space-y-2">
              {state.incoming.map((row) => (
                <li
                  key={row.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border-l-2 border-l-signal-amber bg-surface-container/60 px-3 py-2.5"
                >
                  <span className="flex items-center gap-2 font-headline text-body text-on-surface">
                    <AppIcon name="mail" className="text-[16px] text-signal-amber" />
                    {t("fixtures.incomingRow")}
                  </span>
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
                      className="rounded-lg border border-white/10 px-3 py-1.5 font-label text-[10px] font-bold uppercase tracking-wider text-on-surface-variant transition-colors hover:border-error/40 hover:text-error disabled:opacity-40"
                    >
                      {t("decline")}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Recent results — same row as the senior /matches list */}
      <section className="flex flex-col gap-3">
        <div className="px-1">
          <h2 className="flex items-center gap-2 font-headline text-sm font-bold text-on-surface">
            <AppIcon name="history" className="text-base text-primary" />
            {t("fixtures.recent")}
            <span className="font-label text-[10px] font-black tracking-widest text-on-surface-variant/60">
              {weekRows.length}
            </span>
          </h2>
        </div>
        {weekRows.length === 0 ? (
          <div className="glass-panel rounded-2xl p-10 text-center">
            <AppIcon name="history" className="mb-2 block text-5xl text-on-surface-variant/30" />
            <p className="text-sm text-on-surface-variant">{t("fixtures.noRecent")}</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
            {weekRows.map((row) => {
              const result = row.homeScore > row.awayScore ? "W" : row.homeScore === row.awayScore ? "D" : "L";
              return (
                <div key={row.id} className="glass-panel flex items-center gap-3 rounded-2xl p-3">
                  <div
                    className={clsx(
                      "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border font-headline text-xs font-black",
                      result === "W" && "border-primary bg-primary text-on-primary shadow-[0_0_14px_rgba(0,228,121,0.45)]",
                      result === "D" && "border-white/10 bg-white/5 text-on-surface-variant",
                      result === "L" && "border-error/30 bg-error/10 text-error",
                    )}
                  >
                    {result === "W" ? t("fixtures.resultW") : result === "D" ? t("fixtures.resultD") : t("fixtures.resultL")}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="mb-0.5 flex items-center gap-2 font-label text-[10px] uppercase tracking-widest text-on-surface-variant">
                      <span className="rounded border border-white/10 px-1.5 py-px text-[9px]">
                        {row.kind === "sparring" ? t("fixtures.sparring") : t("fixtures.kindAcademy")}
                      </span>
                      <span>{t("overview.week", { season: row.season, week: row.week })}</span>
                    </div>
                    <div className="truncate font-headline text-sm font-bold text-on-surface">
                      {row.opponent?.name ?? t("fixtures.sparring")}
                    </div>
                  </div>
                  <p
                    className={clsx(
                      "shrink-0 font-headline text-lg font-black tabular-nums",
                      result === "W" && "text-primary",
                      result === "L" && "text-error",
                      result === "D" && "text-on-surface",
                    )}
                  >
                    {row.homeScore} - {row.awayScore}
                  </p>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {toast ? <Toast kind={toast.kind} text={toast.text} /> : null}
    </div>
  );
}

export default function AcademyMatchesPage() {
  return (
    <Suspense fallback={<AcademyLoading />}>
      <AcademyMatchesContent />
    </Suspense>
  );
}
