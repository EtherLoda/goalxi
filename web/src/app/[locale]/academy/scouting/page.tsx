"use client";

import { AppIcon } from "@/components/icons/AppIcon";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { api, type AcademyOffer, type AcademyScoutingState } from "@/lib/api";
import { AcademyFoundPanel } from "@/components/academy/AcademyFound";
import { PageHeader, Toast } from "@/components/academy/AcademyUi";
import { AcademySkillGrid, FogLegend } from "@/components/academy/AcademyFog";

function CandidateCard({
  offer,
  busy,
  onSign,
  onDiscard,
}: {
  offer: AcademyOffer;
  busy: boolean;
  onSign: () => void;
  onDiscard: () => void;
}) {
  const t = useTranslations("youth.academy");
  const tSkills = useTranslations("squad.skills");
  const initials = offer.name
    .split(" ")
    .map((part) => part.charAt(0))
    .slice(0, 2)
    .join("")
    .toUpperCase();

  return (
    <article className="flex flex-col rounded-2xl border border-white/5 bg-surface-container/40 p-4">
      <header className="flex items-start gap-3">
        <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/10 bg-white/[0.03] font-headline text-sm font-black text-primary">
          {initials}
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate font-headline text-sm font-bold text-frost">{offer.name}</div>
          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-label text-[10px] uppercase tracking-wider text-faint">
            <span className="rounded border border-white/10 px-1.5 py-0.5 text-muted">
              {offer.position ?? "—"}
            </span>
            <span>{offer.age}</span>
            <span className="text-white/10">·</span>
            <span>
              {offer.overallRange.min === offer.overallRange.max
                ? offer.overall
                : offer.overallRange.min + "–" + offer.overallRange.max}
            </span>
          </div>
        </div>
        <span className="rounded border border-white/10 px-1.5 py-0.5 font-label text-[8px] uppercase tracking-wider text-faint">
          {offer.potentialTier ?? t("potentialUnknown")}
        </span>
      </header>

      <div className="mt-3">
        <AcademySkillGrid skills={offer.skills} nameOf={(key) => tSkills(key)} columns={1} />
      </div>

      <div className="mt-4 flex gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={onSign}
          className="flex-1 rounded-lg bg-primary px-3 py-1.5 font-label text-[10px] font-bold uppercase tracking-wider text-on-primary disabled:opacity-40"
        >
          {t("scouting.sign")}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={onDiscard}
          className="rounded-lg border border-white/10 px-3 py-1.5 font-label text-[10px] uppercase tracking-wider text-faint hover:border-red-400/40 hover:text-red-300 disabled:opacity-40"
        >
          {t("scouting.discard")}
        </button>
      </div>
    </article>
  );
}

