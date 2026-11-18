"use client";

import { AppIcon } from "@/components/icons/AppIcon";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  api,
  type AcademyHallOfFameEntry,
  type AcademyOverview,
  type AcademyPlayer,
} from "@/lib/api";
import {
  PageHeader,
  RatingStars,
  StatTile,
  Toast,
} from "@/components/academy/AcademyUi";

export default function AcademyDashboardPage() {
  const t = useTranslations("youth.academy");
  const locale = useLocale();
  const [overview, setOverview] = useState<AcademyOverview | null>(null);
  const [players, setPlayers] = useState<AcademyPlayer[]>([]);
  const [hall, setHall] = useState<AcademyHallOfFameEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [renaming, setRenaming] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  const load = useCallback(async () => {
    const ov = await api.academy.overview();
    setOverview(ov);
    if (!ov.academy) {
      setPlayers([]);
      setHall([]);
      return;
    }
    const [roster, fame] = await Promise.all([
      api.academy.players(),
      api.academy.hallOfFame(),
    ]);
    setPlayers(roster);
    setHall(fame.slice(0, 3));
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

  const found = async () => {
    setBusy(true);
    try {
      await api.academy.found();
      await load();
      setToast({ kind: "success", text: t("found.done") });
    } catch (err) {
      setToast({ kind: "error", text: err instanceof Error ? err.message : "found failed" });
    } finally {
      setBusy(false);
    }
  };

  const saveName = async () => {
    if (!nameDraft.trim()) {
      setRenaming(false);
      return;
    }
    setBusy(true);
    try {
      const result = await api.academy.rename(nameDraft.trim());
      setOverview((prev) =>
        prev && prev.academy ? { ...prev, academy: { ...prev.academy, name: result.name } } : prev,
      );
      setRenaming(false);
      setToast({ kind: "success", text: t("rename.done") });
    } catch (err) {
      setToast({ kind: "error", text: err instanceof Error ? err.message : "rename failed" });
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-[1120px] gap-4 p-6">
        <div className="h-8 w-48 animate-pulse rounded bg-white/5" />
        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[0, 1, 2, 3].map((key) => (
            <div key={key} className="h-20 animate-pulse rounded-2xl bg-white/5" />
          ))}
        </div>
      </div>
    );
  }

  const academy = overview?.academy;

  if (!academy) {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 py-8 md:px-6">
        <div className="rounded-2xl border border-white/5 bg-surface-container/40 p-8 text-center">
          <AppIcon name="school" className="mx-auto text-4xl text-primary/60" />
          <h1 className="mt-4 font-headline text-xl font-black text-frost">{t("found.title")}</h1>
          <p className="mx-auto mt-2 max-w-md font-headline text-[12px] leading-relaxed text-muted">
            {t("found.desc")}
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={found}
            className="mt-5 rounded-lg bg-primary px-5 py-2.5 font-label text-[11px] font-bold uppercase tracking-wider text-on-primary disabled:opacity-40"
          >
            {busy ? t("found.working") : t("found.cta")}
          </button>
          <p className="mt-2 font-label text-[9px] uppercase tracking-wider text-faint">{t("found.hint")}</p>
        </div>
      </div>
    );
  }

  const slots = academy.slots.slice(0, 3);
  const slotPlayers = slots.map((id) => players.find((p) => p.id === id) ?? null);
  const todos: { label: string; href: string; done: boolean }[] = [
    {
      label: t("dash.todoSlots"),
      href: "/" + locale + "/academy/squad",
      done: slots.length >= 3,
    },
    {
      label: t("dash.todoMatch"),
      href: "/" + locale + "/academy/matches",
      done: !!overview?.thisWeek.played || !!overview?.thisWeek.request,
    },
    {
      label: t("dash.todoScout"),
      href: "/" + locale + "/academy/scouting",
      done: !!academy.scout,
    },
  ];

  const links = [
    { href: "/academy/squad", icon: "person" as const, label: t("dash.squad"), hint: t("roster") },
    { href: "/academy/matches", icon: "sports_handshake" as const, label: t("dash.matches"), hint: t("fixtures.title") },
    { href: "/academy/staff", icon: "school" as const, label: t("dash.staff"), hint: t("staff.title") },
    { href: "/academy/scouting", icon: "visibility" as const, label: t("dash.scouting"), hint: t("scouting.title") },
  ];

  return (
    <div className="mx-auto flex w-full max-w-[1120px] flex-col gap-gutter p-4 md:p-6">
      <PageHeader
        kicker="YOUTH ACADEMY"
        title={
          renaming ? (
            <span className="flex items-center gap-2">
              <input
                autoFocus
                value={nameDraft}
                maxLength={80}
                onChange={(event) => setNameDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") saveName();
                  if (event.key === "Escape") setRenaming(false);
                }}
                className="w-64 rounded-lg border border-white/15 bg-surface px-2 py-1 font-headline text-xl font-black text-frost focus:border-primary/50 focus:outline-none"
              />
              <button
                type="button"
                disabled={busy}
                onClick={saveName}
                className="rounded-lg bg-primary px-3 py-1.5 font-label text-[10px] font-bold uppercase tracking-wider text-on-primary"
              >
                {t("rename.save")}
              </button>
              <button
                type="button"
                onClick={() => setRenaming(false)}
                className="font-label text-[10px] uppercase tracking-wider text-faint"
              >
                {t("rename.cancel")}
              </button>
            </span>
          ) : (
            <span className="flex items-center gap-2">
              {academy.name}
              <button
                type="button"
                aria-label={t("rename.title")}
                onClick={() => {
                  setNameDraft(academy.name);
                  setRenaming(true);
                }}
                className="text-faint transition-colors hover:text-primary"
              >
                <AppIcon name="edit" className="text-base" />
              </button>
            </span>
          )
        }
        subtitle={t("subtitle")}
        right={
          <div className="text-right font-label text-[10px] uppercase tracking-wider text-faint">
            S{overview?.season} · W{overview?.week}
          </div>
        }
      />

      {academy.intakeBoom ? (
        <div className="flex items-center gap-2 rounded-xl border border-amber-400/30 bg-amber-400/10 px-4 py-2.5">
          <AppIcon name="auto_awesome" className="text-sm text-amber-300" />
          <div>
            <div className="font-label text-[10px] font-bold uppercase tracking-wider text-amber-200">
              {t("intakeBoom")}
            </div>
            <div className="font-headline text-[11px] text-amber-100/70">{t("intakeBoomHint")}</div>
          </div>
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatTile
          icon="military_tech"
          label={t("rating")}
          value={<RatingStars rating={academy.rating} />}
          hint={academy.ratingPoints + "/500"}
        />
        <StatTile
          icon="groups"
          label={t("capacity")}
          value={overview?.counts.total + "/" + academy.capacity}
          hint={t("readiness.ready") + " " + (overview?.counts.ready ?? 0)}
        />
        <StatTile
          icon="visibility"
          label={t("observation")}
          value={String(academy.observationPoints)}
          hint={t("observationHint")}
        />
        <StatTile
          icon="bolt"
          label={t("trained")}
          value={String(overview?.counts.trainedThisWeek ?? 0)}
          hint={t("slots") + " " + slots.length + "/3"}
        />
      </div>

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-4">
          <section className="rounded-2xl border border-white/5 bg-surface-container/40 p-5">
            <h2 className="font-label text-[10px] font-black uppercase tracking-[0.18em] text-muted">
              {t("dash.todo")}
            </h2>
            <ul className="mt-3 space-y-2">
              {todos.map((todo) => (
                <li key={todo.href}>
                  <Link
                    href={todo.href}
                    className="flex items-center gap-3 rounded-xl border border-white/5 bg-white/[0.02] px-3 py-2.5 transition-colors hover:border-primary/30"
                  >
                    <AppIcon
                      name={todo.done ? "check_circle" : "schedule"}
                      className={todo.done ? "text-sm text-primary" : "text-sm text-faint"}
                    />
                    <span
                      className={
                        "flex-1 font-headline text-[12px] " +
                        (todo.done ? "text-faint line-through" : "text-muted")
                      }
                    >
                      {todo.label}
                    </span>
                    <AppIcon name="chevron_right" className="text-base text-faint" />
                  </Link>
                </li>
              ))}
            </ul>
          </section>

          <section className="rounded-2xl border border-white/5 bg-surface-container/40 p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-label text-[10px] font-black uppercase tracking-[0.18em] text-muted">
                {t("slots")}
              </h2>
              <Link
                href={"/" + locale + "/academy/squad"}
                className="font-label text-[9px] uppercase tracking-wider text-primary hover:underline"
              >
                {t("dash.squad")}
              </Link>
            </div>
            <p className="mt-1 font-headline text-[11px] text-faint">{t("slotsHint")}</p>
            <ul className="mt-3 space-y-2">
              {[0, 1, 2].map((index) => {
                const player = slotPlayers[index];
                return (
                  <li
                    key={index}
                    className="flex items-center gap-3 rounded-xl border border-white/5 bg-white/[0.02] px-3 py-2"
                  >
                    <span className="flex h-6 w-6 items-center justify-center rounded-full border border-primary/40 font-label text-[9px] font-black text-primary">
                      {index + 1}
                    </span>
                    {player ? (
                      <Link
                        href={"/" + locale + "/academy/squad/" + player.id}
                        className="flex-1 truncate font-headline text-[12px] text-frost hover:text-primary"
                      >
                        {player.name}
                      </Link>
                    ) : (
                      <span className="flex-1 font-headline text-[12px] text-faint">{t("dash.emptySlot")}</span>
                    )}
                    {player ? (
                      <span className="font-label text-[10px] tabular-nums text-faint">{player.overall}</span>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </section>

          <section className="rounded-2xl border border-white/5 bg-surface-container/40 p-5">
            <h2 className="font-label text-[10px] font-black uppercase tracking-[0.18em] text-muted">
              {t("season.title")}
            </h2>
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {[
                { label: t("season.promotions"), value: academy.season.promotions },
                { label: t("season.starterApps"), value: academy.season.starterApps },
                { label: t("season.wins"), value: academy.season.wins },
                { label: t("season.breaches"), value: academy.season.breaches },
              ].map((row) => (
                <div key={row.label} className="rounded-xl border border-white/5 bg-white/[0.02] px-3 py-2">
                  <div className="font-label text-[9px] uppercase tracking-[0.14em] text-faint">
                    {row.label}
                  </div>
                  <div className="mt-0.5 font-headline text-sm font-black tabular-nums text-frost">
                    {row.value}
                  </div>
                </div>
              ))}
            </div>
            <p className="mt-2 font-headline text-[10px] leading-relaxed text-faint">
              {t("season.hint")}
            </p>
          </section>
        </div>

        <div className="space-y-4">
          <section className="rounded-2xl border border-white/5 bg-surface-container/40 p-4">
            <h2 className="font-label text-[10px] font-black uppercase tracking-[0.18em] text-muted">
              {t("dash.quick")}
            </h2>
            <ul className="mt-2 space-y-1">
              {links.map((link) => (
                <li key={link.href}>
                  <Link
                    href={"/" + locale + link.href}
                    className="flex items-center gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-white/[0.04]"
                  >
                    <AppIcon name={link.icon} className="text-base text-primary/80" />
                    <span className="flex-1 font-headline text-[12px] text-frost">{link.label}</span>
                    <span className="font-label text-[9px] uppercase tracking-wider text-faint">
                      {link.hint}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>

          <section className="rounded-2xl border border-white/5 bg-surface-container/40 p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-label text-[10px] font-black uppercase tracking-[0.18em] text-muted">
                {t("staff.title")}
              </h2>
              <Link
                href={"/" + locale + "/academy/staff"}
                className="font-label text-[9px] uppercase tracking-wider text-primary hover:underline"
              >
                {t("actions.detail")}
              </Link>
            </div>
            <div className="mt-2 space-y-1.5 font-headline text-[11px]">
              <div className="flex justify-between gap-2">
                <span className="text-faint">{t("coach")}</span>
                <span className="truncate text-muted">
                  {academy.coach ? academy.coach.name : t("noCoach")}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-faint">{t("staff.scout")}</span>
                <span className="truncate text-muted">
                  {academy.scout ? academy.scout.name : t("staff.noScout")}
                </span>
              </div>
            </div>
          </section>

          <section className="rounded-2xl border border-white/5 bg-surface-container/40 p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-label text-[10px] font-black uppercase tracking-[0.18em] text-muted">
                {t("hall.title")}
              </h2>
            </div>
            {hall.length === 0 ? (
              <p className="mt-2 font-headline text-[11px] text-faint">{t("hall.empty")}</p>
            ) : (
              <ul className="mt-2 space-y-2">
                {hall.map((row) => (
                  <li key={row.id} className="flex items-center gap-2">
                    <AppIcon name="military_tech" className="text-sm text-primary/80" />
                    <span className="min-w-0 flex-1 truncate font-headline text-[12px] text-frost">
                      {row.name}
                    </span>
                    <span className="font-label text-[9px] uppercase tracking-wider text-faint">
                      {t("hall.season", { season: row.promotedSeason })}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>

      {toast ? <Toast kind={toast.kind} text={toast.text} /> : null}
    </div>
  );
}
