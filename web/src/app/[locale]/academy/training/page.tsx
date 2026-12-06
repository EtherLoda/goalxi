"use client";

import clsx from "clsx";
import Link from "next/link";
import { Suspense, useCallback, useEffect, useMemo, useState, type DragEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import { AppIcon } from "@/components/icons/AppIcon";
import { OwnTeamOnlyNotice, useOwnTeamAccess } from "@/components/OwnTeamOnlyNotice";
import {
  api,
  type AcademyPlayer,
  type AcademyTrainingState,
  type YouthTrainingFocus,
} from "@/lib/api";
import { AcademyFoundPanel } from "@/components/academy/AcademyFound";
import { AcademyListSkeleton, AcademyPlayerRow } from "@/components/academy/AcademyPlayerList";
import { AcademyLoading, Toast } from "@/components/academy/AcademyUi";
import { buildCoachTrainingNote } from "@/components/academy/coach-training-note";
import { ExposureRing } from "@/components/training/ExposureRing";
import { GlassPanel } from "@/components/ui/GlassPanel";
import { KickerLabel } from "@/components/ui/KickerLabel";
import { coachLevelColorClass, coachLevelLabel } from "@/lib/coach-level";
import { displayPlayerName, playerInitials } from "@/lib/player-name";

const SLOT_COUNT = 3;
const YOUTH_FULL_MATCH_MINUTES = 90;
const STAFF_PORTRAIT_BASE_URL = (process.env.NEXT_PUBLIC_STAFF_PORTRAIT_BASE_URL ?? "").replace(/\/+$/, "");
const TRAINING_FOCUSES: readonly YouthTrainingFocus[] = [
  "physical",
  "attacking",
  "defending",
  "goalkeeper",
];

function isEligibleForFocus(player: AcademyPlayer, focus: YouthTrainingFocus): boolean {
  if (focus === "goalkeeper") return player.isGoalkeeper;
  if (focus === "attacking") return !player.isGoalkeeper;
  return true;
}

function initialsOf(name: string, latinName?: string | null): string {
  return playerInitials(name, latinName);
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
  const tSeniorTraining = useTranslations("training");
  const tSkills = useTranslations("squad.skills");
  const locale = useLocale();
  const { isOwnTeam } = useOwnTeamAccess();

  const [hasAcademy, setHasAcademy] = useState<boolean | null>(null);
  const [state, setState] = useState<AcademyTrainingState | null>(null);
  const [players, setPlayers] = useState<AcademyPlayer[]>([]);
  /** Draft slot list; index = slot number, null = empty. */
  const [draft, setDraft] = useState<(number | null)[]>([null, null, null]);
  const [focusDraft, setFocusDraft] = useState<YouthTrainingFocus>("physical");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [dragPlayerId, setDragPlayerId] = useState<number | null>(null);
  const [isDragOverCard, setIsDragOverCard] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [activeNotePlayerId, setActiveNotePlayerId] = useState<number | null>(null);
  const [readNoteIds, setReadNoteIds] = useState<Set<number>>(() => new Set());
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
    setFocusDraft(board.trainingFocus ?? "physical");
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
  }, [isOwnTeam, load, t]);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(id);
  }, [toast]);

  const byId = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);
  const trainingFocus: YouthTrainingFocus = focusDraft;
  const draftIds = draft.filter((id): id is number => id !== null);
  const hasIncompatibleSlot = draftIds.some((id) => {
    const p = byId.get(id);
    return p ? !isEligibleForFocus(p, focusDraft) : false;
  });
  const dirty = state
    ? focusDraft !== (state.trainingFocus ?? "physical") || !sameSet(draftIds, state.slots)
    : false;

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

  const checkEligible = (id: number): boolean => {
    const player = byId.get(id);
    if (!player) return false;
    if (isEligibleForFocus(player, trainingFocus)) return true;
    setToast({
      kind: "error",
      text:
        trainingFocus === "goalkeeper"
          ? t("training.focusGkOnly")
          : t("training.focusOutfieldOnly"),
    });
    return false;
  };

  const putInSlotWith = (slot: number, id: number) => {
    if (!checkEligible(id)) return;
    setDraft((prev) => {
      const next = prev.map((x) => (x === id ? null : x));
      next[slot] = id;
      return next;
    });
    setSelectedId(null);
  };

  const putInSlot = (slot: number) => {
    if (selectedId === null) {
      setToast({ kind: "error", text: t("training.pickPlayer") });
      return;
    }
    putInSlotWith(slot, selectedId);
  };

  const toggleSelected = (id: number) => {
    const at = draft.indexOf(id);
    if (at >= 0) {
      setSelectedId(id);
      return;
    }
    if (!checkEligible(id)) return;
    const empty = draft.indexOf(null);
    if (empty >= 0 && selectedId === id) {
      putInSlotWith(empty, id);
      return;
    }
    setSelectedId(id);
  };

  const removeFromSlot = (slot: number) =>
    setDraft((prev) => prev.map((id, i) => (i === slot ? null : id)));

  const changeFocus = (nextFocus: YouthTrainingFocus) => {
    if (nextFocus === focusDraft) return;
    setFocusDraft(nextFocus);
    setSelectedId(null);
  };

  const handleDragStart = (event: DragEvent<HTMLDivElement>, id: number) => {
    setDragPlayerId(id);
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", String(id));
  };

  const handleDragEnd = () => {
    setDragPlayerId(null);
    setIsDragOverCard(false);
  };

  const handleDropOnSlot = (event: DragEvent<HTMLElement>, slot: number) => {
    event.preventDefault();
    event.stopPropagation();
    const raw = event.dataTransfer.getData("text/plain");
    const parsed = Number(raw);
    const id = Number.isInteger(parsed) && parsed > 0 ? parsed : dragPlayerId;
    setIsDragOverCard(false);
    setDragPlayerId(null);
    if (id !== null && byId.has(id)) {
      putInSlotWith(slot, id);
    }
  };

  const handleDropOnCard = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    const raw = event.dataTransfer.getData("text/plain");
    const parsed = Number(raw);
    const id = Number.isInteger(parsed) && parsed > 0 ? parsed : dragPlayerId;
    setIsDragOverCard(false);
    setDragPlayerId(null);
    if (id === null || !byId.has(id)) return;
    if (draft.includes(id)) return;
    const empty = draft.indexOf(null);
    if (empty >= 0) {
      putInSlotWith(empty, id);
    }
  };

  const save = async () => {
    if (hasIncompatibleSlot) {
      setToast({
        kind: "error",
        text:
          focusDraft === "goalkeeper"
            ? t("training.focusGkOnly")
            : t("training.focusOutfieldOnly"),
      });
      return;
    }
    setBusy(true);
    try {
      const res = await api.academy.setSlots(draftIds, focusDraft);
      setState((prev) =>
        prev ? { ...prev, slots: res.slots, trainingFocus: res.trainingFocus } : prev,
      );
      setDraft(toDraft(res.slots));
      setFocusDraft(res.trainingFocus);
      setToast({ kind: "success", text: t("saved") });
    } catch (err) {
      setToast({ kind: "error", text: err instanceof Error ? err.message : t("errors.save") });
    } finally {
      setBusy(false);
    }
  };

  if (!isOwnTeam) {
    return <OwnTeamOnlyNotice message={t("ownTeamOnly")} />;
  }
  if (!loading && hasAcademy === false) return <AcademyFoundPanel onFounded={load} />;

  const coach = state?.coach ?? null;
  const coachPortraitUrl =
    coach?.portraitKey && STAFF_PORTRAIT_BASE_URL
      ? `${STAFF_PORTRAIT_BASE_URL}/360/${coach.portraitKey}.webp`
      : null;
  const language: "zh" | "en" = locale === "zh" ? "zh" : "en";
  const latestUpdate = state?.latestUpdate ?? null;
  const activeNoteEntry =
    latestUpdate?.entries.find((entry) => entry.playerId === activeNotePlayerId) ?? null;

  const currentWeekMinutesByPlayer = new Map<number, number>();
  if (state) {
    const currentWeekGroup = state.history.find(
      (group) => group.season === state.season && group.week === state.week,
    );
    if (currentWeekGroup) {
      for (const row of currentWeekGroup.rows) {
        currentWeekMinutesByPlayer.set(row.playerId, row.exposureMinutes);
      }
    }
    if (
      latestUpdate &&
      latestUpdate.season === state.season &&
      latestUpdate.week === state.week
    ) {
      for (const entry of latestUpdate.entries) {
        if (!currentWeekMinutesByPlayer.has(entry.playerId)) {
          currentWeekMinutesByPlayer.set(entry.playerId, entry.exposureMinutes);
        }
      }
    }
  }

  const openNote = (playerId: number) => {
    setActiveNotePlayerId((current) => (current === playerId ? null : playerId));
    setReadNoteIds((prev) => {
      if (prev.has(playerId)) return prev;
      const next = new Set(prev);
      next.add(playerId);
      return next;
    });
  };

  return (
    <div className="mx-auto flex w-full max-w-[1040px] flex-col gap-5 p-4 md:p-6">
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[320px_minmax(0,1fr)] xl:grid-cols-[340px_minmax(0,1fr)]">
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
                const eligible = isEligibleForFocus(player, trainingFocus);
                return (
                  <div
                    key={player.id}
                    draggable={at < 0 && eligible}
                    onDragStart={(event) => {
                      if (at >= 0 || !eligible) {
                        event.preventDefault();
                        return;
                      }
                      handleDragStart(event, player.id);
                    }}
                    onDragEnd={handleDragEnd}
                    className={clsx(
                      "relative transition-opacity",
                      !eligible
                        ? "opacity-45"
                        : at >= 0
                          ? "opacity-80"
                          : "cursor-grab active:cursor-grabbing",
                    )}
                  >
                    <AcademyPlayerRow
                      player={player}
                      selected={player.id === selectedId}
                      onSelect={() => toggleSelected(player.id)}
                    />
                    {at >= 0 ? (
                      <span className="pointer-events-none absolute right-8 top-1/2 -translate-y-1/2 rounded bg-primary/15 px-1.5 py-0.5 font-label text-[9px] font-semibold uppercase tracking-wide text-primary">
                        {t("training.assigned")}
                      </span>
                    ) : null}
                  </div>
                );
              })
            )}
          </div>
        </GlassPanel>

        <div className="flex min-w-0 flex-col gap-5">
          {/* Coach + 3 slots (modeled after senior training coach card, max 1 youth coach) */}
          <GlassPanel size="sm" className="overflow-visible">
            <div className="flex flex-wrap items-start justify-between gap-3 pb-4">
              <div>
                <div className="flex items-center gap-2">
                  <KickerLabel>{t("slots")}</KickerLabel>
                  <span className="rounded bg-surface-container-high px-1.5 py-0.5 font-label text-[10px] tabular-nums text-on-surface-variant">
                    {coach ? "1/1" : "0/1"}
                  </span>
                </div>
                <p className="mt-1 text-label text-on-surface-variant">{t("slotsHint")}</p>
              </div>
              <div className="flex items-center gap-2">
                {dirty ? (
                  <>
                    <span className="rounded-full border border-signal-amber/25 bg-signal-amber/10 px-2 py-1 font-label text-[10px] text-signal-amber">
                      {t("training.dirty")}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        if (!state) return;
                        setDraft(toDraft(state.slots));
                        setFocusDraft(state.trainingFocus ?? "physical");
                      }}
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

            <div
              onDragOver={(event) => {
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";
                if (!isDragOverCard) setIsDragOverCard(true);
              }}
              onDragLeave={() => setIsDragOverCard(false)}
              onDrop={handleDropOnCard}
              className={clsx(
                "relative grid grid-cols-1 overflow-hidden rounded-2xl border bg-surface-container-low/55 transition-all md:grid-cols-[152px_minmax(0,1fr)]",
                isDragOverCard
                  ? "border-primary/60 ring-2 ring-primary/20"
                  : "border-white/[0.06] hover:border-white/[0.12]",
              )}
            >
              <div className="pointer-events-none absolute inset-x-0 top-0 z-10 h-[2px] bg-primary opacity-80" />

              {/* Full-height left coach column: flush portrait on top, name + level below */}
              {coach ? (
                <div className="flex flex-col border-b border-white/[0.06] bg-surface-container-lowest/60 md:border-b-0 md:border-r">
                  <div className="relative min-h-[168px] w-full flex-1 overflow-hidden bg-surface-container">
                    {coachPortraitUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={coachPortraitUrl}
                        srcSet={
                          `${STAFF_PORTRAIT_BASE_URL}/96/${coach.portraitKey}.webp 96w, ` +
                          `${STAFF_PORTRAIT_BASE_URL}/360/${coach.portraitKey}.webp 360w`
                        }
                        sizes="152px"
                        alt={coach.name}
                        className="absolute inset-0 h-full w-full object-cover object-top"
                      />
                    ) : (
                      <span className="flex h-full w-full items-center justify-center font-headline text-2xl font-black text-primary">
                        {initialsOf(coach.name)}
                      </span>
                    )}
                  </div>
                  <div className="shrink-0 border-t border-white/[0.06] bg-surface-container-lowest/90 px-3 py-2 text-center">
                    <h3 className="truncate font-headline text-xs font-bold text-on-surface">
                      {coach.name}
                    </h3>
                    <div className={clsx("mt-0.5 font-label text-[11px] font-black tracking-wide", coachLevelColorClass(coach.level))}>
                      {coachLevelLabel(coach.level)}
                    </div>
                  </div>
                </div>
              ) : (
                <Link
                  href={"/" + locale + "/academy/staff"}
                  className="flex min-h-[180px] flex-col items-center justify-center gap-2 border-b border-dashed border-outline-variant/25 bg-surface-container-lowest/35 p-4 text-center transition-colors hover:bg-accent/[0.03] md:border-b-0 md:border-r"
                >
                  <span className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/[0.06] bg-surface-container text-on-surface-variant">
                    <AppIcon name="school" className="text-xl" />
                  </span>
                  <span className="font-headline text-xs font-bold text-on-surface">
                    {t("training.goStaff")}
                  </span>
                  <span className="text-[10px] leading-snug text-on-surface-variant/70">
                    {t("training.noCoachHint")}
                  </span>
                </Link>
              )}

              {/* Right area: 4-category focus selector (independent of coach) + 3 training slots */}
              <div className="flex min-w-0 flex-col p-3.5 sm:p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-white/[0.06] bg-surface-container-lowest/70 p-1">
                    {TRAINING_FOCUSES.map((focus) => {
                      const active = trainingFocus === focus;
                      return (
                        <button
                          key={focus}
                          type="button"
                          disabled={busy}
                          onClick={() => changeFocus(focus)}
                          aria-pressed={active}
                          className={clsx(
                            "rounded-md px-2.5 py-1 font-label text-[10px] font-bold transition-colors disabled:opacity-50",
                            active
                              ? "bg-primary text-on-primary"
                              : "text-on-surface-variant hover:text-on-surface",
                          )}
                        >
                          {t(`training.focuses.${focus}`)}
                        </button>
                      );
                    })}
                  </div>
                  <span className="shrink-0 font-label text-[10px] tabular-nums text-on-surface-variant">
                    {draftIds.length}/{SLOT_COUNT}
                  </span>
                </div>

                <div className="mt-2 flex items-center gap-2 rounded-lg border border-white/[0.05] bg-surface-container-lowest/55 px-2.5 py-1.5">
                  <span className="shrink-0 font-label text-[9px] font-bold uppercase tracking-[0.12em] text-outline">
                    {t("training.focusLabel")}
                  </span>
                  <span className="truncate text-[11px] font-medium text-on-surface-variant">
                    {t(`training.focusSkills.${trainingFocus}`)}
                  </span>
                </div>

                {/* 3 training slots — mirrors senior training slot cards */}
                <div className="mt-3 grid flex-1 grid-cols-3 gap-2">
                  {draft.map((id, slot) => {
                    const player = id !== null ? byId.get(id) : undefined;
                    const changed = state ? state.slots[slot] !== (id ?? undefined) : false;
                    if (!player) {
                      return (
                        <button
                          key={slot}
                          type="button"
                          onClick={() => putInSlot(slot)}
                          onDragOver={(event) => {
                            event.preventDefault();
                            event.dataTransfer.dropEffect = "move";
                          }}
                          onDrop={(event) => handleDropOnSlot(event, slot)}
                          className="flex min-h-[120px] flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-outline-variant/25 text-on-surface-variant/55 transition-colors hover:border-accent/35 hover:bg-accent/[0.03] hover:text-accent"
                        >
                          <AppIcon name="add" className="text-lg" />
                          <span className="px-1 text-[9px] leading-tight">
                            {selectedId !== null ? t("training.assignSelected") : t("training.emptySlot")}
                          </span>
                        </button>
                      );
                    }
                    const incompatible = !isEligibleForFocus(player, trainingFocus);
                    const exposureMinutes = currentWeekMinutesByPlayer.get(player.id) ?? 0;
                    const exposure = Math.min(1, exposureMinutes / YOUTH_FULL_MATCH_MINUTES);
                    return (
                      <div
                        key={slot}
                        onClick={() => selectedId !== null && selectedId !== player.id && putInSlot(slot)}
                        onDragOver={(event) => {
                          event.preventDefault();
                          event.dataTransfer.dropEffect = "move";
                        }}
                        onDrop={(event) => handleDropOnSlot(event, slot)}
                        className={clsx(
                          "group relative flex min-h-[120px] flex-col items-center justify-center rounded-xl border p-2 text-center transition-colors",
                          incompatible
                            ? "border-error/45 bg-error/10"
                            : changed
                              ? "border-primary/40 bg-primary/10"
                              : "border-white/[0.06] bg-surface-container-lowest/70",
                          selectedId !== null && selectedId !== player.id && "cursor-pointer hover:border-accent/35",
                        )}
                      >
                        <span
                          className={clsx(
                            "flex h-14 w-14 items-center justify-center rounded-lg font-headline text-title font-bold",
                            incompatible
                              ? "bg-error/20 text-error"
                              : changed
                                ? "bg-primary/20 text-primary"
                                : "bg-surface-container text-on-surface",
                          )}
                        >
                          {initialsOf(player.name, player.latinName)}
                        </span>
                        <span className="mt-1 w-full truncate text-[10px] font-semibold text-on-surface">
                          {displayPlayerName(player, language)}
                        </span>
                        {incompatible ? (
                          <span className="mt-2 rounded bg-error/20 px-1.5 py-0.5 font-label text-[9px] font-semibold text-error">
                            {t("training.focusIncompatible")}
                          </span>
                        ) : (
                          <ExposureRing
                            exposure={exposure}
                            minutes={exposureMinutes}
                            maxMinutes={YOUTH_FULL_MATCH_MINUTES}
                            label={tSeniorTraining("progressShort")}
                          />
                        )}
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation();
                            removeFromSlot(slot);
                          }}
                          className={clsx(
                            "absolute -right-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full border border-error/30 bg-surface-container text-error transition-opacity",
                            incompatible ? "opacity-100" : "opacity-0 group-hover:opacity-100",
                          )}
                          aria-label={t("training.remove")}
                        >
                          <AppIcon name="close" className="text-[10px]" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </GlassPanel>

          {/* Latest week coach report: name chips only; click to read coach commentary */}
          <GlassPanel size="sm" className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 px-1 pt-0.5">
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent/10 text-accent">
                  <AppIcon name="trending_up" className="text-lg" />
                </span>
                <div>
                  <h2 className="font-headline text-title font-bold text-on-surface">
                    {t("training.latestTitle")}
                  </h2>
                  <p className="text-label text-on-surface-variant">
                    {t("training.latestHint")}
                  </p>
                </div>
              </div>
              {latestUpdate ? (
                <span className="rounded bg-surface-container-high px-2 py-0.5 font-label text-[10px] font-bold uppercase tracking-wider text-primary/85">
                  {t("training.week", {
                    season: latestUpdate.season,
                    week: latestUpdate.week,
                  })}
                </span>
              ) : null}
            </div>

            <div className="mt-3">
              {loading ? (
                <div className="h-24 animate-pulse rounded-xl bg-surface-container-low" />
              ) : !latestUpdate || latestUpdate.entries.length === 0 ? (
                <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-outline-variant/25 bg-surface-container-low/40 px-6 py-8 text-center">
                  <span className="flex h-10 w-10 items-center justify-center rounded-full bg-surface-container text-on-surface-variant">
                    <AppIcon name="history" className="text-lg" />
                  </span>
                  <p className="font-headline text-sm text-on-surface-variant">
                    {t("training.noLatestUpdate")}
                  </p>
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap gap-2">
                    {latestUpdate.entries.map((entry) => {
                      const active = activeNotePlayerId === entry.playerId;
                      const unread = !readNoteIds.has(entry.playerId);
                      const label = entry.playerName
                        ? displayPlayerName(
                            { name: entry.playerName, latinName: entry.latinName },
                            language,
                          )
                        : t("training.left");

                      return (
                        <button
                          key={entry.playerId}
                          type="button"
                          onClick={() => openNote(entry.playerId)}
                          aria-expanded={active}
                          className={clsx(
                            "inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 font-headline text-sm font-bold transition-colors",
                            active
                              ? "border-primary/60 bg-primary/15 text-primary"
                              : "border-white/[0.08] bg-surface-container-lowest/60 text-on-surface hover:border-primary/35 hover:bg-surface-container-low/80",
                          )}
                        >
                          <span>{label}</span>
                          {unread ? (
                            <span
                              aria-hidden="true"
                              className="h-1.5 w-1.5 rounded-full bg-primary"
                            />
                          ) : null}
                        </button>
                      );
                    })}
                  </div>

                  {activeNoteEntry ? (
                    <div className="mt-3 flex items-start gap-3 rounded-xl border border-primary/20 bg-surface-container-lowest/75 p-4">
                      <div className="h-11 w-11 shrink-0 overflow-hidden rounded-lg border border-primary/25 bg-primary/10">
                        {coach && coachPortraitUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={coachPortraitUrl}
                            srcSet={
                              `${STAFF_PORTRAIT_BASE_URL}/96/${coach.portraitKey}.webp 96w, ` +
                              `${STAFF_PORTRAIT_BASE_URL}/360/${coach.portraitKey}.webp 360w`
                            }
                            sizes="44px"
                            alt={coach.name}
                            className="h-full w-full object-cover object-top"
                          />
                        ) : (
                          <span className="flex h-full w-full items-center justify-center text-primary">
                            <AppIcon name="school" className="text-lg" />
                          </span>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="font-headline text-xs font-bold text-on-surface">
                            {coach ? coach.name : t("training.assistantNote")}
                          </span>
                          {coach ? (
                            <span className="rounded bg-primary/10 px-1.5 py-0.5 font-label text-[9px] font-bold text-primary">
                              {t("training.coachCard")}
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-1.5 font-body text-sm leading-relaxed text-on-surface/95">
                          {buildCoachTrainingNote({
                            season: latestUpdate.season,
                            week: latestUpdate.week,
                            entry: activeNoteEntry,
                            displayName: activeNoteEntry.playerName
                              ? displayPlayerName(
                                  {
                                    name: activeNoteEntry.playerName,
                                    latinName: activeNoteEntry.latinName,
                                  },
                                  language,
                                )
                              : t("training.left"),
                            skillName: (key) => tSkills(key),
                            locale: language,
                          })}
                        </p>
                      </div>
                    </div>
                  ) : null}
                </>
              )}
            </div>
          </GlassPanel>
        </div>
      </div>

      {toast ? <Toast kind={toast.kind} text={toast.text} /> : null}
    </div>
  );
}

export default TrainingPage;
