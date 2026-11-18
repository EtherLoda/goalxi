"use client";

import { AppIcon } from "@/components/icons/AppIcon";
import { api } from "@/lib/api";
import { useTranslations } from "next-intl";
import { useState } from "react";

/** The founding screen. It used to live on the academy dashboard; with the
 *  dashboard gone, every academy page renders this card until the manager
 *  presses the button, so `/academy/squad` (the landing route) is never a
 *  dead end. */
export function AcademyFoundPanel({ onFounded }: { onFounded: () => void | Promise<void> }) {
  const t = useTranslations("youth.academy");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const found = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.academy.found();
      await onFounded();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("found.cta"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-[1120px] flex-col gap-gutter p-4 md:p-6">
      <div className="rounded-2xl border border-white/5 bg-surface-container/40 p-8 text-center sm:p-12">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-primary/20 bg-primary/10 text-primary">
          <AppIcon name="school" className="text-2xl" />
        </div>
        <h1 className="mt-4 font-headline text-2xl font-black text-frost">{t("found.title")}</h1>
        <p className="mx-auto mt-2 max-w-xl font-headline text-[12px] leading-relaxed text-muted">
          {t("found.desc")}
        </p>
        <button
          type="button"
          disabled={busy}
          onClick={found}
          className="mt-6 rounded-lg bg-primary px-5 py-2.5 font-label text-[11px] font-bold uppercase tracking-wider text-on-primary disabled:opacity-40"
        >
          {busy ? t("found.working") : t("found.cta")}
        </button>
        <p className="mt-3 font-label text-[9px] uppercase tracking-wider text-faint">{t("found.hint")}</p>
        {error ? <p className="mt-3 text-xs text-red-300">{error}</p> : null}
      </div>
    </div>
  );
}
