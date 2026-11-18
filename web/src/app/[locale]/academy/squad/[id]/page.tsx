"use client";

import { AppIcon } from "@/components/icons/AppIcon";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  api,
  type AcademyPlayerDetail,
  type AcademyPromise,
} from "@/lib/api";
import { ConfirmDialog, Toast } from "@/components/academy/AcademyUi";
import { AcademySkillGrid, FogLegend } from "@/components/academy/AcademyFog";
import { AwarenessPips } from "@/components/academy/AcademyPlayerList";

function StatTile({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-white/5 bg-white/[0.02] px-3 py-2">
      <div className="font-label text-[9px] uppercase tracking-[0.14em] text-faint">{label}</div>
      <div className="mt-0.5 font-headline text-sm font-black tabular-nums text-frost">{value}</div>
    </div>
  );
}

export default function AcademyDossierPage() {
  const t = useTranslations("youth.academy");
  const tSkills = useTranslations("squad.skills");
  const tCommon = useTranslations("common");
  const locale = useLocale();
  const params = useParams<{ id: string }>();
  const playerId = Number(params?.id);

  const [detail, setDetail] = useState<AcademyPlayerDetail | null>(null);
  const [promises, setPromises] = useState<AcademyPromise[]>([]);
  const [observationPoints, setObservationPoints] = useState(3);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<"promote" | "release" | null>(null);
  const [toast, setToast] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  const load = useCallback(async () => {
    if (!Number.isFinite(playerId)) return;
    const [player, ov, promiseList] = await Promise.all([
      api.academy.player(playerId),
      api.academy.overview(),
      api.academy.promises(),
    ]);
    setDetail(player);
    setObservationPoints(ov.academy?.observationPoints ?? 3);
    setPromises(promiseList.filter((row) => row.playerId === playerId));
  }, [playerId]);

  useEffect(() => {
    let cancelled = false;
    load()
      .catch((err: unknown) => {
        if (!cancelled) {
          setToast({ kind: "error", text: err instanceof Error ? err.message : "load failed" });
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

  const openPromise = useMemo(
    () => promises.find((row) => row.status === "open") ?? null,
    [promises],
  );

  const runAction = async () => {
    if (!pending || !detail) return;
    const kind = pending;
    setPending(null);
    setBusy(true);
    try {
      if (kind === "promote") {
        await api.academy.promote(detail.id);
        setToast({ kind: "success", text: t("promoted", { name: detail.name }) });
      } else {
        await api.academy.release(detail.id);
        setToast({ kind: "success", text: t("released", { name: detail.name }) });
      }
      window.location.href = "/" + locale + "/academy/squad";
    } catch (err) {
      setToast({ kind: "error", text: err instanceof Error ? err.message : "action failed" });
    } finally {
      setBusy(false);
    }
  };

  const observe = async (kind: "physical" | "review") => {
    if (!detail) return;
    setBusy(true);
    try {
      const result = await api.academy.observe(detail.id, kind);
      setDetail(result);
      setObservationPoints(result.observationPoints);
      setToast({
        kind: "success",
        text: kind === "physical" ? t("player.observedPhysical") : t("player.observedReview"),
      });
    } catch (err) {
      setToast({ kind: "error", text: err instanceof Error ? err.message : "observe failed" });
    } finally {
      setBusy(false);
    }
  };

  const makePromise = async (type: "appearances" | "promotion") => {
    if (!detail) return;
    setBusy(true);
    try {
      const created = await api.academy.createPromise(detail.id, type, 10);
      setPromises((prev) => [created, ...prev.filter((row) => row.id !== created.id)]);
      setToast({ kind: "success", text: t("promise.created") });
    } catch (err) {
      setToast({ kind: "error", text: err instanceof Error ? err.message : "promise failed" });
    } finally {
      setBusy(false);
    }
  };

  const cancelPromise = async () => {
    if (!openPromise) return;
    setBusy(true);
    try {
      await api.academy.cancelPromise(openPromise.id);
      setPromises((prev) =>
        prev.map((row) =>
          row.id === openPromise.id ? { ...row, status: "cancelled" as const } : row,
        ),
      );
      setToast({ kind: "success", text: t("promise.cancelledToast") });
    } catch (err) {
      setToast({ kind: "error", text: err instanceof Error ? err.message : "promise failed" });
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-[1120px] px-6 py-6 sm:px-8">
        <div className="h-4 w-24 animate-pulse rounded bg-white/5" />
        <div className="mt-6 h-28 animate-pulse rounded-2xl bg-white/5" />
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="mx-auto max-w-3xl px-6 py-10 sm:px-8">
        <p className="font-headline text-sm text-muted">{t("emptyRoster")}</p>
        <Link
          href={"/" + locale + "/academy/squad"}
          className="mt-4 inline-block font-label text-[10px] uppercase tracking-wider text-primary"
        >
          {t("player.back")}
        </Link>
      </div>
    );
  }

  const initials = detail.name
    .split(" ")
    .map((part) => part.charAt(0))
    .slice(0, 2)
    .join("")
    .toUpperCase();

  return (
    <div className="mx-auto flex w-full max-w-[1120px] flex-col gap-5 p-4 md:p-6">
      <Link
        href={"/" + locale + "/academy/squad"}
        className="flex w-fit items-center gap-1 font-label text-[10px] uppercase tracking-wider text-faint transition-colors hover:text-primary"
      >
        <AppIcon name="arrow_back" className="text-sm" />
        {t("player.back")}
      </Link>

      <header className="flex flex-wrap items-center gap-4 rounded-2xl border border-white/5 bg-surface-container/40 p-5">
        <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-primary/20 bg-primary/10 font-headline text-xl font-black text-primary">
          {initials}
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate font-headline text-2xl font-black text-frost">{detail.name}</div>
          <div className="mt-1 flex flex-wrap items-center gap-2 font-label text-[10px] uppercase tracking-wider text-faint">
            <span className="rounded border border-white/10 px-1.5 py-0.5 text-muted">
              {detail.position ?? "—"}
            </span>
            <span>{tCommon("ageFormat", { y: detail.age, d: detail.ageDays })}</span>
            <span className="text-white/10">·</span>
            <AwarenessPips awareness={detail.awareness} total={detail.isGoalkeeper ? 9 : 10} />
            <span>{t("player.awareness")}</span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => setPending("promote")}
            className="rounded-lg bg-primary px-3 py-1.5 font-label text-[10px] font-bold uppercase tracking-wider text-on-primary disabled:opacity-40"
          >
            {t("actions.promote")}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => setPending("release")}
            className="rounded-lg border border-white/10 px-3 py-1.5 font-label text-[10px] font-bold uppercase tracking-wider text-faint transition-colors hover:border-red-400/40 hover:text-red-300"
          >
            {t("actions.release")}
          </button>
        </div>
      </header>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <StatTile
          label={t("awarenessLabel")}
          value={detail.awareness + "/" + (detail.isGoalkeeper ? 9 : 10)}
        />
        <StatTile
          label={t("player.potential")}
          value={
            detail.potentialTier
              ? t(`potentialTiers.${detail.potentialTier}`)
              : t("player.unknown")
          }
        />
        <StatTile label={t("slot")} value={detail.slotIndex === null ? "—" : detail.slotIndex + 1} />
      </div>

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <section className="rounded-2xl border border-white/5 bg-surface-container/40 p-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="font-headline text-sm font-black uppercase tracking-wider text-frost">
              {t("skills")}
            </h2>
            <FogLegend />
          </div>
          <AcademySkillGrid
            skills={detail.skills}
            isGoalkeeper={detail.isGoalkeeper}
            nameOf={(key) => tSkills(key)}
          />
        </section>

        <div className="space-y-4">
          <section className="rounded-2xl border border-white/5 bg-surface-container/40 p-4">
            <h3 className="font-headline text-xs font-black uppercase tracking-wider text-frost">
              {t("player.observeTitle")}
            </h3>
            <p className="mt-1 font-label text-[10px] uppercase tracking-wider text-faint">
              {t("player.observePoints", { points: observationPoints })}
            </p>
            <p className="mt-2 font-headline text-[11px] leading-relaxed text-muted">
              {t("player.observeHint")}
            </p>
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                disabled={busy || observationPoints < 1}
                onClick={() => observe("physical")}
                className="flex-1 rounded-lg border border-white/10 px-2 py-2 font-label text-[10px] font-bold uppercase tracking-wider text-frost transition-colors hover:border-primary/40 hover:text-primary disabled:opacity-30"
              >
                {t("player.observePhysical")}
                <span className="ml-1 text-faint">{t("player.observeCost", { cost: 1 })}</span>
              </button>
              <button
                type="button"
                disabled={busy || observationPoints < 2 || detail.potentialKnown}
                onClick={() => observe("review")}
                className="flex-1 rounded-lg border border-white/10 px-2 py-2 font-label text-[10px] font-bold uppercase tracking-wider text-frost transition-colors hover:border-primary/40 hover:text-primary disabled:opacity-30"
              >
                {t("player.observeReview")}
                <span className="ml-1 text-faint">{t("player.observeCost", { cost: 2 })}</span>
              </button>
            </div>
          </section>

          <section className="rounded-2xl border border-white/5 bg-surface-container/40 p-4">
            <h3 className="font-headline text-xs font-black uppercase tracking-wider text-frost">
              {t("promise.title")}
            </h3>
            {openPromise ? (
              <div className="mt-2 space-y-2">
                <div className="font-headline text-[11px] text-muted">
                  {openPromise.type === "promotion"
                    ? t("promise.typePromotion")
                    : t("promise.progress", {
                        progress: openPromise.progress,
                        target: openPromise.target,
                      })}
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-white/5">
                  <div className="h-full rounded-full bg-primary" style={{ width: openPromise.percent + "%" }} />
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={cancelPromise}
                  className="font-label text-[10px] uppercase tracking-wider text-faint underline-offset-2 hover:text-red-300 hover:underline"
                >
                  {t("promise.cancel")}
                </button>
              </div>
            ) : (
              <div className="mt-2 flex flex-col gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => makePromise("appearances")}
                  className="rounded-lg border border-white/10 px-2 py-1.5 text-left font-label text-[10px] uppercase tracking-wider text-muted transition-colors hover:border-primary/40 hover:text-primary disabled:opacity-40"
                >
                  {t("promise.makeApps", { target: 10 })}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => makePromise("promotion")}
                  className="rounded-lg border border-white/10 px-2 py-1.5 text-left font-label text-[10px] uppercase tracking-wider text-muted transition-colors hover:border-primary/40 hover:text-primary disabled:opacity-40"
                >
                  {t("promise.makePromotion")}
                </button>
              </div>
            )}
          </section>

          <section className="rounded-2xl border border-white/5 bg-surface-container/40 p-4">
            <h3 className="font-headline text-xs font-black uppercase tracking-wider text-frost">
              {t("player.history")}
            </h3>
            {detail.history.length === 0 ? (
              <p className="mt-2 font-headline text-[11px] text-faint">{t("player.noHistory")}</p>
            ) : (
              <ul className="mt-2 space-y-2">
                {detail.history.map((row) => (
                  <li
                    key={row.season + "-" + row.week}
                    className="flex items-center justify-between gap-2 font-label text-[10px] uppercase tracking-wider text-faint"
                  >
                    <span className="text-muted">
                      S{row.season} W{row.week} · {row.skillKey ? tSkills(row.skillKey) : t("never")}
                    </span>
                    <span className="tabular-nums text-frost">
                      +{row.tp.toFixed(1)} {t("player.tp")}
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
            ? t("promoteConfirm", { name: detail.name })
            : t("releaseConfirm", { name: detail.name })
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
