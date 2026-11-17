"use client";

import { AppIcon } from "@/components/icons/AppIcon";
import Link from "next/link";
import React, { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { api, type AcademyPlayerDetail, type AcademyPromise } from "@/lib/api";
import { ConfirmDialog, ReadinessMeter, ScaledBar, Toast } from "@/components/academy/AcademyUi";

export default function AcademyPlayerPage() {
  const t = useTranslations("youth.academy");
  const tPlayer = useTranslations("youth.academy.player");
  const tSkills = useTranslations("squad.skills");
  const locale = useLocale();
  const params = useParams<{ id: string }>();
  const playerId = Number(params?.id);

  const [player, setPlayer] = useState<AcademyPlayerDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState<"promote" | "release" | null>(null);
  const [points, setPoints] = useState(0);
  const [observing, setObserving] = useState<"physical" | "review" | null>(null);
  const [promises, setPromises] = useState<AcademyPromise[]>([]);
  const [promiseBusy, setPromiseBusy] = useState(false);
  const [toast, setToast] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  const load = useCallback(async () => {
    if (!Number.isFinite(playerId)) return;
    const [detail, overview, promiseRows] = await Promise.all([
      api.academy.player(playerId),
      api.academy.overview(),
      api.academy.promises(),
    ]);
    setPlayer(detail);
    setPoints(overview.academy?.observationPoints ?? 0);
    setPromises(promiseRows);
  }, [playerId]);

  useEffect(() => {
    let cancelled = false;
    load()
      .catch((err: unknown) => {
        if (!cancelled) {
          setToast({
            kind: "error",
            text: err instanceof Error ? err.message : "player load failed",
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

  const runObserve = async (kind: "physical" | "review") => {
    if (!player) return;
    setObserving(kind);
    try {
      const result = await api.academy.observe(player.id, kind);
      setPlayer(result);
      setPoints(result.observationPoints);
      setToast({
        kind: "success",
        text: kind === "physical" ? tPlayer("observedPhysical") : tPlayer("observedReview"),
      });
    } catch (err) {
      setToast({ kind: "error", text: err instanceof Error ? err.message : "observe failed" });
    } finally {
      setObserving(null);
    }
  };

  const makePromise = async (type: "appearances" | "promotion", target: number) => {
    if (!player) return;
    setPromiseBusy(true);
    try {
      await api.academy.createPromise(player.id, type, target);
      setToast({ kind: "success", text: t("promise.created") });
      setPromises(await api.academy.promises());
    } catch (err) {
      setToast({ kind: "error", text: err instanceof Error ? err.message : "promise failed" });
    } finally {
      setPromiseBusy(false);
    }
  };

  const withdrawPromise = async (id: string) => {
    setPromiseBusy(true);
    try {
      await api.academy.cancelPromise(id);
      setToast({ kind: "success", text: t("promise.cancelledToast") });
      setPromises(await api.academy.promises());
    } catch (err) {
      setToast({ kind: "error", text: err instanceof Error ? err.message : "promise failed" });
    } finally {
      setPromiseBusy(false);
    }
  };

  const runAction = async () => {
    if (!pending || !player) return;
    const kind = pending;
    setPending(null);
    try {
      if (kind === "promote") {
        await api.academy.promote(player.id);
        setToast({ kind: "success", text: t("promoted", { name: player.name }) });
      } else {
        await api.academy.release(player.id);
        setToast({ kind: "success", text: t("released", { name: player.name }) });
      }
      await load();
    } catch (err) {
      setToast({ kind: "error", text: err instanceof Error ? err.message : "action failed" });
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center px-8 py-24">
        <AppIcon name="progress_activity" className="animate-spin text-2xl text-primary/70" />
      </div>
    );
  }

  if (!player) {
    return (
      <div className="mx-auto max-w-4xl px-6 py-10">
        <Link
          href={"/" + locale + "/academy"}
          className="font-label text-[10px] font-bold uppercase tracking-wider text-faint hover:text-primary"
        >
          ← {tPlayer("back")}
        </Link>
        <p className="mt-6 font-headline text-sm text-muted">{t("emptyRoster")}</p>
      </div>
    );
  }

  const initials = player.name
    .split(" ")
    .map((part) => part.charAt(0))
    .slice(0, 2)
    .join("")
    .toUpperCase();

  const bandLabel: Record<string, string> = {
    ready: t("readiness.ready"),
    caution: t("readiness.caution"),
    blocked: t("readiness.blocked"),
  };

  const myPromises = promises.filter((row) => row.playerId === player.id);
  const openPromise = myPromises.find((row) => row.status === "open") ?? null;
  const lastResolved = myPromises.find((row) => row.status !== "open") ?? null;
  const promiseTypeLabel: Record<string, string> = {
    appearances: t("promise.typeAppearances"),
    promotion: t("promise.typePromotion"),
  };
  const promiseStatusLabel: Record<string, string> = {
    fulfilled: t("promise.statusFulfilled"),
    broken: t("promise.statusBroken"),
    cancelled: t("promise.statusCancelled"),
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-6 py-6 sm:px-8">
      <Link
        href={"/" + locale + "/academy"}
        className="inline-flex items-center gap-1 font-label text-[10px] font-bold uppercase tracking-wider text-faint transition-colors hover:text-primary"
      >
        <AppIcon name="arrow_back" className="text-sm" />
        {tPlayer("back")}
      </Link>

      <header className="flex flex-wrap items-center gap-4 rounded-2xl border border-white/5 bg-surface-container/40 p-6">
        <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-primary/20 bg-primary/10 font-headline text-lg font-black text-primary">
          {initials}
        </div>
        <div className="min-w-0 flex-1">
          <h1 className="truncate font-headline text-2xl font-black tracking-tight text-frost">
            {player.name}
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 font-label text-[10px] uppercase tracking-wider text-faint">
            <span className="rounded border border-white/10 px-1.5 py-0.5 text-muted">{player.position ?? "—"}</span>
            <span>{player.age}</span>
            <span className="text-white/10">·</span>
            <span>{tPlayer("awareness", { n: player.awareness })}</span>
            {player.slotIndex !== null ? (
              <>
                <span className="text-white/10">·</span>
                <span className="text-primary">
                  {t("slot", { index: player.slotIndex + 1 })}
                </span>
              </>
            ) : null}
          </div>
        </div>
        <div className="flex items-center gap-4">
          <div className="text-right">
            <div className="font-headline text-3xl font-black tabular-nums text-frost">{player.overall}</div>
            <div className="font-label text-[9px] uppercase tracking-[0.2em] text-faint">{t("colOvr")}</div>
          </div>
          <div className="flex flex-col gap-1">
            <button
              type="button"
              onClick={() => setPending("promote")}
              className="rounded-lg bg-primary px-3 py-1.5 font-label text-[10px] font-bold uppercase tracking-wider text-on-primary"
            >
              {t("actions.promote")}
            </button>
            <button
              type="button"
              onClick={() => setPending("release")}
              className="rounded-lg border border-white/10 px-3 py-1.5 font-label text-[10px] font-bold uppercase tracking-wider text-faint transition-colors hover:border-red-400/40 hover:text-red-300"
            >
              {t("actions.release")}
            </button>
          </div>
        </div>
      </header>

      <div className="grid gap-6 lg:grid-cols-3">
        <section className="lg:col-span-2 rounded-2xl border border-white/5 bg-surface-container/40 p-6">
          <h2 className="font-headline text-sm font-black uppercase tracking-wider text-frost">
            {tPlayer("skills")}
          </h2>
          <div className="mt-4 grid gap-x-8 gap-y-3 sm:grid-cols-2">
            {player.skills.map((skill) => {
              const exact = skill.awareness === 3;
              const fogged = skill.awareness === 0;
              return (
                <div key={skill.key} className="space-y-1.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="truncate font-headline text-xs text-muted">{tSkills(skill.key)}</span>
                    <span className="font-label text-[10px] font-bold tabular-nums text-frost">
                      {fogged ? "?" : exact ? skill.value : skill.min + "-" + skill.max}
                    </span>
                  </div>
                  <ScaledBar
                    min={skill.min}
                    max={skill.max}
                    value={skill.value}
                    fogged={fogged}
                    exact={exact}
                  />
                </div>
              );
            })}
          </div>
        </section>

        <div className="space-y-6">
          <section className="rounded-2xl border border-white/5 bg-surface-container/40 p-5">
            <h2 className="font-headline text-sm font-black uppercase tracking-wider text-frost">
              {t("colReadiness")}
            </h2>
            <div className="mt-4 flex items-center justify-between">
              <ReadinessMeter score={player.readiness.score} band={player.readiness.band} />
              <span className="font-label text-[10px] font-bold uppercase tracking-wider text-muted">
                {bandLabel[player.readiness.band] ?? player.readiness.band}
              </span>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-3 border-t border-white/5 pt-4">
              <div>
                <div className="font-label text-[9px] uppercase tracking-[0.2em] text-faint">
                  {tPlayer("potential")}
                </div>
                <div className="mt-1 font-headline text-sm font-black text-frost">
                  {player.potentialTier ?? tPlayer("unknown")}
                </div>
              </div>
              <div>
                <div className="font-label text-[9px] uppercase tracking-[0.2em] text-faint">
                  {tPlayer("awareness", { n: player.awareness })}
                </div>
                <div className="mt-2 flex gap-1">
                  {[1, 2, 3].map((i) => (
                    <span
                      key={i}
                      className={
                        "h-1.5 flex-1 rounded-full " +
                        (i <= player.awareness ? "bg-primary" : "bg-white/10")
                      }
                    />
                  ))}
                </div>
              </div>
            </div>
          </section>

          <section className="rounded-2xl border border-white/5 bg-surface-container/40 p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-headline text-sm font-black uppercase tracking-wider text-frost">
                {tPlayer("observeTitle")}
              </h2>
              <span className="font-label text-[10px] font-bold tabular-nums text-primary">
                {tPlayer("observePoints", { points })}
              </span>
            </div>
            <p className="mt-2 font-headline text-[11px] leading-relaxed text-faint">
              {tPlayer("observeHint")}
            </p>
            <div className="mt-4 space-y-2">
              <button
                type="button"
                disabled={observing !== null || points < 1 || player.awareness >= 3}
                onClick={() => runObserve("physical")}
                className="flex w-full items-center justify-between rounded-lg border border-white/10 px-3 py-2 text-left transition-colors hover:border-primary/40 disabled:opacity-30"
              >
                <span className="font-headline text-xs text-frost">{tPlayer("observePhysical")}</span>
                <span className="font-label text-[9px] uppercase tracking-wider text-faint">
                  {tPlayer("observeCost", { cost: 1 })}
                </span>
              </button>
              <button
                type="button"
                disabled={observing !== null || points < 2 || player.potentialKnown}
                onClick={() => runObserve("review")}
                className="flex w-full items-center justify-between rounded-lg border border-white/10 px-3 py-2 text-left transition-colors hover:border-primary/40 disabled:opacity-30"
              >
                <span className="font-headline text-xs text-frost">{tPlayer("observeReview")}</span>
                <span className="font-label text-[9px] uppercase tracking-wider text-faint">
                  {tPlayer("observeCost", { cost: 2 })}
                </span>
              </button>
            </div>
          </section>

          <section className="rounded-2xl border border-white/5 bg-surface-container/40 p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-headline text-sm font-black uppercase tracking-wider text-frost">
                {t("promise.title")}
              </h2>
              {openPromise ? (
                <span className="rounded border border-primary/30 bg-primary/10 px-1.5 py-0.5 font-label text-[9px] font-bold uppercase tracking-wider text-primary">
                  {promiseTypeLabel[openPromise.type] ?? openPromise.type}
                </span>
              ) : null}
            </div>
            <p className="mt-2 font-headline text-[11px] leading-relaxed text-faint">
              {t("promise.hint")}
            </p>
            {openPromise ? (
              <div className="mt-4 space-y-2">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-label text-[10px] uppercase tracking-wider text-muted">
                    {t("promise.progress", { progress: openPromise.progress, target: openPromise.target })}
                  </span>
                  <span className="font-label text-[10px] font-bold tabular-nums text-primary">
                    {openPromise.percent}%
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                  <div
                    className="h-full rounded-full bg-primary"
                    style={{ width: Math.min(100, Math.max(0, openPromise.percent)) + "%" }}
                  />
                </div>
                <button
                  type="button"
                  disabled={promiseBusy}
                  onClick={() => withdrawPromise(openPromise.id)}
                  className="mt-1 w-full rounded-lg border border-white/10 px-3 py-2 font-label text-[10px] font-bold uppercase tracking-wider text-faint transition-colors hover:border-red-400/40 hover:text-red-300 disabled:opacity-30"
                >
                  {t("promise.cancel")}
                </button>
              </div>
            ) : (
              <div className="mt-4 space-y-2">
                <button
                  type="button"
                  disabled={promiseBusy}
                  onClick={() => makePromise("appearances", 10)}
                  className="flex w-full items-center justify-between rounded-lg border border-white/10 px-3 py-2 text-left transition-colors hover:border-primary/40 disabled:opacity-30"
                >
                  <span className="font-headline text-xs text-frost">
                    {t("promise.makeApps", { target: 10 })}
                  </span>
                  <AppIcon name="handshake" className="text-sm text-primary/70" />
                </button>
                <button
                  type="button"
                  disabled={promiseBusy}
                  onClick={() => makePromise("promotion", 1)}
                  className="flex w-full items-center justify-between rounded-lg border border-white/10 px-3 py-2 text-left transition-colors hover:border-primary/40 disabled:opacity-30"
                >
                  <span className="font-headline text-xs text-frost">{t("promise.makePromotion")}</span>
                  <AppIcon name="arrow_upward" className="text-sm text-primary/70" />
                </button>
              </div>
            )}
            {lastResolved ? (
              <div className="mt-4 flex items-center justify-between gap-2 border-t border-white/5 pt-3">
                <span className="font-label text-[9px] uppercase tracking-[0.2em] text-faint">
                  S{lastResolved.season} · {promiseTypeLabel[lastResolved.type] ?? lastResolved.type}
                </span>
                <span
                  className={
                    "font-label text-[9px] font-bold uppercase tracking-wider " +
                    (lastResolved.status === "fulfilled" ? "text-primary" : "text-red-300")
                  }
                >
                  {promiseStatusLabel[lastResolved.status] ?? lastResolved.status}
                </span>
              </div>
            ) : null}
          </section>

          <section className="rounded-2xl border border-white/5 bg-surface-container/40 p-5">
            <h2 className="font-headline text-sm font-black uppercase tracking-wider text-frost">
              {tPlayer("history")}
            </h2>            {player.history.length === 0 ? (
              <p className="mt-3 font-headline text-xs text-faint">{tPlayer("noHistory")}</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {player.history.map((row, idx) => (
                  <li
                    key={String(row.season) + "-" + String(row.week) + "-" + String(idx)}
                    className="flex items-center justify-between gap-2 border-b border-white/5 pb-2 last:border-0"
                  >
                    <div className="min-w-0">
                      <div className="font-headline text-[11px] text-frost">
                        S{row.season} · W{row.week}
                      </div>
                      <div className="font-label text-[9px] uppercase tracking-wider text-faint">
                        {row.skillKey ? tSkills(row.skillKey) : "—"} ·{" "}
                        {tPlayer("exposure", { minutes: row.exposureMinutes })}
                      </div>
                    </div>
                    <span className="font-label text-[10px] font-bold tabular-nums text-primary/80">
                      {row.tp.toFixed(1)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>

      <ConfirmDialog
        open={pending !== null}
        title={pending === "release" ? t("actions.release") : t("actions.promote")}
        body={
          pending === "promote"
            ? t("promoteConfirm", { name: player.name })
            : t("releaseConfirm", { name: player.name })
        }
        confirmLabel={t("confirm")}
        cancelLabel={t("cancel")}
        danger={pending === "release"}
        onConfirm={runAction}
        onCancel={() => setPending(null)}
      />

      {toast ? <Toast kind={toast.kind} text={toast.text} /> : null}
    </div>
  );
}