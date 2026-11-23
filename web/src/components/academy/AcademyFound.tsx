"use client";

import { AppIcon } from "@/components/icons/AppIcon";
import { api } from "@/lib/api";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { ACADEMY_NAME_MAX, notifyAcademyChanged } from "@/components/academy/AcademyUi";

/** The founding screen. It used to live on the academy dashboard; with the
 *  dashboard gone, every academy page renders this card until the manager
 *  presses the button, so `/academy/squad` (the landing route) is never a
 *  dead end. */
export function AcademyFoundPanel({ onFounded }: { onFounded: () => void | Promise<void> }) {
  const t = useTranslations("youth.academy");
  const { team } = useAuth();
  const [name, setName] = useState(
    team?.name ? (team.name + " " + t("found.defaultSuffix")).slice(0, ACADEMY_NAME_MAX) : "",
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const found = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.academy.found(name.trim());
      notifyAcademyChanged();
      await onFounded();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("found.cta"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-[1120px] flex-col gap-gutter p-4 md:p-6">
      <div className="glass-panel rounded-2xl p-8 text-center sm:p-12">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-primary/20 bg-primary/10 text-primary">
          <AppIcon name="school" className="text-2xl" />
        </div>
        <h1 className="mt-4 font-headline text-2xl font-black text-on-surface">{t("found.title")}</h1>
        <p className="mx-auto mt-2 max-w-xl font-headline text-[12px] leading-relaxed text-on-surface-variant">
          {t("found.desc")}
        </p>
        <div className="mx-auto mt-6 w-full max-w-[280px] text-left">
          <label className="font-label text-kicker uppercase tracking-[0.12em] text-outline" htmlFor="academy-name">
            {t("found.nameLabel")}
          </label>
          <input
            id="academy-name"
            value={name}
            maxLength={ACADEMY_NAME_MAX}
            autoFocus
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && name.trim() && !busy) found();
            }}
            placeholder={t("found.namePlaceholder")}
            className="mt-1.5 w-full rounded-lg border border-outline-variant/30 bg-surface px-3 py-2 font-headline text-body text-on-surface placeholder:text-outline focus:border-primary/50 focus:outline-none"
          />
          <div className="mt-1 text-right font-label text-kicker tabular-nums text-outline">{name.trim().length}/{ACADEMY_NAME_MAX}</div>
        </div>
        <button
          type="button"
          disabled={busy || !name.trim()}
          onClick={found}
          className="mt-4 rounded-lg bg-primary px-5 py-2.5 font-label text-[11px] font-bold uppercase tracking-wider text-on-primary disabled:opacity-40"
        >
          {busy ? t("found.working") : t("found.cta")}
        </button>
        <p className="mt-3 font-label text-[9px] uppercase tracking-wider text-outline">{t("found.hint")}</p>
        {error ? <p className="mt-3 text-xs text-error">{error}</p> : null}
      </div>
    </div>
  );
}
