"use client";

import { AppIcon } from "@/components/icons/AppIcon";
import React, { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  api,
  type AcademyHallOfFameEntry,
  type AcademyOverview,
  type AcademyPlayer,
} from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import { AcademyFoundPanel } from "@/components/academy/AcademyFound";
import { RatingStars, Toast } from "@/components/academy/AcademyUi";
import { AcademySkillGrid, FogLegend } from "@/components/academy/AcademyFog";
import { AcademyListSkeleton, AcademyPlayerRow } from "@/components/academy/AcademyPlayerList";
import { GlassPanel } from "@/components/ui/GlassPanel";
import { KickerLabel } from "@/components/ui/KickerLabel";
import { MetaCell } from "@/components/player/profile/player-profile-primitives";

type SortKey = "age" | "awareness" | "slot";

function HeaderStat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="text-center">
      <div className="font-headline text-title font-black leading-none tabular-nums text-on-surface">
        {value}
      </div>
      <div className="mt-1 font-label text-kicker uppercase tracking-[0.12em] text-outline">
        {label}
      </div>
    </div>
  );
}

function initialsOf(name: string): string {
  return name
    .split(" ")
    .map((part) => part.charAt(0))
    .slice(0, 2)
    .join("")
    .toUpperCase();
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
  const tCommon = useTranslations("common");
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
  const [sortKey, setSortKey] = useState<SortKey>("awareness");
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
      list.sort((a, b) => a.age - b.age || a.ageDays - b.ageDays);
    } else if (sortKey === "slot") {
      const index = (id: number) => {
        const at = slots.indexOf(id);
        return at < 0 ? 99 : at;
      };
      list.sort((a, b) => index(a.id) - index(b.id) || a.age - b.age);
    } else {
      list.sort((a, b) => b.awareness - a.awareness || a.age - b.age);
    }
    return list;
  }, [players, slots, sortKey]);

  const selected = players.find((p) => p.id === selectedId) ?? null;

  /** Display-only: how much of the roster the club has actually scouted. */
  const avgAwareness = players.length
    ? (players.reduce((sum, p) => sum + p.awareness, 0) / players.length).toFixed(1)
    : "0.0";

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
      <header className="glass-panel flex flex-wrap items-center justify-between gap-x-gutter gap-y-tight rounded-2xl px-panel py-2.5">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/12 text-primary">
            <AppIcon name="groups" className="text-[18px]" />
          </div>
          <div className="min-w-0">
            {renaming ? (
              <div className="flex items-center gap-2">
                <input
                  value={nameDraft}
                  maxLength={80}
                  autoFocus
                  onChange={(event) => setNameDraft(event.target.value)}
                  className="w-52 rounded border border-outline-variant/30 bg-surface px-2 py-1 font-headline text-body text-on-surface focus:border-primary/50 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={saveName}
                  className="rounded bg-primary px-2.5 py-1 font-label text-kicker font-bold uppercase tracking-[0.12em] text-on-primary disabled:opacity-40"
                >
                  {t("rename.save")}
                </button>
                <button
                  type="button"
                  onClick={() => setRenaming(false)}
                  className="font-label text-kicker uppercase tracking-[0.12em] text-outline hover:text-on-surface"
                >
                  {t("rename.cancel")}
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <span className="truncate font-headline text-title font-bold text-on-surface">
                  {academy?.name ?? t("title")}
                </span>
                <button
                  type="button"
                  aria-label={t("rename.title")}
                  onClick={() => {
                    setNameDraft(academy?.name ?? "");
                    setRenaming(true);
                  }}
                  className="rounded p-1 text-outline transition-colors hover:text-on-surface"
                >
                  <AppIcon name="edit" className="text-[14px]" />
                </button>
              </div>
            )}
            <KickerLabel>{t("title")}</KickerLabel>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-4 sm:gap-6">
          <HeaderStat label={t("capacity")} value={(counts?.total ?? 0) + "/" + (academy?.capacity ?? 0)} />
          <span className="h-7 w-px bg-outline-variant/40" />
          <HeaderStat label={t("avgAwareness")} value={avgAwareness} />
          <span className="h-7 w-px bg-outline-variant/40" />
          <HeaderStat label={t("slots")} value={slots.length + "/3"} />
          <span className="h-7 w-px bg-outline-variant/40" />
          <HeaderStat label={t("rating")} value={<RatingStars rating={academy?.rating ?? 0} />} />
        </div>
      </header>

      <div className="grid grid-cols-1 items-start gap-section lg:grid-cols-[360px_minmax(0,1fr)]">
        <GlassPanel
          size="sm"
          className="flex flex-col lg:sticky lg:top-4 lg:max-h-[calc(100dvh-140px)]"
        >
          <div className="mb-tight flex items-center justify-between gap-2">
            <div className="flex items-baseline gap-2">
              <KickerLabel>{t("roster")}</KickerLabel>
              <span className="font-label text-kicker tabular-nums text-outline">{players.length}</span>
            </div>
            <label className="flex items-center gap-1.5 font-label text-kicker uppercase tracking-[0.12em] text-outline">
              <span>{t("sort")}</span>
              <select
                value={sortKey}
                onChange={(event) => setSortKey(event.target.value as SortKey)}
                className="rounded border border-outline-variant/30 bg-surface px-1.5 py-1 font-label text-kicker uppercase tracking-[0.12em] text-on-surface focus:border-primary/40 focus:outline-none"
              >
                <option value="age">{t("sortAge")}</option>
                <option value="awareness">{t("sortAwareness")}</option>
                <option value="slot">{t("sortSlot")}</option>
              </select>
            </label>
          </div>
          <div className="custom-scrollbar min-h-0 flex-1 space-y-tight overflow-y-auto pr-1">
            {loading ? (
              <AcademyListSkeleton />
            ) : sorted.length === 0 ? (
              <div className="py-14 text-center">
                <AppIcon name="school" className="text-3xl text-outline" />
                <p className="mt-3 font-headline text-sm text-muted">{t("emptyRoster")}</p>
              </div>
            ) : (
              sorted.map((player) => (
                <AcademyPlayerRow
                  key={player.id}
                  player={player}
                  selected={player.id === selectedId}
                  onSelect={() => setSelectedId(player.id)}
                />
              ))
            )}
          </div>
        </GlassPanel>

        <GlassPanel className="lg:sticky lg:top-4 lg:max-h-[calc(100dvh-140px)] lg:overflow-y-auto">
          {!selected ? (
            <>
              <div className="py-16 text-center">
                <AppIcon name="person" className="text-3xl text-outline" />
                <p className="mt-3 font-headline text-sm text-muted">{t("pickHint")}</p>
                <p className="mt-1 font-headline text-xs text-outline">{t("fogHint")}</p>
              </div>
              {hall.length ? (
                <div className="border-t border-outline-variant/15 pt-panel">
                  <div className="flex items-center gap-2">
                    <AppIcon name="emoji_events" className="text-[14px] text-primary/80" />
                    <KickerLabel>{t("hall.title")}</KickerLabel>
                  </div>
                  <ul className="mt-tight space-y-tight">
                    {hall.slice(0, 3).map((entry) => (
                      <li
                        key={entry.id}
                        className="flex items-center justify-between gap-3 rounded-xl bg-surface-container/60 px-tight py-2"
                      >
                        <div className="min-w-0">
                          <div className="truncate font-headline text-body font-bold text-on-surface">
                            {entry.name}
                          </div>
                          <div className="font-label text-kicker uppercase tracking-[0.12em] text-outline">
                            {entry.position ?? "—"} · {t("hall.season", { season: entry.promotedSeason })}
                          </div>
                        </div>
                        <div className="shrink-0 font-label text-kicker tabular-nums text-on-surface-variant">
                          {t("hall.appsGoals", { apps: entry.appearances, goals: entry.goals })}
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </>
          ) : (
            <div className="flex flex-col gap-section">
              <div className="flex flex-col gap-gutter sm:flex-row">
                <div className="flex h-24 w-24 shrink-0 items-center justify-center rounded-2xl border border-primary/20 bg-primary/10 font-headline text-2xl font-black text-primary">
                  {initialsOf(selected.name)}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="truncate font-headline text-2xl font-black leading-none tracking-tight text-on-surface">
                      {selected.name}
                    </h2>
                    <span className="rounded-full border border-outline-variant/25 px-2 py-0.5 font-label text-kicker tabular-nums text-outline">
                      {"#" + String(selected.id).padStart(8, "0")}
                    </span>
                  </div>
                  <div className="mt-panel grid grid-cols-3 gap-x-gutter">
                    <MetaCell label={t("age")}>
                      {tCommon("ageFormat", { y: selected.age, d: selected.ageDays })}
                    </MetaCell>
                    <MetaCell label={t("awarenessLabel")}>
                      {selected.awareness + "/" + (selected.isGoalkeeper ? 9 : 10)}
                    </MetaCell>
                    <MetaCell label={t("player.potential")}>
                      {selected.potentialTier
                        ? t(`potentialTiers.${selected.potentialTier}`)
                        : t("potentialUnknown")}
                    </MetaCell>
                  </div>
                </div>
              </div>


              <div>
                <div className="mb-tight flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-headline text-body font-bold text-on-surface">
                    {t("skills")}
                  </h3>
                  <FogLegend />
                </div>
                <AcademySkillGrid
                  skills={selected.skills}
                  isGoalkeeper={selected.isGoalkeeper}
                  nameOf={(key) => tSkills(key)}
                />
              </div>

              {selected.lastTraining ? (
                <div className="rounded-xl bg-surface-container/60 px-tight py-2 font-label text-kicker uppercase tracking-[0.12em] text-outline">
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
        </GlassPanel>
      </div>


      {toast ? <Toast kind={toast.kind} text={toast.text} /> : null}
    </div>
  );
}

export default SquadPage;
