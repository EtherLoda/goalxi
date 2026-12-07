"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { AppIcon } from "@/components/icons/AppIcon";
import { OwnTeamOnlyNotice, useOwnTeamAccess } from "@/components/OwnTeamOnlyNotice";
import { useAuth } from "@/contexts/AuthContext";
import { api, type AcademyOverview, type TeamSummary } from "@/lib/api";
import { AcademyFoundPanel } from "@/components/academy/AcademyFound";
import { AcademyProfileSection } from "@/components/academy/AcademyProfileSection";
import {
  ACADEMY_NAME_MAX,
  AcademyLoading,
  notifyAcademyChanged,
  Toast,
} from "@/components/academy/AcademyUi";
import { GlassPanel } from "@/components/ui/GlassPanel";
import { KickerLabel } from "@/components/ui/KickerLabel";

function OverviewPage() {
  return (
    <Suspense fallback={<AcademyLoading />}>
      <OverviewInner />
    </Suspense>
  );
}

/**
 * Youth Academy Overview — mirrors the Senior Club Overview aesthetic.
 * Shows the academy's identity card (senior club, manager, star rating, and
 * owner-only weekly observation points).
 */
function OverviewInner() {
  const t = useTranslations("youth.academy");
  const locale = useLocale();
  const { isOwnTeam } = useOwnTeamAccess();
  const { user, team } = useAuth();

  const [overview, setOverview] = useState<AcademyOverview | null>(null);
  const [teamSummary, setTeamSummary] = useState<TeamSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [closeOpen, setCloseOpen] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [toast, setToast] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  const ownTeamId = team?.id ?? null;

  const refresh = useCallback(async () => {
    const [ov, summary] = await Promise.all([
      api.academy.overview(),
      ownTeamId ? api.teams.getSummary(ownTeamId).catch(() => null) : Promise.resolve(null),
    ]);
    setOverview(ov);
    setTeamSummary(summary);
  }, [ownTeamId]);

  useEffect(() => {
    if (!isOwnTeam) return;
    let cancelled = false;
    Promise.all([
      api.academy.overview(),
      ownTeamId ? api.teams.getSummary(ownTeamId).catch(() => null) : Promise.resolve(null),
    ])
      .then(([ov, summary]) => {
        if (cancelled) return;
        setOverview(ov);
        setTeamSummary(summary);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : t("errors.load"));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOwnTeam, ownTeamId, t]);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(id);
  }, [toast]);

  const closeAcademy = async () => {
    await api.academy.close();
    notifyAcademyChanged();
    setCloseOpen(false);
    setToast({ kind: "success", text: t("close.done") });
    await refresh();
  };

  const renameAcademy = async (name: string) => {
    const result = await api.academy.rename(name);
    setOverview((prev) =>
      prev && prev.academy ? { ...prev, academy: { ...prev.academy, name: result.name } } : prev,
    );
    setRenameOpen(false);
    setToast({ kind: "success", text: t("rename.done") });
  };

  const academy = overview?.academy ?? null;
  const counts = overview?.counts;

  if (!isOwnTeam) {
    return <OwnTeamOnlyNotice message={t("ownTeamOnly")} />;
  }
  if (loading) return <OverviewSkeleton />;
  if (!academy)
    return (
      <>
        <AcademyFoundPanel onFounded={refresh} />
        {toast ? <Toast kind={toast.kind} text={toast.text} /> : null}
      </>
    );

  const seniorTeam =
    teamSummary
      ? {
          id: teamSummary.id,
          name: teamSummary.name,
          logoUrl: teamSummary.logoUrl,
          country: teamSummary.country,
          province: teamSummary.province,
          jerseyColorPrimary: teamSummary.jerseyColorPrimary,
          jerseyColorSecondary: teamSummary.jerseyColorSecondary,
          jerseyColorTertiary: teamSummary.jerseyColorTertiary,
        }
      : team
        ? {
            id: team.id,
            name: team.name,
            logoUrl: team.logoUrl,
            country: team.country,
            province: null,
            jerseyColorPrimary: team.jerseyColorPrimary,
            jerseyColorSecondary: team.jerseyColorSecondary,
            jerseyColorTertiary: team.jerseyColorTertiary,
          }
        : null;

  const managerId = teamSummary?.manager?.id ?? user?.id ?? null;
  const managerName = teamSummary?.manager?.name ?? user?.nickname ?? user?.username ?? null;

  return (
    <div className="mx-auto w-full max-w-[720px] space-y-6 p-4 md:p-6 lg:p-8">
      <AcademyProfileSection
        locale={locale}
        academy={{
          id: academy.id,
          name: academy.name,
          rating: academy.rating,
          foundedAt: academy.foundedAt,
        }}
        seniorTeam={seniorTeam}
        manager={managerId && managerName ? { id: managerId, name: managerName } : null}
        observation={{
          points: academy.observationPoints,
          max: academy.observationMax,
        }}
        ratingProgress={{
          points: academy.ratingPoints,
          floor: academy.ratingFloor,
          next: academy.ratingNext,
          max: 600,
        }}
      />

      {/* Season-end window (rename / close academy) */}
      {overview?.lastWeek ? (
        <GlassPanel className="border border-signal-amber/15 sm:p-6">
          <div className="mb-3 flex items-center gap-2">
            <AppIcon name="schedule" className="text-base text-signal-amber" />
            <KickerLabel className="text-signal-amber/90">{t("seasonEnd.title")}</KickerLabel>
          </div>
          <p className="mb-4 text-label leading-relaxed text-on-surface-variant">{t("seasonEnd.hint")}</p>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.05] bg-surface-container/60 px-4 py-3">
              <div className="min-w-0">
                <div className="font-headline text-body font-bold text-on-surface">{t("rename.title")}</div>
                <div className="truncate text-[11px] text-outline">{academy.name}</div>
              </div>
              <button
                type="button"
                onClick={() => setRenameOpen(true)}
                className="shrink-0 rounded-lg border border-white/10 px-3 py-1.5 font-label text-[10px] font-bold uppercase tracking-wider text-on-surface-variant transition-colors hover:border-primary/40 hover:text-primary"
              >
                {t("seasonEnd.renameCta")}
              </button>
            </div>
            <div className="flex items-center justify-between gap-3 rounded-xl border border-error/15 bg-error/[0.03] px-4 py-3">
              <div className="min-w-0">
                <div className="font-headline text-body font-bold text-error">{t("close.cta")}</div>
                <div className="text-[11px] text-outline">{t("close.zoneHint")}</div>
              </div>
              <button
                type="button"
                onClick={() => setCloseOpen(true)}
                className="shrink-0 rounded-lg border border-error/30 px-3 py-1.5 font-label text-[10px] font-bold uppercase tracking-wider text-error transition-colors hover:bg-error/10"
              >
                {t("close.cta")}
              </button>
            </div>
          </div>
        </GlassPanel>
      ) : null}

      <RenameAcademyDialog
        open={renameOpen}
        current={academy.name}
        onCancel={() => setRenameOpen(false)}
        onConfirm={renameAcademy}
      />

      <CloseAcademyDialog
        open={closeOpen}
        rosterCount={counts?.total ?? 0}
        onCancel={() => setCloseOpen(false)}
        onConfirm={closeAcademy}
      />

      {toast ? <Toast kind={toast.kind} text={toast.text} /> : error ? <Toast kind="error" text={error} /> : null}
    </div>
  );
}

