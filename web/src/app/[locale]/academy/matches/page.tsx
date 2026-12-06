"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import clsx from "clsx";
import { AppIcon } from "@/components/icons/AppIcon";
import { OwnTeamOnlyNotice, useOwnTeamAccess } from "@/components/OwnTeamOnlyNotice";
import { AcademyFoundPanel } from "@/components/academy/AcademyFound";
import { AcademyLoading, Toast } from "@/components/academy/AcademyUi";
import { GlassPanel } from "@/components/ui/GlassPanel";
import { KickerLabel } from "@/components/ui/KickerLabel";
import { api, type AcademyFixturesState } from "@/lib/api";

function AcademyMatchesContent() {
  const t = useTranslations("youth.academy");
  const tf = useTranslations("youth.academy.fixtures");
  const locale = useLocale();
  const { isOwnTeam, authLoading } = useOwnTeamAccess();

  const [state, setState] = useState<AcademyFixturesState | null>(null);
  const [founded, setFounded] = useState(true);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  const refresh = useCallback(async () => {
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

    api.academy
      .overview()
      .then(async (ov) => {
        if (cancelled) return;
        if (!ov.academy) {
          setFounded(false);
          return;
        }
        setFounded(true);
        const fixtures = await api.academy.fixtures();
        if (!cancelled) setState(fixtures);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setToast({
            kind: "error",
            text: err instanceof Error ? err.message : t("errors.load"),
          });
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOwnTeam, t]);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(id);
  }, [toast]);

  const run = async (fn: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    try {
      await fn();
      await refresh();
      if (done) setToast({ kind: "success", text: done });
    } catch (err: unknown) {
      setToast({
        kind: "error",
        text: err instanceof Error ? err.message : t("errors.action"),
      });
    } finally {
      setBusy(false);
    }
  };

  if (!authLoading && !isOwnTeam) {
    return <OwnTeamOnlyNotice message={t("ownTeamOnly")} />;
  }

  if (loading) {
    return <MatchesSkeleton />;
  }

  if (!founded) {
    return <AcademyFoundPanel onFounded={refresh} />;
  }

  const played =
    state?.request?.status === "accepted" ||
    Boolean(
      state?.recent.some(
        (row) => row.season === state.season && row.week === state.week,
      ),
    );
  const openRequest =
    !played && state?.request && state.request.status === "open"
      ? state.request
      : null;
  const incoming = state?.incoming ?? [];
  const weekRows = state?.recent ?? [];

  return (
    <div className="mx-auto w-full max-w-[1040px] p-4 md:p-6 lg:p-8">
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_300px] xl:grid-cols-[minmax(0,1fr)_320px]">
        {/* Main Column — Recent Matches */}
        <div className="min-w-0">
          <GlassPanel className="overflow-hidden !p-0 border border-white/[0.06]">
            <div className="flex items-center justify-between gap-2 border-b border-white/[0.05] px-5 py-3.5">
              <div className="flex items-center gap-2">
                <AppIcon name="history" className="text-base text-primary/80" />
                <KickerLabel>{tf("recent")}</KickerLabel>
              </div>
              {weekRows.length > 0 && (
                <span className="font-mono text-kicker font-bold tabular-nums text-outline">
                  {weekRows.length}
                </span>
              )}
            </div>

            {weekRows.length === 0 ? (
              <div className="flex items-center gap-2.5 px-5 py-6 text-label text-on-surface-variant/75">
                <AppIcon name="sports_soccer" className="text-base text-outline" />
                <span>{tf("noRecent")}</span>
              </div>
            ) : (
              <ul className="divide-y divide-white/[0.05]">
                {weekRows.map((row) => {
                  const result =
                    row.homeScore > row.awayScore
                      ? "W"
                      : row.homeScore === row.awayScore
                        ? "D"
                        : "L";
                  return (
                    <li
                      key={row.id}
                      className="flex items-center gap-3 px-5 py-3 transition-colors hover:bg-white/[0.02]"
                    >
                      <span
                        className={clsx(
                          "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border font-headline text-xs font-black",
                          result === "W" &&
                            "border-primary/40 bg-primary/15 text-primary",
                          result === "D" &&
                            "border-white/10 bg-white/[0.05] text-on-surface-variant",
                          result === "L" &&
                            "border-error/30 bg-error/10 text-error",
                        )}
                      >
                        {result === "W"
                          ? tf("resultW")
                          : result === "D"
                            ? tf("resultD")
                            : tf("resultL")}
                      </span>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="truncate font-headline text-body font-bold text-on-surface">
                            {row.opponent?.name ?? tf("sparring")}
                          </span>
                          <span className="shrink-0 rounded border border-white/[0.08] bg-white/[0.03] px-1.5 py-0.2 font-label text-[10px] text-on-surface-variant">
                            {row.kind === "sparring"
                              ? tf("sparring")
                              : tf("kindAcademy")}
                          </span>
                        </div>
                        <span className="block font-mono text-kicker tabular-nums text-outline">
                          {t("overview.week", {
                            season: row.season,
                            week: row.week,
                          })}
                        </span>
                      </div>

                      <span
                        className={clsx(
                          "shrink-0 font-headline text-base font-black tabular-nums",
                          result === "W" && "text-primary",
                          result === "L" && "text-error",
                          result === "D" && "text-on-surface",
                        )}
                      >
                        {row.homeScore} - {row.awayScore}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </GlassPanel>
        </div>

        {/* Right Sidebar — Pool Matchmaking + Incoming Invites */}
        <aside className="space-y-4 lg:sticky lg:top-22">
          {/* This Week / Join Pool */}
          <GlassPanel className="relative overflow-hidden !p-0 border border-white/[0.06]">
            <div
              aria-hidden
              className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-primary/45 to-transparent"
            />

            <div className="px-5 py-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <AppIcon name="groups" className="text-base text-primary/80" />
                  <KickerLabel>{tf("pool")}</KickerLabel>
                </div>
                {state && (
                  <span className="rounded bg-white/[0.05] px-1.5 py-0.5 font-mono text-kicker font-bold tabular-nums text-on-surface-variant">
                    {t("overview.week", {
                      season: state.season,
                      week: state.week,
                    })}
                  </span>
                )}
              </div>

              {played ? (
                <div className="mt-3 flex items-start gap-2.5 rounded-xl border border-primary/20 bg-primary/[0.06] px-3 py-2.5">
                  <AppIcon
                    name="check_circle"
                    className="mt-0.5 shrink-0 text-base text-primary"
                  />
                  <div>
                    <p className="font-headline text-label font-bold text-on-surface">
                      {tf("alreadyPlayed")}
                    </p>
                    <p className="mt-0.5 text-kicker text-on-surface-variant">
                      {tf("nextWeekHint")}
                    </p>
                  </div>
                </div>
              ) : openRequest ? (
                <div className="mt-3 space-y-3">
                  <div className="flex items-start gap-2.5 rounded-xl border border-signal-amber/25 bg-signal-amber/[0.08] px-3 py-2.5">
                    <AppIcon
                      name={openRequest.kind === "pool" ? "groups" : "mail"}
                      className="mt-0.5 shrink-0 text-base text-signal-amber"
                    />
                    <div>
                      <p className="font-headline text-label font-bold text-signal-amber">
                        {openRequest.kind === "pool"
                          ? tf("inPool")
                          : tf("waiting")}
                      </p>
                      <p className="mt-0.5 text-kicker text-on-surface-variant">
                        {openRequest.kind === "pool"
                          ? tf("poolHint")
                          : tf("inviteWaitingHint")}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void run(() => api.academy.cancelFixture(openRequest.id))
                    }
                    className="w-full rounded-xl border border-white/10 px-3 py-2 font-label text-label font-bold text-on-surface-variant transition-colors hover:border-error/40 hover:text-error disabled:opacity-40"
                  >
                    {tf("cancel")}
                  </button>
                </div>
              ) : (
                <div className="mt-3 space-y-3">
                  <p className="text-label leading-relaxed text-on-surface-variant">
                    {tf("poolHint")}
                  </p>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void run(() => api.academy.requestFixture("pool"))
                    }
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-primary px-4 py-2.5 font-label text-label font-black text-on-primary transition-all duration-quick hover:bg-primary/90 active:scale-[0.98] disabled:opacity-40"
                  >
                    <AppIcon name="groups" className="text-sm" />
                    <span>{tf("joinPool")}</span>
                  </button>
                  <p className="text-kicker leading-relaxed text-outline">
                    {tf("inviteFromOverviewHint")}
                  </p>
                </div>
              )}
            </div>
          </GlassPanel>

          {/* Incoming Invites */}
          <GlassPanel className="overflow-hidden !p-0 border border-white/[0.06]">
            <div className="flex items-center justify-between gap-2 border-b border-white/[0.05] px-5 py-3">
              <div className="flex items-center gap-2">
                <AppIcon name="mail" className="text-base text-primary/80" />
                <KickerLabel>{tf("incoming")}</KickerLabel>
              </div>
              {incoming.length > 0 && (
                <span className="rounded-full border border-signal-amber/25 bg-signal-amber/10 px-2 py-0.5 font-mono text-kicker font-bold tabular-nums text-signal-amber">
                  {incoming.length}
                </span>
              )}
            </div>

            {incoming.length === 0 ? (
              <div className="flex items-center gap-2.5 px-5 py-3.5 text-label text-on-surface-variant/75">
                <AppIcon name="inbox" className="text-base text-outline" />
                <span>{tf("noIncoming")}</span>
              </div>
            ) : (
              <ul className="divide-y divide-white/[0.05]">
                {incoming.map((row) => (
                  <li key={row.id} className="space-y-2.5 px-5 py-3">
                    <Link
                      href={`/${locale}/teams/${row.fromTeamId}`}
                      className="flex items-center gap-2 text-label text-on-surface transition-colors hover:text-primary"
                    >
                      <AppIcon
                        name="mail"
                        className="shrink-0 text-sm text-signal-amber"
                      />
                      <span className="truncate font-headline font-semibold">
                        {tf("incomingRow")}
                      </span>
                    </Link>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void run(
                            () => api.academy.acceptFixture(row.id),
                            t("accepted"),
                          )
                        }
                        className="flex-1 rounded-lg bg-primary px-3 py-1.5 font-label text-kicker font-black text-on-primary transition-opacity hover:opacity-90 disabled:opacity-40"
                      >
                        {t("accept")}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void run(() => api.academy.declineFixture(row.id))
                        }
                        className="flex-1 rounded-lg border border-white/10 px-3 py-1.5 font-label text-kicker font-bold text-on-surface-variant transition-colors hover:border-error/40 hover:text-error disabled:opacity-40"
                      >
                        {t("decline")}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </GlassPanel>
        </aside>
      </div>

      {toast ? <Toast kind={toast.kind} text={toast.text} /> : null}
    </div>
  );
}

function MatchesSkeleton() {
  return (
    <div className="mx-auto w-full max-w-[1040px] p-4 md:p-6 lg:p-8">
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_300px] xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="glass-panel h-56 animate-pulse rounded-2xl border border-white/[0.05]" />
        <aside className="space-y-4">
          <div className="glass-panel h-36 animate-pulse rounded-2xl border border-white/[0.05]" />
          <div className="glass-panel h-24 animate-pulse rounded-2xl border border-white/[0.05]" />
        </aside>
      </div>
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
