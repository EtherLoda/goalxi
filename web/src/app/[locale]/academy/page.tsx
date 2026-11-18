"use client";

import { AppIcon } from "@/components/icons/AppIcon";
import Link from "next/link";
import React, { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import {
  api,
  type AcademyHallOfFameEntry,
  type AcademyOverview,
  type AcademyPlayer,
} from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import {
  ConfirmDialog,
  PageHeader,
  RatingStars,
  ReadinessMeter,
  StatTile,
  Toast,
} from "@/components/academy/AcademyUi";

function AcademyPage() {
  return (
    <Suspense
      fallback={<div className="px-8 py-6 font-headline text-sm text-muted">Loading…</div>}
    >
      <AcademyPageInner />
    </Suspense>
  );
}

type PendingAction = { kind: "promote" | "release"; player: AcademyPlayer } | null;

function AcademyPageInner() {
  const t = useTranslations("youth.academy");
  const tSkills = useTranslations("squad.skills");
  const locale = useLocale();
  const search = useSearchParams();
  const { team } = useAuth();

  const teamIdFromQuery = search.get("team");
  const isOwnTeam = !teamIdFromQuery || teamIdFromQuery === team?.id;

  const [overview, setOverview] = useState<AcademyOverview | null>(null);
  const [players, setPlayers] = useState<AcademyPlayer[]>([]);
  const [hall, setHall] = useState<AcademyHallOfFameEntry[]>([]);
  const [slots, setSlots] = useState<number[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<PendingAction>(null);
  const [coachPick, setCoachPick] = useState("");
  const [renaming, setRenaming] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  const [toast, setToast] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  const load = useCallback(async () => {
    const ov = await api.academy.overview();
    setOverview(ov);
    if (!ov.academy) {
      setPlayers([]);
      setHall([]);
      setSlots([]);
      return;
    }
    const [roster, hallRows] = await Promise.all([
      api.academy.players(),
      api.academy.hallOfFame(),
    ]);
    setPlayers(roster);
    setHall(hallRows);
    setSlots(ov.academy.slots.slice(0, 3));
  }, []);

  useEffect(() => {
    if (!isOwnTeam) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    load()
      .catch((err: unknown) => {
        if (!cancelled) {
          setToast({
            kind: "error",
            text: err instanceof Error ? err.message : "academy load failed",
          });
        }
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

  const slotsDirty = useMemo(() => {
    const saved = (overview?.academy?.slots ?? []).slice(0, 3);
    return saved.length !== slots.length || saved.some((id, i) => id !== slots[i]);
  }, [overview, slots]);

  const toggleSlot = (playerId: number) => {
    setSlots((prev) => {
      if (prev.includes(playerId)) return prev.filter((id) => id !== playerId);
      if (prev.length >= 3) return prev;
      return [...prev, playerId];
    });
  };

  const saveSlots = async () => {
    setBusy(true);
    try {
      await api.academy.setSlots(slots);
      setToast({ kind: "success", text: t("saved") });
      await load();
    } catch (err) {
      setToast({ kind: "error", text: err instanceof Error ? err.message : "save failed" });
    } finally {
      setBusy(false);
    }
  };

  const unassignedCoaches = useMemo(
    () =>
      (overview?.academy?.availableCoaches ?? []).filter((c) => c.id !== overview?.academy?.coach?.id),
    [overview],
  );

  const attachCoach = async (staffId: string) => {
    if (!staffId) return;
    setBusy(true);
    try {
      await api.academy.assignCoach(staffId);
      setCoachPick("");
      setToast({ kind: "success", text: t("coachAttached") });
      await load();
    } catch (err) {
      setToast({ kind: "error", text: err instanceof Error ? err.message : "assign failed" });
    } finally {
      setBusy(false);
    }
  };

  const detachCoach = async () => {
    setBusy(true);
    try {
      await api.academy.detachCoach();
      setToast({ kind: "success", text: t("coachDetached") });
      await load();
    } catch (err) {
      setToast({ kind: "error", text: err instanceof Error ? err.message : "detach failed" });
    } finally {
      setBusy(false);
    }
  };

  const saveName = async () => {
    setBusy(true);
    try {
      await api.academy.rename(nameDraft.trim());
      setRenaming(false);
      setToast({ kind: "success", text: t("rename.done") });
      await load();
    } catch (err) {
      setToast({ kind: "error", text: err instanceof Error ? err.message : "rename failed" });
    } finally {
      setBusy(false);
    }
  };

  const foundAcademy = async () => {
    setBusy(true);
    try {
      await api.academy.found();
      setToast({ kind: "success", text: t("found.done") });
      await load();
    } catch (err) {
      setToast({ kind: "error", text: err instanceof Error ? err.message : "found failed" });
    } finally {
      setBusy(false);
    }
  };

  const runPending = async () => {
    if (!pending) return;
    const { kind, player } = pending;
    setPending(null);
    setBusy(true);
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
    } finally {
      setBusy(false);
    }
  };

  if (!isOwnTeam) {
    return (
      <div className="mx-auto max-w-6xl px-6 py-6 sm:px-8">
        <p className="font-headline text-sm text-muted">
          Viewing another club — the academy is only available for your own team.
        </p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center px-8 py-24">
        <AppIcon name="progress_activity" className="animate-spin text-2xl text-primary/70" />
      </div>
    );
  }

  const academy = overview?.academy;
  const counts = overview?.counts;
  const thisWeek = overview?.thisWeek;
  const ratingPct = Math.max(
    0,
    Math.min(100, (((academy?.ratingPoints ?? 100) - 100) / 400) * 100),
  );

  if (!academy) {
    return (
      <div className="mx-auto max-w-3xl space-y-6 px-6 py-8 sm:px-8">
        <PageHeader kicker="YOUTH ACADEMY" title={t("title")} subtitle={t("subtitle")} />
        <section className="rounded-2xl border border-white/5 bg-surface-container/40 px-6 py-14 text-center">
          <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-primary/25 bg-primary/10 text-primary">
            <AppIcon name="school" className="text-2xl" />
          </span>
          <h2 className="mt-5 font-headline text-lg font-black text-frost">{t("found.title")}</h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-muted">{t("found.desc")}</p>
          <button
            type="button"
            disabled={busy}
            onClick={foundAcademy}
            className="mt-6 rounded-xl bg-primary px-7 py-3 font-label text-[11px] font-black uppercase tracking-[0.15em] text-on-primary transition-colors hover:bg-primary/90 disabled:opacity-60"
          >
            {busy ? t("found.working") : t("found.cta")}
          </button>
          <p className="mt-3 font-label text-[10px] uppercase tracking-wider text-faint">{t("found.hint")}</p>
        </section>
        {toast ? <Toast kind={toast.kind} text={toast.text} /> : null}
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-6 py-6 sm:px-8">
      <PageHeader
        kicker="YOUTH ACADEMY"
        title={
          renaming ? (
            <span className="flex items-center gap-2">
              <input
                value={nameDraft}
                onChange={(event) => setNameDraft(event.target.value)}
                maxLength={80}
                placeholder={t("rename.placeholder")}
                aria-label={t("rename.title")}
                className="w-64 rounded-lg border border-primary/40 bg-surface-container px-2 py-1 font-headline text-2xl font-black tracking-tight text-frost outline-none focus:border-primary"
              />
              <button
                type="button"
                onClick={saveName}
                disabled={busy}
                className="rounded-lg bg-primary px-3 py-1.5 font-label text-[10px] font-black uppercase tracking-[0.15em] text-on-primary disabled:opacity-40"
              >
                {t("rename.save")}
              </button>
              <button
                type="button"
                onClick={() => setRenaming(false)}
                className="rounded-lg border border-white/10 px-3 py-1.5 font-label text-[10px] font-black uppercase tracking-[0.15em] text-muted hover:text-frost"
              >
                {t("rename.cancel")}
              </button>
            </span>
          ) : (
            <span className="flex items-center gap-2">
              {academy?.name ?? t("title")}
              <button
                type="button"
                onClick={() => {
                  setNameDraft(academy?.name ?? "");
                  setRenaming(true);
                }}
                title={t("rename.title")}
                aria-label={t("rename.title")}
                className="rounded-lg border border-white/10 p-1.5 text-muted transition-colors hover:border-primary/40 hover:text-primary"
              >
                <AppIcon name="edit" className="text-sm" />
              </button>
            </span>
          )
        }
        subtitle={t("subtitle")}
        right={
          <div className="flex flex-wrap items-center justify-end gap-2">
            {academy?.intakeBoom ? (
              <Link
                href={"/" + locale + "/academy/signings"}
                title={t("intakeBoomHint")}
                className="flex items-center gap-1.5 rounded-xl border border-primary/40 bg-primary/10 px-3 py-2 font-label text-[10px] font-black uppercase tracking-[0.15em] text-primary transition-colors hover:bg-primary/20"
              >
                <AppIcon name="auto_awesome" className="text-sm" />
                {t("intakeBoom")}
              </Link>
            ) : null}

          </div>
        }
      />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatTile
          icon="military_tech"
          label={t("rating")}
          value={academy ? <RatingStars rating={academy.rating} /> : "—"}
          hint={
            <span className="block">
              <span className="block h-1 w-full overflow-hidden rounded-full bg-white/10">
                <span
                  className="block h-full rounded-full bg-primary/80"
                  style={{ width: ratingPct + "%" }}
                />
              </span>
              <span className="mt-1 block font-label text-[9px] tabular-nums text-faint">
                {academy?.ratingPoints ?? 0} / 500
              </span>
            </span>
          }
        />
        <StatTile
          icon="visibility"
          label={t("observation")}
          value={String(academy?.observationPoints ?? 0)}
          hint={t("observationHint")}
        />
        <StatTile
          icon="groups"
          label={t("capacity")}
          value={(counts?.total ?? 0) + " / " + (academy?.capacity ?? 0)}
          hint={
            <span className="text-primary/80">
              {counts?.ready ?? 0} {t("readiness.ready")}
            </span>
          }
        />
        <StatTile
          icon="bolt"
          label={t("trained")}
          value={(counts?.trainedThisWeek ?? 0) + " / 3"}
          hint={t("slotsHint")}
        />
      </div>


      <div className="grid gap-6 lg:grid-cols-3">
        <section className="lg:col-span-2 rounded-2xl border border-white/5 bg-surface-container/40">
          <header className="flex items-center justify-between border-b border-white/5 px-5 py-4">
            <div>
              <h2 className="font-headline text-sm font-black uppercase tracking-wider text-frost">
                {t("roster")}
              </h2>
              <p className="mt-0.5 text-[11px] text-faint">{t("pickHint")}</p>
            </div>
            <Link
              href={"/" + locale + "/academy/signings"}
              className="rounded-lg border border-primary/30 bg-primary/10 px-3 py-1.5 font-label text-[10px] font-bold uppercase tracking-wider text-primary transition-colors hover:bg-primary/20"
            >
              {t("offers.title")}
            </Link>
          </header>

          {players.length === 0 ? (
            <div className="px-5 py-16 text-center">
              <AppIcon name="school" className="text-3xl text-faint" />
              <p className="mt-3 font-headline text-sm text-muted">{t("emptyRoster")}</p>
            </div>
          ) : (
            <ul className="divide-y divide-white/5">
              {players.map((p) => {
                const slotIndex = slots.indexOf(p.id);
                const slotLocked = slotIndex < 0 && slots.length >= 3;
                return (
                  <li
                    key={p.id}
                    className="group flex flex-wrap items-center gap-3 px-5 py-3 transition-colors hover:bg-white/[0.02]"
                  >
                    <button
                      type="button"
                      disabled={slotLocked}
                      onClick={() => toggleSlot(p.id)}
                      title={t("colSlot")}
                      className={[
                        "flex h-7 w-7 shrink-0 items-center justify-center rounded-full border font-label text-[10px] font-black transition-colors",
                        slotIndex >= 0
                          ? "border-primary bg-primary text-on-primary"
                          : slotLocked
                            ? "border-white/5 text-white/20"
                            : "border-white/10 text-faint hover:border-primary/50 hover:text-primary",
                      ].join(" ")}
                    >
                      {slotIndex >= 0 ? slotIndex + 1 : "+"}
                    </button>

                    <div className="min-w-0 flex-1">
                      <div className="truncate font-headline text-sm font-bold text-frost">
                        {p.name}
                      </div>
                      <div className="mt-0.5 flex items-center gap-2 font-label text-[10px] uppercase tracking-wider text-faint">
                        <span>{p.position ?? "—"}</span>
                        <span className="text-white/10">·</span>
                        <span>{p.age}</span>
                        {p.lastTraining?.skillKey ? (
                          <>
                            <span className="text-white/10">·</span>
                            <span className="text-primary/70">
                              {tSkills(p.lastTraining.skillKey)} +{p.lastTraining.tp.toFixed(1)}
                            </span>
                          </>
                        ) : (
                          <>
                            <span className="text-white/10">·</span>
                            <span>{t("never")}</span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="hidden sm:block">
                      <ReadinessMeter score={p.readiness.score} band={p.readiness.band} />
                    </div>

                    <div className="w-10 text-right font-headline text-sm font-black tabular-nums text-frost">
                      {p.overall}
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setPending({ kind: "promote", player: p })}
                        className="rounded-md border border-white/10 px-2 py-1 font-label text-[9px] font-bold uppercase tracking-wider text-muted transition-colors hover:border-primary/40 hover:text-primary"
                      >
                        {t("actions.promote")}
                      </button>
                      <Link
                        href={"/" + locale + "/academy/players/" + p.id}
                        className="rounded-md border border-white/10 px-2 py-1 font-label text-[9px] font-bold uppercase tracking-wider text-muted transition-colors hover:border-white/25 hover:text-frost"
                      >
                        {t("actions.detail")}
                      </Link>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <div className="space-y-6">
          <section className="rounded-2xl border border-white/5 bg-surface-container/40 p-5">
            <div className="flex items-center justify-between">
              <h2 className="font-headline text-sm font-black uppercase tracking-wider text-frost">
                {t("slots")}
              </h2>
              <span className="font-label text-[10px] font-bold tabular-nums text-faint">
                {slots.length} / 3
              </span>
            </div>
            <div className="mt-3 space-y-2">
              {[0, 1, 2].map((i) => {
                const id = slots[i];
                const player = players.find((p) => p.id === id);
                return (
                  <div
                    key={i}
                    className="flex items-center gap-2 rounded-lg border border-white/5 bg-white/[0.02] px-3 py-2"
                  >
                    <span className="font-label text-[10px] font-black text-primary/70">{i + 1}</span>
                    {player ? (
                      <span className="flex-1 truncate font-headline text-xs text-frost">{player.name}</span>
                    ) : (
                      <span className="flex-1 font-headline text-xs text-faint">{t("empty")}</span>
                    )}
                    {player ? (
                      <button
                        type="button"
                        onClick={() => toggleSlot(player.id)}
                        className="text-faint transition-colors hover:text-red-300"
                      >
                        <AppIcon name="close" className="text-sm" />
                      </button>
                    ) : null}
                  </div>
                );
              })}
            </div>
            <button
              type="button"
              disabled={!slotsDirty || busy}
              onClick={saveSlots}
              className="mt-4 w-full rounded-lg bg-primary px-4 py-2 font-label text-[11px] font-bold uppercase tracking-wider text-on-primary transition-opacity disabled:opacity-30"
            >
              {t("saveSlots")}
            </button>
          </section>

          <section className="rounded-2xl border border-white/5 bg-surface-container/40 p-5">
            <h2 className="font-headline text-sm font-black uppercase tracking-wider text-frost">
              {t("thisWeek")}
            </h2>
            <div className="mt-3 flex items-center gap-2">
              <AppIcon
                name={thisWeek?.played ? "check_circle" : "schedule"}
                className={thisWeek?.played ? "text-primary" : "text-faint"}
              />
              <span className="font-headline text-xs text-muted">
                {thisWeek?.played ? t("played") : t("notPlayed")}
              </span>
            </div>
            <Link
              href={"/" + locale + "/academy/fixtures"}
              className="mt-4 block rounded-lg border border-white/10 px-4 py-2 text-center font-label text-[11px] font-bold uppercase tracking-wider text-frost transition-colors hover:border-primary/40 hover:text-primary"
            >
              {t("manageFixtures")}
            </Link>
          </section>

          <section className="rounded-2xl border border-white/5 bg-surface-container/40 p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-headline text-sm font-black uppercase tracking-wider text-frost">
                {t("coach")}
              </h2>
              {academy?.coach ? (
                <button
                  type="button"
                  onClick={detachCoach}
                  disabled={busy}
                  className="font-label text-[10px] font-bold uppercase tracking-wider text-faint transition-colors hover:text-red-300 disabled:opacity-30"
                >
                  {t("coachDetach")}
                </button>
              ) : null}
            </div>
            <div className="mt-3 flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-full border border-white/10 bg-white/5">
                <AppIcon name="person" className="text-base text-muted" />
              </div>
              <div className="min-w-0">
                <div className="truncate font-headline text-sm text-frost">
                  {academy?.coach ? academy.coach.name : t("noCoach")}
                </div>
                <div className="font-label text-[10px] uppercase tracking-wider text-faint">
                  {academy?.coach ? t("coachLevel", { level: academy.coach.level }) : "—"}
                </div>
              </div>
            </div>
            {unassignedCoaches.length > 0 ? (
              <div className="mt-4 space-y-2 border-t border-white/5 pt-4">
                <select
                  value={coachPick}
                  onChange={(event) => setCoachPick(event.target.value)}
                  className="w-full rounded-lg border border-white/10 bg-surface-container px-3 py-2 font-headline text-xs text-frost focus:border-primary/40 focus:outline-none"
                >
                  <option value="">{t("coachPick")}</option>
                  {unassignedCoaches.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} · Lv {c.level}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={!coachPick || busy}
                  onClick={() => attachCoach(coachPick)}
                  className="w-full rounded-lg bg-primary px-4 py-2 font-label text-[11px] font-bold uppercase tracking-wider text-on-primary transition-opacity disabled:opacity-30"
                >
                  {t("coachAssign")}
                </button>
              </div>
            ) : (
              <Link
                href={"/" + locale + "/staff"}
                className="mt-4 block rounded-lg border border-white/10 px-4 py-2 text-center font-label text-[11px] font-bold uppercase tracking-wider text-frost transition-colors hover:border-primary/40 hover:text-primary"
              >
                {t("coachHire")}
              </Link>
            )}
          </section>

          <section className="rounded-2xl border border-white/5 bg-surface-container/40 p-5">
            <div className="flex items-center justify-between">
              <h2 className="font-headline text-sm font-black uppercase tracking-wider text-frost">
                {t("hall.title")}
              </h2>
              <span className="font-label text-[10px] font-bold tabular-nums text-faint">
                {hall.length}
              </span>
            </div>
            {hall.length === 0 ? (
              <p className="mt-3 text-[11px] leading-relaxed text-faint">{t("hall.empty")}</p>
            ) : (
              <ul className="mt-3 space-y-3">
                {hall.slice(0, 4).map((entry) => (
                  <li key={entry.id} className="flex items-start gap-3">
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-primary/20 bg-primary/10 font-label text-[9px] font-black text-primary">
                      {entry.position ?? "★"}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-headline text-xs font-bold text-frost">
                        {entry.name}
                      </div>
                      <div className="font-label text-[10px] uppercase tracking-wider text-faint">
                        {t("hall.season", { season: entry.promotedSeason })}
                        <span className="px-1 text-white/10">·</span>
                        {t("hall.appsGoals", {
                          apps: entry.appearances,
                          goals: entry.goals,
                        })}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>

      <ConfirmDialog
        open={pending !== null}
        title={pending?.kind === "release" ? t("actions.release") : t("actions.promote")}
        body={
          pending
            ? pending.kind === "promote"
              ? t("promoteConfirm", { name: pending.player.name })
              : t("releaseConfirm", { name: pending.player.name })
            : ""
        }
        confirmLabel={t("confirm")}
        cancelLabel={t("cancel")}
        danger={pending?.kind === "release"}
        onConfirm={runPending}
        onCancel={() => setPending(null)}
      />

      {toast ? <Toast kind={toast.kind} text={toast.text} /> : null}
    </div>
  );
}

export default AcademyPage;