function RenameAcademyDialog({
  open,
  current,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  current: string;
  onCancel: () => void;
  onConfirm: (name: string) => Promise<void>;
}) {
  const t = useTranslations("youth.academy");
  const [draft, setDraft] = useState(current);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setDraft(current);
    setError(null);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, current, onCancel]);

  if (!open) return null;
  const trimmed = draft.trim();
  const unchanged = trimmed === current.trim();

  const save = async () => {
    if (!trimmed || unchanged) return;
    setBusy(true);
    setError(null);
    try {
      await onConfirm(trimmed);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("rename.failed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4 backdrop-blur-sm"
      onClick={() => !busy && onCancel()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="rename-academy-title"
        onClick={(event) => event.stopPropagation()}
        className="w-full max-w-sm overflow-hidden rounded-2xl border border-white/10 bg-surface-container-high shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-white/5 p-5">
          <div>
            <h2 id="rename-academy-title" className="font-headline text-lg font-black text-on-surface">
              {t("rename.title")}
            </h2>
            <p className="mt-1 text-label text-on-surface-variant">{t("seasonEnd.renameHint")}</p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            aria-label={t("cancel")}
            className="rounded-lg p-1 text-on-surface-variant transition-colors hover:text-on-surface"
          >
            <AppIcon name="close" className="text-base" />
          </button>
        </div>
        <div className="p-5">
          <input
            value={draft}
            maxLength={ACADEMY_NAME_MAX}
            autoFocus
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") void save();
            }}
            placeholder={t("rename.placeholder")}
            className="w-full rounded-lg border border-outline-variant/30 bg-surface px-3 py-2 font-headline text-body text-on-surface placeholder:text-outline focus:border-primary/50 focus:outline-none"
          />
          <div className="mt-1 text-right font-label text-kicker tabular-nums text-outline">
            {trimmed.length}/{ACADEMY_NAME_MAX}
          </div>
          {error ? <p className="mt-2 text-[12px] text-error">{error}</p> : null}
        </div>
        <div className="flex justify-end gap-2 border-t border-white/5 px-5 py-4">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="rounded-lg border border-white/10 px-4 py-2 font-label text-[11px] font-bold uppercase tracking-wider text-on-surface-variant transition-colors hover:text-on-surface"
          >
            {t("rename.cancel")}
          </button>
          <button
            type="button"
            disabled={busy || !trimmed || unchanged}
            onClick={save}
            className="rounded-lg bg-primary px-4 py-2 font-label text-[11px] font-bold uppercase tracking-wider text-on-primary transition-opacity hover:opacity-90 disabled:opacity-40"
          >
            {t("rename.save")}
          </button>
        </div>
      </div>
    </div>
  );
}

