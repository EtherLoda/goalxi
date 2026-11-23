"use client";

import clsx from "clsx";
import Link from "next/link";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { AppIcon } from "@/components/icons/AppIcon";
import {
  api,
  type AcademyPlayer,
  type AcademyTrainingSlotRow,
  type AcademyTrainingState,
} from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import { AcademyFoundPanel } from "@/components/academy/AcademyFound";
import { AcademyListSkeleton, AcademyPlayerRow } from "@/components/academy/AcademyPlayerList";
import { AcademyLoading, Toast } from "@/components/academy/AcademyUi";
import { GlassPanel } from "@/components/ui/GlassPanel";
import { KickerLabel } from "@/components/ui/KickerLabel";
import { SKILL_LEVELS } from "@/lib/scout-narrative";

const SLOT_COUNT = 3;
const FULL_MATCH = 90;

function initialsOf(name: string): string {
  return name
    .split(" ")
    .map((part) => part.charAt(0))
    .slice(0, 2)
    .join("")
    .toUpperCase();
}


function sameSet(a: number[], b: number[]) {
  return a.length === b.length && a.every((id) => b.includes(id));
}

function TrainingPage() {
  return (
    <Suspense fallback={<AcademyLoading />}>
      <TrainingInner />
    </Suspense>
  );
}

