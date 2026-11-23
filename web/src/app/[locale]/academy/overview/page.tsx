"use client";

import clsx from "clsx";
import Link from "next/link";
import { Suspense, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { AppIcon, type MaterialIconName } from "@/components/icons/AppIcon";
import { api, type AcademyOverview, type AcademyPlayer } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import { AcademyFoundPanel } from "@/components/academy/AcademyFound";
import { ACADEMY_NAME_MAX, AcademyHeader, AcademyIdChip, AcademyLoading, notifyAcademyChanged, HeaderDivider, HeaderStat, RatingStars, Toast } from "@/components/academy/AcademyUi";
import { GlassPanel } from "@/components/ui/GlassPanel";
import { KickerLabel } from "@/components/ui/KickerLabel";

/** An unpromoted youth leaves the week he turns 19 (D19, revised). A game
 *  year is 77 days, so the last two weeks of his 18th year are the warning
 *  window. */
const AGE_OUT_AGE = 18;
const AGE_OUT_WARN_DAYS = 63;
const MAX_RATING = 5;

type Tone = "primary" | "amber" | "muted";

interface Todo {
  key: string;
  icon: MaterialIconName;
  tone: Tone;
  text: string;
  href?: string;
}


function OverviewPage() {
  return (
    <Suspense fallback={<AcademyLoading />}>
      <OverviewInner />
    </Suspense>
  );
}

function OverviewInner() {
  const t = useTranslations("youth.academy");
  const locale = useLocale();
  const search = useSearchParams();
  const { team } = useAuth();
  const teamIdFromQuery = search.get("team");
  const isOwnTeam = !teamIdFromQuery || teamIdFromQuery === team?.id;

  const [overview, setOverview] = useState<AcademyOverview | null>(null);
  const [players, setPlayers] = useState<AcademyPlayer[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [closeOpen, setCloseOpen] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [toast, setToast] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  const load = useCallback(async () => {
    const ov = await api.academy.overview();
    setOverview(ov);
    setPlayers(ov.academy ? await api.academy.players().catch(() => []) : []);
  }, []);

  useEffect(() => {
    if (!isOwnTeam) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    load()
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : t("errors.load"));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOwnTeam, load]);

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
    await load();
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
  const base = "/" + locale + "/academy";

  const todos = useMemo<Todo[]>(() => {
    if (!overview || !academy || !counts) return [];
    const list: Todo[] = [];
    const used = academy.slots.length;
    if (used < 3) {
      list.push({ key: "slots", icon: "fitness_center", tone: "amber", text: t("overview.todoSlots", { used }), href: base + "/training" });
    }
    if (overview.thisWeek.incoming.length > 0) {
      list.push({
        key: "incoming",
        icon: "mail",
        tone: "amber",
        text: t("overview.todoIncoming", { count: overview.thisWeek.incoming.length }),
        href: base + "/matches",
      });
    }
    if (!overview.thisWeek.played && !overview.thisWeek.request) {
      list.push({ key: "fixture", icon: "calendar_month", tone: "amber", text: t("overview.todoNoFixture"), href: base + "/matches" });
    }
    if (!academy.coach) {
      list.push({ key: "coach", icon: "person", tone: "amber", text: t("overview.todoNoCoach"), href: base + "/staff" });
    }
    const ageOut = players.filter((p) => p.age >= AGE_OUT_AGE && p.ageDays >= AGE_OUT_WARN_DAYS).length;
    if (ageOut > 0) {
      list.push({ key: "ageOut", icon: "schedule", tone: "amber", text: t("overview.todoAgeOut", { count: ageOut }), href: base + "/squad" });
    }
    if (counts.ready > 0) {
      list.push({ key: "ready", icon: "north", tone: "primary", text: t("overview.todoReady", { count: counts.ready }), href: base + "/squad" });
    }
    if (!academy.analyst) {
      list.push({ key: "analyst", icon: "visibility", tone: "muted", text: t("overview.todoNoAnalyst"), href: base + "/staff" });
    }
    if (academy.observationPoints > 0) {
      list.push({
        key: "obs",
        icon: "visibility",
        tone: "muted",
        text: t("overview.todoObservation", { points: academy.observationPoints }),
        href: base + "/squad",
      });
    }
    if (counts.total >= academy.capacity) {
      list.push({
        key: "full",
        icon: "groups",
        tone: "muted",
        text: t("overview.todoFull", { total: counts.total, capacity: academy.capacity }),
        href: base + "/squad",
      });
    }
    if (academy.intakeBoom) {
      list.push({ key: "boom", icon: "auto_awesome", tone: "primary", text: t("overview.todoBoom"), href: base + "/staff" });
    }
    return list;
  }, [overview, academy, counts, players, t, base]);

  if (!isOwnTeam) {
    return (
      <div className="mx-auto max-w-6xl px-6 py-6 sm:px-8">
        <p className="font-headline text-sm text-on-surface-variant">{t("ownTeamOnly")}</p>
      </div>
    );
  }
  if (loading) return <OverviewSkeleton />;
  if (!academy)
    return (
      <>
        <AcademyFoundPanel onFounded={load} />
        {toast ? <Toast kind={toast.kind} text={toast.text} /> : null}
      </>
    );

  const points = academy.ratingPoints;
  const atMax = academy.rating >= MAX_RATING;
  const inStar = atMax ? 100 : Math.max(0, Math.min(100, points - academy.rating * 100));
  const toNext = atMax ? 0 : Math.max(0, (academy.rating + 1) * 100 - points);

  return (
    <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-5 p-4 md:p-6">
      <AcademyHeader
        icon="school"
        title={
          <span className="flex flex-wrap items-center gap-2">
            <span className="truncate">{academy.name}</span>
            <AcademyIdChip id={academy.id} />
          </span>
        }
        kicker={t("overview.week", { season: overview!.season, week: overview!.week })}
      >
        <HeaderStat label={t("capacity")} value={(counts?.total ?? 0) + "/" + academy.capacity} />
        <HeaderDivider />
        <HeaderStat label={t("slots")} value={academy.slots.length + "/3"} tone="text-accent" />
        <HeaderDivider />
        <HeaderStat label={t("trained")} value={counts?.trainedThisWeek ?? 0} />
        <HeaderDivider />
        <HeaderStat label={t("rating")} value={<RatingStars rating={academy.rating} />} />
      </AcademyHeader>

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        {/* To-do list */}
        <GlassPanel>
          <div className="mb-panel flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AppIcon name="check_circle" className="text-[16px] text-primary/80" />
              <KickerLabel>{t("overview.todo")}</KickerLabel>
            </div>
            {todos.length > 0 ? (
              <span className="rounded bg-surface-container-high px-1.5 py-0.5 font-label text-kicker tabular-nums text-on-surface-variant">
                {t("overview.todoCount", { count: todos.length })}
              </span>
            ) : null}
          </div>

          {todos.length === 0 ? (
            <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-outline-variant/25 bg-surface-container-low/40 px-6 py-12 text-center">
              <span className="flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-primary">
                <AppIcon name="check_circle" className="text-xl" />
              </span>
              <p className="font-headline text-sm text-on-surface-variant">{t("overview.todoEmpty")}</p>
            </div>
          ) : (
            <ul className="space-y-tight">
              {todos.map((todo) => (
                <li key={todo.key}>
                  <TodoRow todo={todo} goLabel={t("overview.go")} />
                </li>
              ))}
            </ul>
          )}
        </GlassPanel>

        {/* Academy status */}
        <div className="flex flex-col gap-section">
          <GlassPanel className="relative overflow-hidden">
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-br from-primary/8 via-transparent to-transparent" />
            <div className="relative mb-panel flex items-center gap-2">
              <AppIcon name="trending_up" className="text-[16px] text-primary/80" />
              <KickerLabel>{t("overview.status")}</KickerLabel>
            </div>

            <div className="rounded-xl bg-surface-container/60 p-tight">
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-label text-kicker uppercase tracking-[0.12em] text-outline">
                  {t("overview.ratingProgress")}
                </span>
                <span className="font-label text-kicker tabular-nums text-on-surface-variant">
                  {atMax ? t("overview.ratingMax") : t("overview.ratingNext", { points: toNext, next: academy.rating + 1 })}
                </span>
              </div>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/5">
                <div
                  className="h-full rounded-full bg-primary transition-[width] duration-500"
                  style={{ width: Math.max(4, inStar) + "%" }}
                />
              </div>
            </div>

            <dl className="mt-panel divide-y divide-white/5">
              <StatusRow label={t("overview.roster")} value={(counts?.total ?? 0) + " / " + academy.capacity} />
              <StatusRow
                label={t("overview.observation")}
                value={
                  <span className="inline-flex items-center gap-1">
                    {Array.from({ length: academy.observationMax || 1 }).map((_, i) => (
                      <span
                        key={i}
                        className={clsx("h-2 w-2 rounded-full", i < academy.observationPoints ? "bg-primary" : "bg-white/10")}
                      />
                    ))}
                  </span>
                }
              />
              <StatusRow
                label={t("overview.coach")}
                value={academy.coach ? academy.coach.name + " · " + t("levelShort", { level: academy.coach.level }) : t("overview.none")}
                muted={!academy.coach}
                href={base + "/staff"}
              />
              <StatusRow
                label={t("overview.analyst")}
                value={academy.analyst ? academy.analyst.name + " · " + t("levelShort", { level: academy.analyst.level }) : t("overview.none")}
                muted={!academy.analyst}
                href={base + "/staff"}
              />
              <StatusRow
                label={t("overview.scout")}
                value={academy.scout ? academy.scout.name + " · " + t("levelShort", { level: academy.scout.level }) : t("overview.none")}
                muted={!academy.scout}
                href={base + "/staff"}
              />
            </dl>
          </GlassPanel>

          <GlassPanel>
            <div className="mb-panel flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AppIcon name="emoji_events" className="text-[16px] text-primary/80" />
                <KickerLabel>{t("overview.seasonTitle")}</KickerLabel>
              </div>
            </div>
            <div className="grid grid-cols-4 gap-tight">
              <SeasonCell label={t("season.promotions")} value={academy.season.promotions} />
              <SeasonCell label={t("season.starterApps")} value={academy.season.starterApps} />
              <SeasonCell label={t("season.wins")} value={academy.season.wins} />
              <SeasonCell label={t("season.breaches")} value={academy.season.breaches} warn={academy.season.breaches > 0} />
            </div>
            <p className="mt-tight font-label text-kicker uppercase tracking-[0.12em] text-outline">{t("season.hint")}</p>
          </GlassPanel>

          {overview?.lastWeek ? (
            <GlassPanel className="border border-signal-amber/15">
              <div className="mb-panel flex items-center gap-2">
                <AppIcon name="schedule" className="text-[16px] text-signal-amber" />
                <KickerLabel className="text-signal-amber/90">{t("seasonEnd.title")}</KickerLabel>
              </div>
              <p className="-mt-2 mb-4 text-label leading-relaxed text-on-surface-variant">{t("seasonEnd.hint")}</p>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-3 rounded-xl bg-surface-container/60 px-3 py-2.5">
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
                <div className="flex items-center justify-between gap-3 rounded-xl border border-error/15 bg-error/[0.03] px-3 py-2.5">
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
        </div>
      </div>

      {academy ? (
        <RenameAcademyDialog
          open={renameOpen}
          current={academy.name}
          onCancel={() => setRenameOpen(false)}
          onConfirm={renameAcademy}
        />
      ) : null}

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

const TONE: Record<Tone, { icon: string; border: string }> = {
  primary: { icon: "bg-primary/10 text-primary", border: "border-l-primary" },
  amber: { icon: "bg-signal-amber/10 text-signal-amber", border: "border-l-signal-amber" },
  muted: { icon: "bg-surface-container-high text-on-surface-variant", border: "border-l-outline-variant/40" },
};

function TodoRow({ todo, goLabel }: { todo: Todo; goLabel: string }) {
  const tone = TONE[todo.tone];
  const body = (
    <>
      <span className={clsx("flex h-8 w-8 shrink-0 items-center justify-center rounded-lg", tone.icon)}>
        <AppIcon name={todo.icon} className="text-[16px]" />
      </span>
      <span className="min-w-0 flex-1 font-headline text-body leading-snug text-on-surface">{todo.text}</span>
      {todo.href ? (
        <span className="inline-flex shrink-0 items-center gap-0.5 font-label text-kicker font-bold uppercase tracking-[0.12em] text-outline transition-colors group-hover:text-primary">
          {goLabel}
          <AppIcon name="chevron_right" className="text-[14px]" />
        </span>
      ) : null}
    </>
  );
  const cls = clsx(
    "group flex items-center gap-tight rounded-xl border-l-2 bg-surface-container/60 px-tight py-2.5 transition-colors",
    tone.border,
    todo.href && "hover:bg-white/[0.05]",
  );
  return todo.href ? (
    <Link href={todo.href} className={cls}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

function StatusRow({
  label,
  value,
  muted,
  href,
}: {
  label: string;
  value: ReactNode;
  muted?: boolean;
  href?: string;
}) {
  const v = (
    <span className={clsx("truncate font-headline text-body font-bold tabular-nums", muted ? "text-outline" : "text-on-surface")}>
      {value}
    </span>
  );
  return (
    <div className="flex items-center justify-between gap-3 py-2.5">
      <dt className="font-label text-kicker uppercase tracking-[0.12em] text-outline">{label}</dt>
      <dd className="min-w-0">
        {href ? (
          <Link href={href} className="inline-flex items-center gap-0.5 transition-colors hover:text-primary">
            {v}
            <AppIcon name="chevron_right" className="text-[14px] text-outline" />
          </Link>
        ) : (
          v
        )}
      </dd>
    </div>
  );
}

function SeasonCell({ label, value, warn }: { label: string; value: number; warn?: boolean }) {
  return (
    <div className="rounded-xl bg-surface-container/60 px-2 py-tight text-center">
      <div className={clsx("font-headline text-title font-black leading-none tabular-nums", warn ? "text-error" : "text-on-surface")}>
        {value}
      </div>
      <div className="mt-1 truncate font-label text-kicker uppercase tracking-[0.12em] text-outline">{label}</div>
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
    <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-5 p-4 md:p-6">
      <div className="h-14 animate-pulse rounded-2xl bg-surface-container-low" />
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="h-80 animate-pulse rounded-2xl bg-surface-container-low" />
        <div className="h-80 animate-pulse rounded-2xl bg-surface-container-low" />
      </div>
    </div>
  );
}

export default OverviewPage;