export default function AcademyScoutingPage() {
  const t = useTranslations("youth.academy");
  const locale = useLocale();
  const [state, setState] = useState<AcademyScoutingState | null>(null);
  const [loading, setLoading] = useState(true);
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
    setState(await api.academy.scouting());
  }, []);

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

  const call = async () => {
    setBusy(true);
    try {
      setState(await api.academy.callScout());
    } catch (err) {
      setToast({ kind: "error", text: err instanceof Error ? err.message : "call failed" });
    } finally {
      setBusy(false);
    }
  };

  const sign = async (offer: AcademyOffer) => {
    setBusy(true);
    try {
      setState(await api.academy.signCandidate(offer.id));
      setToast({ kind: "success", text: t("scouting.signed", { name: offer.name }) });
    } catch (err) {
      setToast({ kind: "error", text: err instanceof Error ? err.message : "sign failed" });
    } finally {
      setBusy(false);
    }
  };

  const discard = async (offer: AcademyOffer) => {
    setBusy(true);
    try {
      setState(await api.academy.discardCandidate(offer.id));
      setToast({ kind: "success", text: t("scouting.discarded") });
    } catch (err) {
      setToast({ kind: "error", text: err instanceof Error ? err.message : "discard failed" });
    } finally {
      setBusy(false);
    }
  };

  const callsLeft = state?.callsLeft ?? 0;
  const canCall = !!state?.scout && callsLeft > 0 && !state.recruitedThisWeek;

  if (!founded) {
    return <AcademyFoundPanel onFounded={load} />;
  }

  return (
    <div className="mx-auto flex w-full max-w-[1120px] flex-col gap-gutter p-4 md:p-6">
      <PageHeader
        kicker="ACADEMY SCOUTING"
        title={t("scouting.title")}
        subtitle={t("scouting.subtitle")}
        right={
          state ? (
            <div className="flex items-center gap-4 text-right">
              <div>
                <div className="font-headline text-title font-black tabular-nums text-frost">
                  {callsLeft}/{state.callsTotal}
                </div>
                <div className="font-label text-[9px] uppercase tracking-[0.12em] text-outline">
                  {t("scouting.callsLeft")}
                </div>
              </div>
              <div>
                <div className="font-headline text-title font-black tabular-nums text-frost">
                  S{state.season}·W{state.week}
                </div>
                <div className="font-label text-[9px] uppercase tracking-[0.12em] text-outline">
                  {t("thisWeek")}
                </div>
              </div>
            </div>
          ) : null
        }
      />

      {state?.boom ? (
        <div className="flex items-center gap-2 rounded-xl border border-amber-400/30 bg-amber-400/10 px-4 py-2.5">
          <AppIcon name="auto_awesome" className="text-sm text-amber-300" />
          <div>
            <div className="font-label text-[10px] font-bold uppercase tracking-wider text-amber-200">
              {t("intakeBoom")}
            </div>
            <div className="font-headline text-[11px] text-amber-100/70">{t("scouting.boomHint")}</div>
          </div>
        </div>
      ) : null}

      {state?.recruitedThisWeek ? (
        <div className="rounded-xl border border-primary/30 bg-primary/10 px-4 py-2.5 font-headline text-[12px] text-primary">
          {t("scouting.recruitedHint")}
        </div>
      ) : null}

      <section className="rounded-2xl border border-white/5 bg-surface-container/40 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/10 bg-white/[0.03]">
              <AppIcon name="visibility" className="text-base text-primary" />
            </div>
            <div>
              <div className="font-headline text-sm font-bold text-frost">
                {state?.scout?.name ?? t("staff.noScout")}
              </div>
              <div className="font-label text-[10px] uppercase tracking-wider text-faint">
                {state?.scout ? t("staff.level", { level: state.scout.level }) : t("scouting.noScoutHint")}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href={"/" + locale + "/academy/staff"}
              className="rounded-lg border border-white/10 px-3 py-1.5 font-label text-[10px] uppercase tracking-wider text-muted hover:border-primary/40 hover:text-primary"
            >
              {t("scouting.staffLink")}
            </Link>
            <button
              type="button"
              disabled={busy || !canCall}
              onClick={call}
              className="rounded-lg bg-primary px-4 py-1.5 font-label text-[10px] font-bold uppercase tracking-wider text-on-primary disabled:opacity-40"
            >
              {t("scouting.call")}
            </button>
          </div>
        </div>
      </section>

      <section>
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="font-label text-[10px] font-black uppercase tracking-[0.18em] text-muted">
            {t("scouting.candidates")}
          </h2>
          <FogLegend />
        </div>
        {loading ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2].map((key) => (
              <div key={key} className="h-64 animate-pulse rounded-2xl bg-white/5" />
            ))}
          </div>
        ) : !state || state.candidates.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-white/10 px-6 py-14 text-center">
            <AppIcon name="search_off" className="text-2xl text-faint" />
            <p className="mt-3 font-headline text-sm text-muted">{t("scouting.empty")}</p>
            <p className="mt-1 font-headline text-[11px] text-faint">{t("scouting.emptyHint")}</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {state.candidates.map((offer) => (
              <CandidateCard
                key={offer.id}
                offer={offer}
                busy={busy}
                onSign={() => sign(offer)}
                onDiscard={() => discard(offer)}
              />
            ))}
          </div>
        )}
      </section>

      {toast ? <Toast kind={toast.kind} text={toast.text} /> : null}
    </div>
  );
}