function CloseAcademyDialog({
  open,
  rosterCount,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  rosterCount: number;
  onCancel: () => void;
  onConfirm: () => Promise<void>;
}) {
  const t = useTranslations("youth.academy");
  const [ack, setAck] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setAck(false);
      setError(null);
      return;
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, busy, onCancel]);

  if (!open) return null;

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("close.failed"));
    } finally {
      setBusy(false);
    }
  };

  const items = [
    { icon: "groups" as const, text: t("close.itemRoster", { count: rosterCount }) },
    { icon: "person" as const, text: t("close.itemStaff") },
    { icon: "calendar_month" as const, text: t("close.itemFixtures") },
    { icon: "close" as const, text: t("close.itemPromises") },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4 backdrop-blur-sm"
      onClick={() => !busy && onCancel()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="close-academy-title"
        onClick={(event) => event.stopPropagation()}
        className="w-full max-w-md overflow-hidden rounded-2xl border border-error/20 bg-surface-container-high shadow-2xl"
      >
        <div className="flex items-start gap-3 border-b border-white/5 p-5">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-error/10 text-error">
            <AppIcon name="error" className="text-xl" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="close-academy-title" className="font-headline text-lg font-black text-on-surface">
              {t("close.title")}
            </h2>
            <p className="mt-1 text-label text-on-surface-variant">{t("close.body")}</p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            aria-label={t("cancel")}
            className="rounded-lg p-1 text-on-surface-variant transition-colors hover:text-on-surface"
          >
            <AppIcon name="close" className="text-base" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          <ul className="space-y-1.5">
            {items.map((item) => (
              <li
                key={item.text}
                className="flex items-center gap-2.5 rounded-lg border-l-2 border-l-error/60 bg-surface-container/60 px-3 py-2 text-[12px] text-on-surface"
              >
                <AppIcon name={item.icon} className="shrink-0 text-[15px] text-error/80" />
                {item.text}
              </li>
            ))}
          </ul>
          <p className="text-[11px] leading-relaxed text-outline">{t("close.keep")}</p>

          <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-white/10 px-3 py-2.5 transition-colors hover:border-error/30">
            <input
              type="checkbox"
              checked={ack}
              onChange={(event) => setAck(event.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0 accent-red-500"
            />
            <span className="text-[12px] text-on-surface">{t("close.ack")}</span>
          </label>

          {error ? <p className="text-[12px] text-error">{error}</p> : null}
        </div>

        <div className="flex justify-end gap-2 border-t border-white/5 px-5 py-4">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="rounded-lg border border-white/10 px-4 py-2 font-label text-[11px] font-bold uppercase tracking-wider text-on-surface-variant transition-colors hover:text-on-surface"
          >
            {t("cancel")}
          </button>
          <button
            type="button"
            disabled={!ack || busy}
            onClick={confirm}
            className="rounded-lg bg-error px-4 py-2 font-label text-[11px] font-bold uppercase tracking-wider text-on-error transition-opacity hover:opacity-90 disabled:opacity-40"
          >
            {busy ? t("close.working") : t("close.confirm")}
          </button>
        </div>
      </div>
    </div>
  );
}

function OverviewSkeleton() {
  return (
    <div className="mx-auto w-full max-w-[720px] space-y-6 p-4 md:p-6 lg:p-8">
      <GlassPanel className="animate-pulse">
        <div className="flex items-center gap-5">
          <div className="h-24 w-24 rounded-2xl bg-white/[0.05]" />
          <div className="flex-1 space-y-3">
            <div className="h-7 w-48 rounded bg-white/[0.06]" />
            <div className="h-4 w-64 rounded bg-white/[0.04]" />
          </div>
        </div>
      </GlassPanel>
      <GlassPanel className="animate-pulse">
        <div className="h-3.5 w-24 rounded bg-white/[0.05]" />
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-20 rounded-xl bg-white/[0.04]" />
          ))}
        </div>
      </GlassPanel>
    </div>
  );
}

export default OverviewPage;