function TrainingInner() {
  const t = useTranslations("youth.academy");
  const tSkills = useTranslations("squad.skills");
  const locale = useLocale();
  const search = useSearchParams();
  const { team } = useAuth();
  const teamIdFromQuery = search.get("team");
  const isOwnTeam = !teamIdFromQuery || teamIdFromQuery === team?.id;

  const [hasAcademy, setHasAcademy] = useState<boolean | null>(null);
  const [state, setState] = useState<AcademyTrainingState | null>(null);
  const [players, setPlayers] = useState<AcademyPlayer[]>([]);
  /** Draft slot list; index = slot number, null = empty. */
  const [draft, setDraft] = useState<(number | null)[]>([null, null, null]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  const toDraft = (slots: number[]) =>
    Array.from({ length: SLOT_COUNT }, (_, i) => slots[i] ?? null);

  const load = useCallback(async () => {
    const ov = await api.academy.overview();
    if (!ov.academy) {
      setHasAcademy(false);
      return;
    }
    setHasAcademy(true);
    const [board, roster] = await Promise.all([api.academy.training(), api.academy.players()]);
    setState(board);
    setPlayers(roster);
    setDraft(toDraft(board.slots));
  }, []);

  useEffect(() => {
    if (!isOwnTeam) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    load()
      .catch((err: unknown) => {
        if (!cancelled) setToast({ kind: "error", text: err instanceof Error ? err.message : t("errors.load") });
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

  const byId = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);
  const draftIds = draft.filter((id): id is number => id !== null);
  const dirty = state ? !sameSet(draftIds, state.slots) : false;

  // Slotted players first, then by age (closest to ageing out on top).
  const sorted = useMemo(() => {
    return [...players].sort((a, b) => {
      const sa = draft.indexOf(a.id);
      const sb = draft.indexOf(b.id);
      if ((sa >= 0) !== (sb >= 0)) return sa >= 0 ? -1 : 1;
      if (sa >= 0 && sb >= 0) return sa - sb;
      return b.age - a.age || b.ageDays - a.ageDays;
    });
  }, [players, draft]);

  const putInSlot = (slot: number) => {
    if (selectedId === null) {
      setToast({ kind: "error", text: t("training.pickPlayer") });
      return;
    }
    setDraft((prev) => {
      const next = prev.map((id) => (id === selectedId ? null : id));
      next[slot] = selectedId;
      return next;
    });
    setSelectedId(null);
  };

  const toggleSelected = (id: number) => {
    // Clicking a slotted player removes him; clicking a free one fills the first empty slot.
    const at = draft.indexOf(id);
    if (at >= 0) {
      setSelectedId(id);
      return;
    }
    const empty = draft.indexOf(null);
    if (empty >= 0 && selectedId === id) {
      putInSlotWith(empty, id);
      return;
    }
    setSelectedId(id);
  };

  const putInSlotWith = (slot: number, id: number) => {
    setDraft((prev) => {
      const next = prev.map((x) => (x === id ? null : x));
      next[slot] = id;
      return next;
    });
    setSelectedId(null);
  };

  const removeFromSlot = (slot: number) =>
    setDraft((prev) => prev.map((id, i) => (i === slot ? null : id)));

  const save = async () => {
    setBusy(true);
    try {
      const res = await api.academy.setSlots(draftIds);
      setState((prev) => (prev ? { ...prev, slots: res.slots } : prev));
      setDraft(toDraft(res.slots));
      setToast({ kind: "success", text: t("saved") });
    } catch (err) {
      setToast({ kind: "error", text: err instanceof Error ? err.message : t("errors.save") });
    } finally {
      setBusy(false);
    }
  };

  if (!isOwnTeam) {
    return (
      <div className="mx-auto max-w-6xl px-6 py-6 sm:px-8">
        <p className="font-headline text-sm text-on-surface-variant">{t("ownTeamOnly")}</p>
      </div>
    );
  }
  if (!loading && hasAcademy === false) return <AcademyFoundPanel onFounded={load} />;

  const coach = state?.coach ?? null;
  const language = locale === "zh" ? "zh" : "en";
  const levelLabel = (v: number | null) =>
    v === null ? "?" : (SKILL_LEVELS[Math.floor(v)]?.[language] ?? String(Math.floor(v)));

  return (
    <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-5 p-4 md:p-6">

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[320px_minmax(0,1fr)] xl:grid-cols-[360px_minmax(0,1fr)]">
        {/* Roster */}
        <GlassPanel size="sm" className="flex h-[420px] flex-col lg:sticky lg:top-4 lg:h-[620px]">
          <div className="mb-tight flex items-baseline gap-2 px-1">
            <KickerLabel>{t("roster")}</KickerLabel>
            <span className="font-label text-kicker tabular-nums text-outline">{players.length}</span>
          </div>
          <div className="custom-scrollbar min-h-0 flex-1 space-y-tight overflow-y-auto pr-1">
            {loading ? (
              <AcademyListSkeleton />
            ) : (
              sorted.map((player) => {
                const at = draft.indexOf(player.id);
                return (
                  <div key={player.id} className="relative">
                    <AcademyPlayerRow
                      player={player}
                      selected={player.id === selectedId}
                      onSelect={() => toggleSelected(player.id)}
                    />
                    {at >= 0 ? (
                      <span className="pointer-events-none absolute right-8 top-1/2 -translate-y-1/2 rounded bg-primary/15 px-1.5 py-0.5 font-label text-[9px] font-semibold uppercase tracking-wide text-primary">
                        {t("training.inSlot", { n: at + 1 })}
                      </span>
                    ) : null}
                  </div>
                );
              })
            )}
          </div>
        </GlassPanel>

        <div className="flex min-w-0 flex-col gap-5">
          {/* Slots + coach */}
          <GlassPanel>
            <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
              <div>
                <KickerLabel>{t("slots")}</KickerLabel>
                <p className="mt-1 text-label text-on-surface-variant">{t("slotsHint")}</p>
              </div>
              <div className="flex items-center gap-2">
                {dirty ? (
                  <>
                    <span className="font-label text-[10px] text-signal-amber">{t("training.dirty")}</span>
                    <button
                      type="button"
                      onClick={() => state && setDraft(toDraft(state.slots))}
                      className="rounded-lg border border-white/10 px-3 py-1.5 font-label text-[11px] font-bold uppercase tracking-wider text-on-surface-variant transition-colors hover:text-on-surface"
                    >
                      {t("training.reset")}
                    </button>
                  </>
                ) : null}
                <button
                  type="button"
                  disabled={!dirty || busy}
                  onClick={save}
                  className="rounded-lg bg-primary px-3 py-1.5 font-label text-[11px] font-bold uppercase tracking-wider text-on-primary transition-opacity disabled:opacity-40"
                >
                  {t("saveSlots")}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-[minmax(0,1fr)_220px]">
              <div className="grid grid-cols-3 gap-3">
                {draft.map((id, slot) => {
                  const player = id !== null ? byId.get(id) : undefined;
                  const changed = state ? state.slots[slot] !== (id ?? undefined) : false;
                  if (!player) {
                    return (
                      <button
                        key={slot}
                        type="button"
                        onClick={() => putInSlot(slot)}
                        className="flex min-h-[148px] flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-outline-variant/25 text-on-surface-variant/55 transition-colors hover:border-accent/35 hover:bg-accent/[0.03] hover:text-accent"
                      >
                        <AppIcon name="add" className="text-lg" />
                        <span className="font-label text-[9px] uppercase tracking-[0.12em]">
                          {t("training.slotN", { n: slot + 1 })}
                        </span>
                        <span className="px-1 text-[9px] leading-tight">
                          {selectedId !== null ? t("training.assignSelected") : t("training.emptySlot")}
                        </span>
                      </button>
                    );
                  }
                  return (
                    <div
                      key={slot}
                      onClick={() => selectedId !== null && selectedId !== player.id && putInSlot(slot)}
                      className={clsx(
                        "group relative flex min-h-[148px] flex-col items-center justify-center rounded-xl border p-2 text-center transition-colors",
                        changed ? "border-primary/40 bg-primary/10" : "border-white/[0.06] bg-surface-container-lowest/70",
                        selectedId !== null && selectedId !== player.id && "cursor-pointer hover:border-accent/35",
                      )}
                    >
                      <span className="font-label text-[9px] uppercase tracking-[0.12em] text-outline">
                        {t("training.slotN", { n: slot + 1 })}
                      </span>
                      <span
                        className={clsx(
                          "mt-1.5 flex h-14 w-14 items-center justify-center rounded-lg font-headline text-title font-bold",
                          changed ? "bg-primary/20 text-primary" : "bg-surface-container text-on-surface",
                        )}
                      >
                        {initialsOf(player.name)}
                      </span>
                      <span className="mt-1 w-full truncate text-[11px] font-semibold text-on-surface">{player.name}</span>
                      <span className="mt-0.5 font-label text-[9px] uppercase tracking-[0.08em] text-on-surface-variant/70">
                        {(player.position ?? "—") + " · " + player.age}
                      </span>
                      {player.lastTraining?.skillKey ? (
                        <span className="mt-1.5 rounded bg-accent/10 px-1.5 py-0.5 font-label text-[9px] text-accent">
                          {tSkills(player.lastTraining.skillKey)} +{player.lastTraining.tp.toFixed(1)}
                        </span>
                      ) : null}
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          removeFromSlot(slot);
                        }}
                        className="absolute -right-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full border border-error/30 bg-surface-container text-error opacity-0 transition-opacity group-hover:opacity-100"
                        aria-label={t("training.remove")}
                      >
                        <AppIcon name="close" className="text-[10px]" />
                      </button>
                    </div>
                  );
                })}
              </div>

              {/* Coach card */}
              {coach ? (
                <div className="flex flex-col justify-center rounded-xl border border-white/[0.06] bg-surface-container/60 p-4">
                  <KickerLabel>{t("training.coachCard")}</KickerLabel>
                  <div className="mt-2 flex items-center gap-2.5">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/12 font-headline text-[13px] font-black text-primary">
                      {initialsOf(coach.name)}
                    </span>
                    <div className="min-w-0">
                      <div className="truncate font-headline text-body font-bold text-on-surface">{coach.name}</div>
                      <div className="font-label text-kicker uppercase tracking-[0.12em] text-outline">
                        {t("coachLevel", { level: coach.level })}
                      </div>
                    </div>
                  </div>
                  <p className="mt-3 text-[10px] text-on-surface-variant/70">{t("training.coachEffect")}</p>
                </div>
              ) : (
                <Link
                  href={"/" + locale + "/academy/staff"}
                  className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-outline-variant/20 bg-surface-container-lowest/25 p-4 text-center transition-colors hover:border-accent/30 hover:bg-accent/[0.03]"
                >
                  <span className="flex h-10 w-10 items-center justify-center rounded-full border border-white/[0.06] bg-surface-container text-on-surface-variant">
                    <AppIcon name="person" className="text-lg" />
                  </span>
                  <span className="font-headline text-body font-bold text-on-surface">{t("training.goStaff")}</span>
                  <span className="text-[10px] text-on-surface-variant/65">{t("training.noCoachHint")}</span>
                </Link>
              )}
            </div>
          </GlassPanel>

          {/* History */}
          <GlassPanel size="sm" className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 px-2 pt-1">
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent/10 text-accent">
                  <AppIcon name="trending_up" className="text-lg" />
                </span>
                <div>
                  <h2 className="font-headline text-title font-bold text-on-surface">{t("training.historyTitle")}</h2>
                  <p className="text-label text-on-surface-variant">{t("training.historyHint")}</p>
                </div>
              </div>
              {state ? (
                <span className="rounded bg-surface-container-high px-1.5 py-0.5 font-label text-[10px] tabular-nums text-on-surface-variant">
                  {t("training.weeksTrained")} {state.history.length}
                </span>
              ) : null}
            </div>

            <div className="mt-3">
              {loading ? (
                <div className="h-40 animate-pulse rounded-xl bg-surface-container-low" />
              ) : !state || state.history.length === 0 ? (
                <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-outline-variant/25 bg-surface-container-low/40 px-6 py-12 text-center">
                  <span className="flex h-12 w-12 items-center justify-center rounded-full bg-surface-container text-on-surface-variant">
                    <AppIcon name="history" className="text-xl" />
                  </span>
                  <p className="font-headline text-sm text-on-surface-variant">{t("player.noHistory")}</p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <div className="min-w-[600px] space-y-3">
                    {state.history.map((group) => (
                      <div key={group.season + ":" + group.week} className="rounded-xl bg-surface-container-lowest/50">
                        <div className="border-b border-white/[0.06] px-3 py-2 font-label text-[10px] font-black uppercase tracking-[0.16em] text-primary/80">
                          {t("training.week", { season: group.season, week: group.week })}
                        </div>
                        <div className="grid grid-cols-[48px_minmax(0,1.3fr)_minmax(0,1fr)_96px_64px_minmax(0,1fr)] gap-3 px-3 pb-1 pt-2 font-label text-[9px] uppercase tracking-[0.12em] text-outline">
                          <span>{t("slot")}</span>
                          <span>{t("training.player")}</span>
                          <span>{t("training.skill")}</span>
                          <span>{t("training.minutes")}</span>
                          <span className="text-right">{t("training.tp")}</span>
                          <span className="text-right">{t("training.change")}</span>
                        </div>
                        {group.rows.map((row) => (
                          <HistoryRow
                            key={row.playerId + ":" + row.slotIndex}
                            row={row}
                            t={t}
                            skillName={row.skillKey ? tSkills(row.skillKey) : "—"}
                            levelLabel={levelLabel}
                          />
                        ))}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </GlassPanel>
        </div>
      </div>

      {toast ? <Toast kind={toast.kind} text={toast.text} /> : null}
    </div>
  );
}

function HistoryRow({
  row,
  t,
  skillName,
  levelLabel,
}: {
  row: AcademyTrainingSlotRow;
  t: ReturnType<typeof useTranslations>;
  skillName: string;
  levelLabel: (v: number | null) => string;
}) {
  const pct = Math.min(100, Math.round((row.exposureMinutes / FULL_MATCH) * 100));
  const tone = pct >= 80 ? "bg-accent" : pct >= 50 ? "bg-signal-lime" : "bg-signal-amber";
  const leveled =
    row.skillFrom !== null && row.skillTo !== null && Math.floor(row.skillTo) > Math.floor(row.skillFrom);
  return (
    <div className="grid grid-cols-[48px_minmax(0,1.3fr)_minmax(0,1fr)_96px_64px_minmax(0,1fr)] items-center gap-3 border-t border-white/[0.04] px-3 py-2.5">
      <span className="font-label text-[10px] tabular-nums text-outline">#{row.slotIndex + 1}</span>
      <div className="flex min-w-0 items-center gap-2">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-surface-container text-[9px] font-bold text-on-surface-variant">
          {row.playerName ? initialsOf(row.playerName) : "—"}
        </span>
        <span className={clsx("min-w-0 truncate text-[11px] font-semibold", row.playerName ? "text-on-surface" : "text-outline")}>
          {row.playerName ?? t("training.left")}
        </span>
        {row.position ? (
          <span className="shrink-0 font-label text-[9px] uppercase text-on-surface-variant/60">{row.position}</span>
        ) : null}
      </div>
      <span className="min-w-0 truncate text-[10px] text-on-surface-variant">{skillName}</span>
      <span className="flex items-center gap-1.5" title={row.exposureMinutes + " / 90 min"}>
        {row.exposureMinutes > 0 ? (
          <>
            <span className="block h-1.5 w-12 overflow-hidden rounded-full bg-white/10">
              <span className={clsx("block h-full rounded-full", tone)} style={{ width: pct + "%" }} />
            </span>
            <span className="text-[10px] tabular-nums text-on-surface-variant">{row.exposureMinutes}&apos;</span>
          </>
        ) : (
          <span className="text-[10px] text-signal-amber">{t("training.noMatch")}</span>
        )}
      </span>
      <span className="text-right text-[11px] font-bold tabular-nums text-on-surface">
        {row.tp > 0 ? "+" + row.tp.toFixed(1) : "0"}
        {row.capped ? (
          <span className="ml-1 rounded bg-signal-amber/15 px-1 py-px font-label text-[8px] text-signal-amber">
            {t("training.capped")}
          </span>
        ) : null}
      </span>
      <span className="flex justify-end">
        {leveled ? (
          <span className="inline-flex items-center gap-1 rounded-md border border-accent/25 bg-accent/15 px-2 py-0.5 text-[11px] font-medium text-accent">
            <span className="tabular-nums">{levelLabel(row.skillFrom)}</span>
            <span className="text-positive-soft">↑</span>
            <span className="tabular-nums">{levelLabel(row.skillTo)}</span>
          </span>
        ) : (
          <span className="text-[10px] text-outline">—</span>
        )}
      </span>
    </div>
  );
}

export default TrainingPage;
