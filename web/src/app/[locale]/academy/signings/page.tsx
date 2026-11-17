"use client";

import { AppIcon } from "@/components/icons/AppIcon";
import Link from "next/link";
import React, { useCallback, useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { api, type AcademyOffer, type AcademyOffersState } from "@/lib/api";
import { PageHeader, ScaledBar, Toast } from "@/components/academy/AcademyUi";

export default function AcademySigningsPage() {
  const t = useTranslations("youth.academy");
  const tSkills = useTranslations("squad.skills");
  const locale = useLocale();

  const [state, setState] = useState<AcademyOffersState | null>(null);
  const [intakeBoom, setIntakeBoom] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  const load = useCallback(async () => {
    const [next, overview] = await Promise.all([
      api.academy.offers(),
      api.academy.overview(),
    ]);
    setState(next);
    setIntakeBoom(overview.academy?.intakeBoom ?? false);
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

  const run = async (fn: () => Promise<AcademyOffersState>, ok: string) => {
    setBusy(true);
    try {
      const next = await fn();
      setState(next);
      setToast({ kind: "success", text: ok });
    } catch (err) {
      setToast({ kind: "error", text: err instanceof Error ? err.message : "request failed" });
    } finally {
      setBusy(false);
    }
  };

  const drawsLeft = state?.drawsLeft ?? 0;
  const offers = state?.offers ?? [];

  return (
    <div className="space-y-6 px-8 py-6">
      <PageHeader
        kicker="YOUTH ACADEMY"
        title={t("offers.title")}
        subtitle={t("offers.subtitle")}
        right={
          <div className="flex items-center gap-3">
            <div className="rounded-xl border border-white/5 bg-surface-container/60 px-4 py-2 text-center">
              <div className="font-label text-[10px] font-black uppercase tracking-[0.2em] text-faint">
                {t("offers.draw")}
              </div>
              <div className="font-headline text-sm font-black tabular-nums text-frost">
                {drawsLeft} / 3
              </div>
            </div>
            <button
              type="button"
              disabled={busy || drawsLeft <= 0}
              onClick={() => run(() => api.academy.drawOffer(), t("offers.draw"))}
              className="rounded-lg border border-primary/30 bg-primary/10 px-4 py-2.5 font-label text-[10px] font-bold uppercase tracking-wider text-primary transition-colors hover:bg-primary/20 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {t("offers.draw")}
            </button>
          </div>
        }
      />

      {intakeBoom ? (
        <div className="flex items-start gap-3 rounded-2xl border border-primary/30 bg-primary/10 px-5 py-4">
          <AppIcon name="auto_awesome" className="mt-0.5 text-base text-primary" />
          <div>
            <p className="font-headline text-sm font-black text-frost">{t("intakeBoom")}</p>
            <p className="mt-1 font-headline text-[11px] leading-relaxed text-primary/80">
              {t("intakeBoomHint")}
            </p>
          </div>
        </div>
      ) : null}

      {loading ? (
        <div className="rounded-2xl border border-white/5 bg-surface-container/40 px-5 py-16 text-center font-headline text-sm text-muted">
          Loading…
        </div>
      ) : offers.length === 0 ? (
        <div className="rounded-2xl border border-white/5 bg-surface-container/40 px-5 py-16 text-center">
          <AppIcon name="handshake" className="text-3xl text-faint" />
          <p className="mt-3 font-headline text-sm text-frost">{t("offers.noOffers")}</p>
          <p className="mt-1 font-headline text-xs text-faint">{t("offers.noOffersHint")}</p>
          <Link
            href={"/" + locale + "/academy"}
            className="mt-5 inline-block rounded-lg border border-white/10 px-3 py-1.5 font-label text-[10px] font-bold uppercase tracking-wider text-muted transition-colors hover:border-white/25 hover:text-frost"
          >
            {t("offers.goRoster")}
          </Link>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {offers.map((offer) => (
            <OfferCard
              key={offer.id}
              offer={offer}
              busy={busy}
              labels={{
                position: t("offers.position"),
                potential: t("offers.potential"),
                unknown: t("offers.unknown"),
                expires: t("offers.expires"),
                sign: t("offers.sign"),
                decline: t("offers.decline"),
              }}
              skillName={(key) => tSkills(key)}
              onSign={() => run(() => api.academy.signOffer(offer.id), t("offers.signed", { name: offer.name }))}
              onDecline={() => run(() => api.academy.declineOffer(offer.id), t("offers.declined"))}
            />
          ))}
        </div>
      )}

      {toast ? <Toast kind={toast.kind} text={toast.text} /> : null}
    </div>
  );
}

function OfferCard({
  offer,
  busy,
  labels,
  skillName,
  onSign,
  onDecline,
}: {
  offer: AcademyOffer;
  busy: boolean;
  labels: {
    position: string;
    potential: string;
    unknown: string;
    expires: string;
    sign: string;
    decline: string;
  };
  skillName: (key: string) => string;
  onSign: () => void;
  onDecline: () => void;
}) {
  const initials = offer.name
    .split(" ")
    .map((part) => part.charAt(0))
    .slice(0, 2)
    .join("");
  return (
    <article className="flex flex-col rounded-2xl border border-white/5 bg-surface-container/40 p-5">
      <header className="flex items-start gap-3">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.03] font-headline text-sm font-black text-primary">
          {initials}
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-headline text-sm font-black text-frost">{offer.name}</h3>
          <div className="mt-0.5 flex items-center gap-2 font-label text-[10px] uppercase tracking-wider text-faint">
            <span>{offer.position ?? "—"}</span>
            <span className="text-white/10">·</span>
            <span>{offer.age}</span>
            <span className="text-white/10">·</span>
            <span className="text-primary/70">{offer.potentialTier ?? labels.unknown}</span>
          </div>
        </div>
      </header>

      <div className="mt-4 space-y-1.5">
        {offer.skills.map((skill) => {
          const exact = skill.awareness >= 3 && skill.value !== null;
          return (
            <div key={skill.key}>
              <div className="flex items-baseline justify-between gap-2">
                <span className="truncate font-label text-[10px] uppercase tracking-wider text-muted">
                  {skillName(skill.key)}
                </span>
                <span className="font-headline text-[11px] font-bold tabular-nums text-frost">
                  {exact ? skill.value : skill.min + "–" + skill.max}
                </span>
              </div>
              <div className="mt-1">
                <ScaledBar
                  min={skill.min}
                  max={skill.max}
                  value={skill.value}
                  fogged={!exact && skill.awareness < 1}
                  exact={exact}
                />
              </div>
            </div>
          );
        })}
      </div>

      <div className="mt-4 border-t border-white/5 pt-3">
        <div className="font-label text-[9px] uppercase tracking-wider text-faint">{labels.expires}</div>
        <div className="mt-3 flex items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onSign}
            className="flex-1 rounded-lg border border-primary/40 bg-primary/15 px-3 py-2 font-label text-[10px] font-bold uppercase tracking-wider text-primary transition-colors hover:bg-primary/25 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {labels.sign}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onDecline}
            className="rounded-lg border border-white/10 px-3 py-2 font-label text-[10px] font-bold uppercase tracking-wider text-muted transition-colors hover:border-white/25 hover:text-frost disabled:cursor-not-allowed disabled:opacity-50"
          >
            {labels.decline}
          </button>
        </div>
      </div>
    </article>
  );
}