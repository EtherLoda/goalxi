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
import { AcademyFoundPanel } from "@/components/academy/AcademyFound";
import {
  ConfirmDialog,
  RatingStars,
  ReadinessMeter,
  Toast,
} from "@/components/academy/AcademyUi";
import { AcademySkillGrid, FogLegend } from "@/components/academy/AcademyFog";
import {
  AcademyListSkeleton,
  AcademyPlayerRow,
} from "@/components/academy/AcademyPlayerList";

type SortKey = "overall" | "age" | "awareness" | "slot";

function HeaderStat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="text-center">
      <div className="font-headline text-title font-black tabular-nums text-frost">{value}</div>
      <div className="font-label text-kicker uppercase tracking-[0.12em] text-outline">{label}</div>
    </div>
  );
}

function SquadPage() {
  return (
    <Suspense
      fallback={<div className="px-8 py-6 font-headline text-sm text-muted">Loading…</div>}
    >
      <SquadPageInner />
    </Suspense>
  );
}

function SquadPageInner() {
  const t = useTranslations("youth.academy");
  const tSkills = useTranslations("squad.skills");
  const locale = useLocale();
  const search = useSearchParams();
  const { team } = useAuth();

  const teamIdFromQuery = search.get("team");
  const isOwnTeam = !teamIdFromQuery || teamIdFromQuery === team?.id;

  const [overview, setOverview] = useState<AcademyOverview | null>(null);
  const [players, setPlayers] = useState<AcademyPlayer[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [slots, setSlots] = useState<number[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [sortKey, setSortKey] = useState<SortKey>("overall");
  const [pending, setPending] = useState<"promote" | "release" | null>(null);
  const [toast, setToast] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  const [hall, setHall] = useState<AcademyHallOfFameEntry[]>([]);

  const load = useCallback(async () => {
    const ov = await api.academy.overview();
    setOverview(ov);
    if (!ov.academy) {
      setPlayers([]);
      return;
    }
    const roster = await api.academy.players();
    setPlayers(roster);
    void api.academy
      .hallOfFame()
      .then((entries) => setHall(entries))
      .catch(() => setHall([]));
    setSlots(ov.academy.slots.slice(0, 3));
    setSelectedId((prev) =>
      prev !== null && roster.some((p) => p.id === prev) ? prev : null,
    );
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
            text: err instanceof Error ? err.message : "squad load failed",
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

  const sorted = useMemo(() => {
    const list = [...players];
    if (sortKey === "age") {
      list.sort((a, b) => a.age - b.age || b.overall - a.overall);
    } else if (sortKey === "awareness") {
      list.sort((a, b) => b.awareness - a.awareness || b.overall - a.overall);
    } else if (sortKey === "slot") {
      const index = (id: number) => {
        const at = slots.indexOf(id);
        return at < 0 ? 99 : at;
      };
      list.sort((a, b) => index(a.id) - index(b.id) || b.overall - a.overall);
    } else {
      list.sort((a, b) => b.overall - a.overall);
    }
    return list;
  }, [players, slots, sortKey]);

  const selected = players.find((p) => p.id === selectedId) ?? null;

  const saveName = async () => {
    const next = nameDraft.trim();
    if (!next) {
      setRenaming(false);
      return;
    }
    setBusy(true);
    try {
      const result = await api.academy.rename(next);
      setOverview((prev) =>
        prev && prev.academy
          ? { ...prev, academy: { ...prev.academy, name: result.name } }
          : prev,
      );
      setRenaming(false);
      setToast({ kind: "success", text: t("rename.done") });
    } catch (err) {
      setToast({ kind: "error", text: err instanceof Error ? err.message : t("rename.failed") });
    } finally {
      setBusy(false);
    }
  };

  const toggleSlot = async (playerId: number) => {
    if (busy) return;
    const next = slots.includes(playerId)
      ? slots.filter((id) => id !== playerId)
      : slots.length >= 3
        ? slots
        : [...slots, playerId];
    setSlots(next);
    setBusy(true);
    try {
      await api.academy.setSlots(next);
    } catch (err) {
      setSlots(slots);
      setToast({ kind: "error", text: err instanceof Error ? err.message : "save failed" });
    } finally {
      setBusy(false);
    }
  };

  const runAction = async () => {
    if (!pending || !selected) return;
    const kind = pending;
    const player = selected;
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
      setSelectedId(null);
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
        <p className="font-headline text-sm text-muted">{t("ownTeamOnly")}</p>
      </div>
    );
  }

  const academy = overview?.academy;

  if (!loading && !academy) {
    return <AcademyFoundPanel onFounded={load} />;
  }

  const counts = overview?.counts;

  return (
    <div className="mx-auto flex w-full max-w-[1120px] flex-col gap-gutter p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-white/5 bg-surface-container/40 px-5 py-3">
        <div>
          <div className="font-label text-[10px] font-black uppercase tracking-[0.2em] text-primary/80">
            YOUTH SQUAD
          </div>
          {renaming ? (
            <div className="mt-1 flex items-center gap-2">
              <input
                value={nameDraft}
                maxLength={80}
                autoFocus
                onChange={(event) => setNameDraft(event.target.value)}
                className="w-52 rounded border border-white/15 bg-surface px-2 py-1 font-headline text-sm text-frost focus:border-primary/50 focus:outline-none"
              />
              <button
                type="button"
                disabled={busy}
                onClick={saveName}
                className="rounded bg-primary px-2.5 py-1 font-label text-[9px] font-bold uppercase tracking-wider text-on-primary disabled:opacity-40"
              >
                {t("rename.save")}
              </button>
              <button
                type="button"
                onClick={() => setRenaming(false)}
                className="font-label text-[9px] uppercase tracking-wider text-faint hover:text-frost"
              >
                {t("rename.cancel")}
              </button>
            </div>
          ) : (
            <div className="mt-1 flex items-center gap-2">
              <div className="font-headline text-lg font-black text-frost">
                {academy?.name ?? t("title")}
              </div>
              <button
                type="button"
                aria-label={t("rename.title")}
                onClick={() => {
                  setNameDraft(academy?.name ?? "");
                  setRenaming(true);
                }}
                className="rounded p-1 text-faint transition-colors hover:text-frost"
              >
                <AppIcon name="edit" className="text-[14px]" />
              </button>
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-4 sm:gap-6">
          <HeaderStat label={t("rating")} value={<RatingStars rating={academy?.rating ?? 0} />} />
          <HeaderStat label={t("capacity")} value={(counts?.total ?? 0) + "/" + (academy?.capacity ?? 0)} />
          <HeaderStat label={t("readiness.ready")} value={counts?.ready ?? 0} />
          <HeaderStat label={t("observation")} value={academy?.observationPoints ?? 0} />
          <HeaderStat label={t("slots")} value={slots.length + "/3"} />
        </div>
      </div>

      <div className="grid grid-cols-1 items-start gap-section lg:grid-cols-[360px_minmax(0,1fr)]">
        <section className="overflow-hidden rounded-2xl border border-white/5 bg-surface-container/40">
          <header className="flex items-center justify-between border-b border-white/5 px-4 py-3">
            <span className="font-label text-[10px] font-black uppercase tracking-[0.18em] text-muted">
              {t("roster")}
            </span>
            <label className="flex items-center gap-1.5 font-label text-[9px] uppercase tracking-wider text-faint">
              <span>{t("sort")}</span>
              <select
                value={sortKey}
                onChange={(event) => setSortKey(event.target.value as SortKey)}
                className="rounded border border-white/10 bg-surface px-1.5 py-1 font-label text-[10px] uppercase tracking-wider text-frost focus:border-primary/40 focus:outline-none"
              >
                <option value="overall">{t("sortOverall")}</option>
                <option value="age">{t("sortAge")}</option>
                <option value="awareness">{t("sortAwareness")}</option>
                <option value="slot">{t("sortSlot")}</option>
              </select>
            </label>
          </header>
          {loading ? (
            <AcademyListSkeleton />
          ) : sorted.length === 0 ? (
            <div className="px-4 py-14 text-center">
              <AppIcon name="school" className="text-3xl text-faint" />
              <p className="mt-3 font-headline text-sm text-muted">{t("emptyRoster")}</p>
            </div>
          ) : (
            <ul className="divide-y divide-white/5">
              {sorted.map((player) => {
                const slotIndex = slots.indexOf(player.id);
                return (
                  <AcademyPlayerRow
                    key={player.id}
                    player={player}
                    slotIndex={slotIndex}
                    slotLocked={slotIndex < 0 && slots.length >= 3}
                    selected={player.id === selectedId}
                    onSelect={() => setSelectedId(player.id)}
                    onToggleSlot={() => toggleSlot(player.id)}
                  />
                );
              })}
            </ul>
          )}
        </section>

        <section className="rounded-2xl border border-white/5 bg-surface-container/40">
          {!selected ? (
            <>
              <div className="px-6 py-16 text-center">
                <AppIcon name="person" className="text-3xl text-faint" />
                <p className="mt-3 font-headline text-sm text-muted">{t("pickHint")}</p>
                <p className="mt-1 font-headline text-xs text-faint">{t("fogHint")}</p>
              </div>
              {hall.length ? (
                <div className="border-t border-white/5 px-5 py-4">
                  <div className="flex items-center gap-2 font-label text-[10px] font-black uppercase tracking-[0.18em] text-muted">
                    <AppIcon name="emoji_events" className="text-[14px] text-primary/80" />
                    {t("hall.title")}
                  </div>
                  <ul className="mt-3 space-y-2">
                    {hall.slice(0, 3).map((entry) => (
                      <li
                        key={entry.id}
                        className="flex items-center justify-between gap-3 rounded-lg border border-white/5 bg-white/[0.02] px-3 py-2"
                      >
                        <div className="min-w-0">
                          <div className="truncate font-headline text-[12px] font-bold text-frost">
                            {entry.name}
                          </div>
                          <div className="font-label text-[9px] uppercase tracking-wider text-faint">
                            {entry.position ?? "—"} · {t("hall.season", { season: entry.promotedSeason })}
                          </div>
                        </div>
                        <div className="shrink-0 font-label text-[10px] tabular-nums text-muted">
                          {t("hall.appsGoals", { apps: entry.appearances, goals: entry.goals })}
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </>
          ) : (
            <div className="space-y-6 p-5">
              <header className="flex flex-wrap items-start gap-4">
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-primary/20 bg-primary/10 font-headline text-base font-black text-primary">
                  {selected.name
                    .split(" ")
                    .map((part) => part.charAt(0))
                    .slice(0, 2)
                    .join("")}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate font-headline text-xl font-black text-frost">
                    {selected.name}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-2 font-label text-[10px] uppercase tracking-wider text-faint">
                    <span className="rounded border border-white/10 px-1.5 py-0.5 text-muted">
                      {selected.position ?? "—"}
                    </span>
                    <span>{selected.age}</span>
                    <span className="text-white/10">·</span>
                    <span>{t("awareness", { n: selected.awareness })}</span>
                    <span className="text-white/10">·</span>
                    <span>{selected.potentialTier ?? t("potentialUnknown")}</span>
                  </div>
                </div>
                <Link
                  href={"/" + locale + "/academy/squad/" + selected.id}
                  className="rounded-lg border border-white/10 px-3 py-1.5 font-label text-[10px] font-bold uppercase tracking-wider text-muted transition-colors hover:border-primary/40 hover:text-primary"
                >
                  {t("actions.detail")}
                </Link>
              </header>

              <div className="flex flex-wrap items-center justify-between gap-3 border-y border-white/5 py-3">
                <ReadinessMeter
                  score={selected.readiness.score}
                  band={selected.readiness.band}
                />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setPending("promote")}
                    className="rounded-lg bg-primary px-3 py-1.5 font-label text-[10px] font-bold uppercase tracking-wider text-on-primary transition-opacity disabled:opacity-40"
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
              </div>

              <div>
                <div className="mb-3 flex items-center justify-between gap-2">
                  <h3 className="font-headline text-sm font-black uppercase tracking-wider text-frost">
                    {t("skills")}
                  </h3>
                  <FogLegend />
                </div>
                <AcademySkillGrid
                  skills={selected.skills}
                  nameOf={(key) => tSkills(key)}
                />
              </div>

              {selected.lastTraining ? (
                <div className="rounded-xl border border-white/5 bg-white/[0.02] px-4 py-3 font-label text-[10px] uppercase tracking-wider text-faint">
                  {t("lastTraining")}:{" "}
                  <span className="text-primary/80">
                    {selected.lastTraining.skillKey
                      ? tSkills(selected.lastTraining.skillKey) + " +" + selected.lastTraining.tp.toFixed(1)
                      : t("never")}
                  </span>
                </div>
              ) : null}
            </div>
          )}
        </section>
      </div>

      <ConfirmDialog
        open={pending !== null}
        title={pending === "release" ? t("actions.release") : t("actions.promote")}
        body={
          selected && pending
            ? pending === "promote"
              ? t("promoteConfirm", { name: selected.name })
              : t("releaseConfirm", { name: selected.name })
            : ""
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

export default SquadPage;
