"use client";

import { AppIcon } from "@/components/icons/AppIcon";
import Link from "next/link";
import React, { useCallback, useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { api, type AcademyFixturesState, type SearchTeamResult } from "@/lib/api";
import { PageHeader, Toast } from "@/components/academy/AcademyUi";

export default function AcademyFixturesPage() {
  const t = useTranslations("youth.academy.fixtures");
  const tAcademy = useTranslations("youth.academy");
  const locale = useLocale();

  const [state, setState] = useState<AcademyFixturesState | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchTeamResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [toast, setToast] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  const load = useCallback(async () => {
    const next = await api.academy.fixtures();
    setState(next);
  }, []);

  useEffect(() => {
    let cancelled = false;
    load()
      .catch((err: unknown) => {
        if (!cancelled) {
          setToast({
            kind: "error",
            text: err instanceof Error ? err.message : "fixtures load failed",
          });
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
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

  useEffect(() => {
    const q = query.trim();
    if (q.length < 3) {
      setResults([]);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const id = setTimeout(() => {
      api.search
        .teams(q, undefined, 5)
        .then((rows) => {
          if (!cancelled) setResults(rows);
        })
        .catch(() => {
          if (!cancelled) setResults([]);
        })
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, 320);
    return () => {
      cancelled = true;
      clearTimeout(id);
    };
  }, [query]);

  const run = async (fn: () => Promise<unknown>, success?: string) => {
    setBusy(true);
    try {
      await fn();
      if (success) setToast({ kind: "success", text: success });
      await load();
    } catch (err) {
      setToast({ kind: "error", text: err instanceof Error ? err.message : "action failed" });
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center px-8 py-24">
        <AppIcon name="progress_activity" className="animate-spin text-2xl text-primary/70" />
      </div>
    );
  }

  const request = state?.request ?? null;
  const incoming = state?.incoming ?? [];
  const recent = state?.recent ?? [];

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-6 py-6 sm:px-8">
      <Link
        href={"/" + locale + "/academy"}
        className="inline-flex items-center gap-1 font-label text-[10px] font-bold uppercase tracking-wider text-faint transition-colors hover:text-primary"
      >
        <AppIcon name="arrow_back" className="text-sm" />
        {tAcademy("title")}
      </Link>

      <PageHeader
        kicker="FIXTURES"
        title={t("title")}
        subtitle={t("subtitle")}
        right={
          <div className="font-headline text-sm font-black text-frost">
            S{state?.season} · W{state?.week}
          </div>
        }
      />

      <section className="rounded-2xl border border-white/5 bg-surface-container/40 p-6">
        <h2 className="font-headline text-sm font-black uppercase tracking-wider text-frost">
          {t("thisWeek")}
        </h2>

        {request ? (
          <div className="mt-4 flex flex-wrap items-center gap-4 rounded-xl border border-primary/20 bg-primary/5 px-4 py-4">
            <AppIcon
              name={request.status === "accepted" ? "handshake" : "hourglass_top"}
              className="text-xl text-primary"
            />
            <div className="flex-1">
              <div className="font-headline text-sm font-bold text-frost">
                {request.status === "accepted" ? t("accepted") : t("waiting")}
              </div>
              <div className="font-label text-[10px] uppercase tracking-wider text-faint">
                {request.kind === "pool" ? t("pool") : t("invite")}
              </div>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => run(() => api.academy.cancelFixture(request.id))}
              className="rounded-lg border border-white/10 px-3 py-1.5 font-label text-[10px] font-bold uppercase tracking-wider text-faint transition-colors hover:border-red-400/40 hover:text-red-300"
            >
              {t("cancel")}
            </button>
          </div>
        ) : (
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <div className="rounded-xl border border-white/5 bg-white/[0.02] p-5">
              <div className="flex items-center gap-2">
                <AppIcon name="groups" className="text-base text-primary/80" />
                <h3 className="font-headline text-sm font-bold text-frost">{t("pool")}</h3>
              </div>
              <p className="mt-2 min-h-[2.5rem] text-[11px] leading-relaxed text-faint">{t("poolHint")}</p>
              <button
                type="button"
                disabled={busy}
                onClick={() => run(() => api.academy.requestFixture("pool"), t("sent"))}
                className="mt-4 w-full rounded-lg bg-primary px-4 py-2 font-label text-[11px] font-bold uppercase tracking-wider text-on-primary transition-opacity disabled:opacity-40"
              >
                {t("pool")}
              </button>
            </div>

            <div className="rounded-xl border border-white/5 bg-white/[0.02] p-5">
              <div className="flex items-center gap-2">
                <AppIcon name="mail" className="text-base text-primary/80" />
                <h3 className="font-headline text-sm font-bold text-frost">{t("invite")}</h3>
              </div>
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t("searchPlaceholder")}
                className="mt-3 w-full rounded-lg border border-white/10 bg-surface px-3 py-2 font-headline text-xs text-frost placeholder:text-faint focus:border-primary/40 focus:outline-none"
              />
              <div className="mt-2 space-y-1">
                {searching ? (
                  <div className="flex items-center gap-2 py-2 text-[11px] text-faint">
                    <AppIcon name="progress_activity" className="animate-spin text-sm" />
                  </div>
                ) : (
                  results.map((row) => (
                    <button
                      key={row.id}
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        run(() => api.academy.requestFixture("invite", row.id), t("sent"))
                      }
                      className="flex w-full items-center justify-between gap-2 rounded-lg border border-white/5 px-3 py-2 text-left transition-colors hover:border-primary/40"
                    >
                      <span className="truncate font-headline text-xs text-frost">{row.name}</span>
                      <span className="shrink-0 font-label text-[9px] font-bold uppercase tracking-wider text-primary/80">
                        {t("send")}
                      </span>
                    </button>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-white/5 bg-surface-container/40 p-6">
        <h2 className="font-headline text-sm font-black uppercase tracking-wider text-frost">
          {t("incoming")}
        </h2>
        {incoming.length === 0 ? (
          <p className="mt-3 font-headline text-xs text-faint">{t("noIncoming")}</p>
        ) : (
          <ul className="mt-3 divide-y divide-white/5">
            {incoming.map((row) => (
              <li key={row.id} className="flex items-center gap-3 py-3">
                <AppIcon name="mail" className="text-base text-secondary" />
                <div className="flex-1">
                  <div className="font-headline text-xs text-frost">{t("invite")}</div>
                  <div className="font-label text-[9px] uppercase tracking-wider text-faint">
                    S{row.season} · W{row.week}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => run(() => api.academy.acceptFixture(row.id), t("accepted"))}
                  className="rounded-md bg-primary px-3 py-1.5 font-label text-[10px] font-bold uppercase tracking-wider text-on-primary"
                >
                  {t("accept")}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => run(() => api.academy.declineFixture(row.id))}
                  className="rounded-md border border-white/10 px-3 py-1.5 font-label text-[10px] font-bold uppercase tracking-wider text-faint transition-colors hover:text-frost"
                >
                  {t("decline")}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-2xl border border-white/5 bg-surface-container/40 p-6">
        <h2 className="font-headline text-sm font-black uppercase tracking-wider text-frost">
          {t("recent")}
        </h2>
        {recent.length === 0 ? (
          <p className="mt-3 font-headline text-xs text-faint">{t("noRecent")}</p>
        ) : (
          <ul className="mt-3 divide-y divide-white/5">
            {recent.map((row) => (
              <li key={row.id} className="flex items-center gap-3 py-3">
                <span className="w-16 shrink-0 font-label text-[9px] font-bold uppercase tracking-wider text-faint">
                  S{row.season}W{row.week}
                </span>
                <span className="flex-1 truncate font-headline text-xs text-frost">
                  {row.opponent ? row.opponent.name : t("sparring")}
                </span>
                {row.kind === "sparring" ? (
                  <span className="rounded border border-white/10 px-1.5 py-0.5 font-label text-[9px] uppercase tracking-wider text-faint">
                    {t("sparring")}
                  </span>
                ) : null}
                <span className="font-headline text-sm font-black tabular-nums text-frost">
                  {row.homeScore} - {row.awayScore}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {toast ? <Toast kind={toast.kind} text={toast.text} /> : null}
    </div>
  );
}