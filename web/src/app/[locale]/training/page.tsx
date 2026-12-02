"use client";

import { useCallback, useEffect, useMemo, useState, Suspense } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { AppIcon } from "@/components/icons/AppIcon";
import { OwnTeamOnlyNotice, useOwnTeamAccess } from "@/components/OwnTeamOnlyNotice";
import { GlassPanel } from "@/components/ui/GlassPanel";
import { KickerLabel } from "@/components/ui/KickerLabel";
import { SquadPlayerList } from "@/components/squad/SquadPlayerList";
import { SquadPlayerRow } from "@/components/squad/SquadPlayerRow";
import { DEFAULT_SQUAD_SORT, type SquadSort } from "@/components/squad/squad-sort";
import { coachLevelColorClass, coachLevelLabel } from "@/lib/coach-level";
import { conditionLabel } from "@/lib/condition-tone";
import { getSkillTierLabel } from "@/lib/skill-tier";
import { useAuth } from "@/contexts/AuthContext";
import {
  api,
  type CoachAssignment,
  type Player,
  type Staff,
  type TrainingPlayer,
  type TrainingRosterLock,
  type TrainingUpdate,
} from "@/lib/api";

interface ProjectionRow {
  playerId: number;
  playerName: string;
  coachId: string;
  coachName: string;
  coachRole: string;
  trainedSkill: string | null;
  weeks: number | null;
  pending: boolean;
}

interface CoachPlayerWithGK extends CoachAssignment {
  isGoalkeeper: boolean;
  overall?: number;
  recentMatchMinutes?: number;
  exposure?: number;
  trainedSkill?: string | null;
  weeksToNextLevel?: number | null;
  pending?: boolean;
}

const STAFF_ROLE_LABELS: Record<string, { label: string; labelEn: string }> = {
  strength_coach: { label: "力量教练", labelEn: "Strength Coach" },
  psychology_coach: { label: "心理教练", labelEn: "Psychology Coach" },
  technical_coach: { label: "技术教练", labelEn: "Technical Coach" },
  set_piece_coach: { label: "定位球教练", labelEn: "Set Piece Coach" },
  goalkeeper_coach: { label: "门将教练", labelEn: "Goalkeeper Coach" },
};

const COACH_SHORT: Record<string, { zh: string; en: string }> = {
  strength_coach: { zh: "力量", en: "Strength" },
  psychology_coach: { zh: "心理", en: "Psychology" },
  technical_coach: { zh: "技术", en: "Technical" },
  set_piece_coach: { zh: "定位球", en: "Set piece" },
  goalkeeper_coach: { zh: "门将", en: "GK" },
};

const SPECIALIZED_COACH_TYPES = [
  { value: "strength_coach", label: "力量教练", labelEn: "Strength Coach" },
  { value: "technical_coach", label: "技术教练", labelEn: "Technical Coach" },
  { value: "psychology_coach", label: "心理教练", labelEn: "Psychology Coach" },
  { value: "set_piece_coach", label: "定位球教练", labelEn: "Set Piece Coach" },
  { value: "goalkeeper_coach", label: "门将教练", labelEn: "Goalkeeper Coach" },
];

const COACH_SKILLS: Record<string, { value: string; label: string; labelEn: string }[]> = {
  strength_coach: [
    { value: "pace", label: "速度", labelEn: "Pace" },
    { value: "strength", label: "力量", labelEn: "Strength" },
  ],
  technical_coach: [
    { value: "finishing", label: "射门", labelEn: "Finishing" },
    { value: "passing", label: "传球", labelEn: "Passing" },
    { value: "dribbling", label: "盘带", labelEn: "Dribbling" },
    { value: "defending", label: "防守", labelEn: "Defending" },
  ],
  psychology_coach: [
    { value: "positioning", label: "跑位", labelEn: "Positioning" },
    { value: "composure", label: "沉着", labelEn: "Composure" },
  ],
  set_piece_coach: [
    { value: "freeKicks", label: "任意球", labelEn: "Free Kicks" },
    { value: "penalties", label: "点球", labelEn: "Penalties" },
  ],
  goalkeeper_coach: [
    { value: "reflexes", label: "反应", labelEn: "Reflexes" },
    { value: "handling", label: "扑救", labelEn: "Handling" },
    { value: "aerial", label: "高空球", labelEn: "Aerial" },
  ],
};

const MAX_PLAYERS_PER_COACH = 3;
const MAX_SPECIALIZED_COACHES = 2;

const ROLE_THEME: Record<
  string,
  { text: string; bg: string; border: string; bar: string }
> = {
  strength_coach: {
    text: "text-signal-lime",
    bg: "bg-signal-lime/10",
    border: "border-signal-lime/25",
    bar: "bg-signal-lime",
  },
  technical_coach: {
    text: "text-accent",
    bg: "bg-accent/10",
    border: "border-accent/25",
    bar: "bg-accent",
  },
  psychology_coach: {
    text: "text-secondary",
    bg: "bg-secondary/10",
    border: "border-secondary/25",
    bar: "bg-secondary",
  },
  set_piece_coach: {
    text: "text-signal-amber",
    bg: "bg-signal-amber/10",
    border: "border-signal-amber/25",
    bar: "bg-signal-amber",
  },
  goalkeeper_coach: {
    text: "text-signal-pink",
    bg: "bg-signal-pink/10",
    border: "border-signal-pink/25",
    bar: "bg-signal-pink",
  },
};

const getInitials = (name: string) =>
  name
    .split(" ")
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

const formatDate = (dateStr: string) =>
  new Date(dateStr).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });

const formatLockTime = (dateStr: string, locale: string) =>
  new Date(dateStr).toLocaleString(locale === "zh" ? "zh-CN" : "en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

const getSkillLabel = (skillKey: string, locale: string): string => {
  for (const skills of Object.values(COACH_SKILLS)) {
    const skill = skills.find((entry) => entry.value === skillKey);
    if (skill) return locale === "zh" ? skill.label : skill.labelEn;
  }
  return skillKey;
};

const staffPortraitUrl = (staff: Staff) => {
  const base = process.env.NEXT_PUBLIC_STAFF_PORTRAIT_BASE_URL;
  return staff.portraitKey && base ? `${base}/96/${staff.portraitKey}.webp` : null;
};

function HeaderStat({ label, value, tone = "text-on-surface" }: { label: string; value: string | number; tone?: string }) {
  return (
    <div className="flex flex-col items-end gap-0.5">
      <span className={`font-headline text-title font-black leading-none tabular-nums ${tone}`}>{value}</span>
      <span className="font-label text-kicker uppercase tracking-[0.12em] text-outline">{label}</span>
    </div>
  );
}

function WeeklyChangeChip({
  change,
  locale,
}: {
  change: { field: string; oldValue: number; newValue: number };
  locale: string;
}) {
  const fieldKey = change.field.startsWith("skill:") ? change.field.replace("skill:", "") : change.field;
  const isForm = fieldKey === "form";
  const isStamina = fieldKey === "stamina";
  const isUp = change.newValue > change.oldValue;
  const language = locale === "zh" ? "zh" : "en";

  const colorClass = isForm
    ? "bg-signal-amber/15 text-signal-amber border-signal-amber/25"
    : isStamina
      ? "bg-positive/15 text-positive-bright border-positive/25"
      : "bg-accent/15 text-accent border-accent/25";

  const labels: Record<string, { zh: string; en: string }> = {
    stamina: { zh: "体能", en: "Stamina" },
    form: { zh: "状态", en: "Form" },
    pace: { zh: "速度", en: "Pace" },
    strength: { zh: "力量", en: "Strength" },
    finishing: { zh: "射门", en: "Finishing" },
    passing: { zh: "传球", en: "Passing" },
    dribbling: { zh: "盘带", en: "Dribbling" },
    defending: { zh: "防守", en: "Defending" },
    positioning: { zh: "跑位", en: "Positioning" },
    composure: { zh: "冷静", en: "Composure" },
    freeKicks: { zh: "任意球", en: "Free Kicks" },
    penalties: { zh: "点球", en: "Penalties" },
    reflexes: { zh: "反应", en: "Reflexes" },
    handling: { zh: "扑救", en: "Handling" },
    aerial: { zh: "空中", en: "Aerial" },
  };
  const fieldLabel = labels[fieldKey] ?? { zh: fieldKey, en: fieldKey };
  // Skills (0-20), stamina (1-8), and form (1-8) all share SKILL_TIERS.
  const oldLabel = getSkillTierLabel(change.oldValue, language);
  const newLabel = getSkillTierLabel(change.newValue, language);

  return (
    <span className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium ${colorClass}`}>
      <span className="opacity-70">{fieldLabel[language]}</span>
      <span className="tabular-nums">{oldLabel}</span>
      <span className={isUp ? "text-positive-soft" : "text-error"}>{isUp ? "↑" : "↓"}</span>
      <span className="tabular-nums">{newLabel}</span>
    </span>
  );
}

function ProjectionView({
  rows,
  locale,
}: {
  rows: ProjectionRow[];
  locale: string;
}) {
  const t = useTranslations();
  const weekLabel = (row: ProjectionRow) => {
    if (row.pending || !row.trainedSkill) return "—";
    if (row.weeks == null) return t("training.skillMaxed");
    return t("training.weeksToUpgrade", { weeks: row.weeks });
  };

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-3 pb-4">
        <div>
          <div className="flex items-center gap-2">
            <KickerLabel>{t("training.projectionTitle")}</KickerLabel>
            <span className="rounded bg-surface-container-high px-1.5 py-0.5 font-label text-[10px] tabular-nums text-on-surface-variant">
              {rows.length}
            </span>
          </div>
          <p className="mt-1 text-label text-on-surface-variant">
            {t("training.projectionHint")}
          </p>
        </div>
        <span className="rounded-full border border-accent/20 bg-accent/5 px-2 py-1 font-label text-[10px] text-accent">
          {t("training.projectionFull")}
        </span>
      </div>

      {rows.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-outline-variant/25 bg-surface-container-low/40 px-6 py-12 text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-surface-container text-on-surface-variant">
            <AppIcon name="analytics" className="text-xl" />
          </span>
          <p className="font-headline text-title font-bold text-on-surface">
            {t("training.projectionEmpty")}
          </p>
          <p className="max-w-[340px] text-label text-on-surface-variant/75">
            {t("training.projectionEmptyHint")}
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <div className="min-w-[540px]">
            <div className="grid grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)_minmax(0,0.9fr)_78px] gap-3 border-b border-white/[0.06] px-3 pb-2 font-label text-[9px] uppercase tracking-[0.12em] text-outline">
              <span>{t("training.projectionPlayer")}</span>
              <span>{t("training.projectionCoach")}</span>
              <span>{t("training.projectionTarget")}</span>
              <span className="text-right">{t("training.projectionEta")}</span>
            </div>
            {rows.map((row) => {
              const role = STAFF_ROLE_LABELS[row.coachRole] ?? {
                label: row.coachRole,
                labelEn: row.coachRole,
              };
              return (
                <div
                  key={row.playerId}
                  className="grid grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)_minmax(0,0.9fr)_78px] items-center gap-3 border-b border-white/[0.04] px-3 py-2.5 last:border-0"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-surface-container text-[9px] font-bold text-on-surface-variant">
                      {getInitials(row.playerName)}
                    </span>
                    <span className="min-w-0 truncate text-[11px] font-semibold text-on-surface">
                      {row.playerName}
                    </span>
                    {row.pending ? (
                      <span className="shrink-0 rounded bg-signal-amber/15 px-1 py-0.5 font-label text-[8px] text-signal-amber">
                        {t("training.pendingBadge")}
                      </span>
                    ) : null}
                  </div>
                  <span className="min-w-0 truncate text-[10px] text-on-surface-variant">
                    {locale === "zh" ? role.label : role.labelEn}
                  </span>
                  <span className="min-w-0 truncate text-[10px] text-on-surface-variant">
                    {row.trainedSkill
                      ? getSkillLabel(row.trainedSkill, locale)
                      : t("training.randomTraining")}
                  </span>
                  <span
                    className={`text-right text-[11px] font-bold tabular-nums ${row.pending || !row.trainedSkill || row.weeks == null ? "text-on-surface-variant/55" : row.weeks <= 1 ? "text-accent" : row.weeks <= 3 ? "text-signal-lime" : "text-signal-amber"}`}
                  >
                    {weekLabel(row)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function TrainingPageContent() {
  const t = useTranslations();
  const locale = useLocale();
  const { team } = useAuth();
  const { isOwnTeam, authLoading } = useOwnTeamAccess();

  const [staffList, setStaffList] = useState<Staff[]>([]);
  const [players, setPlayers] = useState<Player[]>([]);
  const [trainingPreview, setTrainingPreview] = useState<TrainingPlayer[]>([]);
  const [rosterLock, setRosterLock] = useState<TrainingRosterLock | null>(null);
  const [assignments, setAssignments] = useState<Map<string, CoachAssignment[]>>(new Map());
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  const [editingTrainedSkillCoachId, setEditingTrainedSkillCoachId] = useState<string | null>(null);
  const [newTrainedSkill, setNewTrainedSkill] = useState<string>("");
  const [isUpdatingSkill, setIsUpdatingSkill] = useState(false);

  const [draggedPlayer, setDraggedPlayer] = useState<{ playerId: number; playerName: string; isGoalkeeper: boolean } | null>(null);
  const [dragOverCoachId, setDragOverCoachId] = useState<string | null>(null);
  const [selectedPlayerId, setSelectedPlayerId] = useState<number | null>(null);
  const [sort, setSort] = useState<SquadSort>(DEFAULT_SQUAD_SORT);
  const [workspaceView, setWorkspaceView] = useState<"assign" | "projection">("assign");

  const [pendingAssignments, setPendingAssignments] = useState<Map<string, Set<number>>>(new Map());
  const [pendingRemovals, setPendingRemovals] = useState<
    Map<string, { coachId: string; playerId: number }>
  >(new Map());
  const [notification, setNotification] = useState<{ type: "success" | "error"; message: string } | null>(null);
  const [latestUpdate, setLatestUpdate] = useState<TrainingUpdate | null>(null);

  const [selectedSeason, setSelectedSeason] = useState<number>(1);
  const [selectedWeek, setSelectedWeek] = useState<number>(1);
  const [availableUpdates, setAvailableUpdates] = useState<{ season: number; week: number }[]>([]);
  const [currentGame, setCurrentGame] = useState<{ season: number; week: number }>({ season: 1, week: 1 });

  const pendingKey = (coachId: string, playerId: number) => `${coachId}::${playerId}`;

  const getMaxWeekForSeason = (season: number): number => {
    if (season === currentGame.season) return currentGame.week;
    const seasonUpdates = availableUpdates.filter((update) => update.season === season);
    if (seasonUpdates.length > 0) return Math.max(...seasonUpdates.map((update) => update.week));
    return 11;
  };

  const hasPendingChanges = pendingAssignments.size > 0 || pendingRemovals.size > 0;
  const pendingCount =
    pendingRemovals.size +
    Array.from(pendingAssignments.values()).reduce((sum, set) => sum + set.size, 0);

  useEffect(() => {
    if (!notification) return;
    const timer = setTimeout(() => setNotification(null), 5000);
    return () => clearTimeout(timer);
  }, [notification]);

  useEffect(() => {
    if (!team?.id || !isOwnTeam) return;
    let cancelled = false;

    Promise.all([
      api.staff.getAll(),
      api.training.getWeeklyPoints(),
      api.training.getLatestUpdate(),
      api.training.getAvailableUpdates(),
      api.game.getCurrent(),
      api.training.getRosterLock(),
      api.players.getByTeam(team.id, true),
    ])
      .then(([staff, preview, latest, available, game, lock, roster]) => {
        if (cancelled) return;
        setStaffList(staff);
        setTrainingPreview(preview);
        setPlayers(roster.items);
        setLatestUpdate(latest);
        setAvailableUpdates(available);
        setCurrentGame(game);
        setRosterLock(lock);
        setSelectedSeason(game.season);
        setSelectedWeek(game.week);

        const coachIds = staff.map((member) => member.id);
        Promise.all(coachIds.map((id) => api.staff.getAssignments(id))).then((assignmentLists) => {
          if (cancelled) return;
          const map = new Map<string, CoachAssignment[]>();
          coachIds.forEach((id, index) => map.set(id, assignmentLists[index]));
          setAssignments(map);
        });
      })
      .catch(console.error)
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [team?.id, isOwnTeam]);

  useEffect(() => {
    if (!team?.id || !isOwnTeam) return;
    api.training
      .getUpdateBySeasonWeek(selectedSeason, selectedWeek)
      .then((update) => setLatestUpdate(update))
      .catch(console.error);
  }, [selectedSeason, selectedWeek, team?.id, isOwnTeam]);

  const specializedCoaches = useMemo(
    () =>
      staffList.filter((member) =>
        ["strength_coach", "psychology_coach", "technical_coach", "set_piece_coach", "goalkeeper_coach"].includes(member.role),
      ),
    [staffList],
  );

  const selectedPlayer = useMemo(
    () => players.find((player) => player.id === selectedPlayerId) ?? null,
    [players, selectedPlayerId],
  );

  // What the roster rail shows next to a player: committed or pending.
  const playerCoachMap = useMemo(() => {
    const map = new Map<number, { coachId: string; coachName: string; coachRole: string; pending: boolean }>();
    assignments.forEach((list, coachId) => {
      const coach = staffList.find((member) => member.id === coachId);
      list.forEach((assignment) => {
        if (pendingRemovals.has(pendingKey(coachId, assignment.playerId))) return;
        map.set(assignment.playerId, {
          coachId,
          coachName: coach?.name ?? "",
          coachRole: coach?.role ?? "",
          pending: false,
        });
      });
    });
    pendingAssignments.forEach((playerIds, coachId) => {
      const coach = staffList.find((member) => member.id === coachId);
      playerIds.forEach((playerId) => {
        map.set(playerId, {
          coachId,
          coachName: coach?.name ?? "",
          coachRole: coach?.role ?? "",
          pending: true,
        });
      });
    });
    return map;
  }, [assignments, staffList, pendingAssignments, pendingRemovals]);

  const projectionRows = useMemo<ProjectionRow[]>(() => {
    return Array.from(playerCoachMap.entries())
      .map(([playerId, meta]) => {
        const player = players.find((entry) => entry.id === playerId);
        const preview = trainingPreview.find((entry) => entry.playerId === playerId);
        return {
          playerId,
          playerName: player?.name ?? preview?.playerName ?? String(playerId),
          coachId: meta.coachId,
          coachName: meta.coachName,
          coachRole: meta.coachRole,
          trainedSkill: preview?.trainedSkill ?? null,
          weeks: preview?.weeksToNextLevel ?? null,
          pending: meta.pending,
        };
      })
      .sort((a, b) => a.coachName.localeCompare(b.coachName) || a.playerName.localeCompare(b.playerName));
  }, [playerCoachMap, players, trainingPreview]);

  const totalSlots = specializedCoaches.length * MAX_PLAYERS_PER_COACH;

  const getDisplayedPlayers = useCallback(
    (coachId: string): CoachPlayerWithGK[] => {
      const current = assignments.get(coachId) || [];
      const pendingAddIds = pendingAssignments.get(coachId) || new Set<number>();
      const currentAfterRemovals: CoachPlayerWithGK[] = current
        .filter(
          (assignment) =>
            !pendingRemovals.has(pendingKey(coachId, assignment.playerId)),
        )
        .map((assignment) => {
          const preview = trainingPreview.find((player) => player.playerId === assignment.playerId);
          const roster = players.find((player) => player.id === assignment.playerId);
          return {
            ...assignment,
            isGoalkeeper: preview?.isGoalkeeper || roster?.isGoalkeeper || false,
            overall: roster?.overall,
            recentMatchMinutes: preview?.recentMatchMinutes ?? 0,
            exposure: preview?.exposure ?? 0.2,
            trainedSkill: preview?.trainedSkill ?? null,
            weeksToNextLevel: preview?.weeksToNextLevel ?? null,
          };
        });

      const pendingAsAssignments: CoachPlayerWithGK[] = Array.from(pendingAddIds).map((playerId) => {
        const preview = trainingPreview.find((player) => player.playerId === playerId);
        const roster = players.find((player) => player.id === playerId);
        return {
          id: `pending-${playerId}`,
          playerId,
          coachId,
          playerName: preview?.playerName ?? roster?.name ?? String(playerId),
          trainingCategory: "pending",
          assignedAt: new Date().toISOString(),
          isGoalkeeper: preview?.isGoalkeeper || roster?.isGoalkeeper || false,
          overall: roster?.overall,
          recentMatchMinutes: preview?.recentMatchMinutes ?? 0,
          exposure: preview?.exposure ?? 0.2,
          trainedSkill: preview?.trainedSkill ?? null,
          weeksToNextLevel: preview?.weeksToNextLevel ?? null,
          pending: true,
        };
      });

      return [...currentAfterRemovals, ...pendingAsAssignments];
    },
    [assignments, pendingAssignments, pendingRemovals, trainingPreview, players],
  );

  const handleAssignSelected = (coach: Staff) => {
    if (!selectedPlayer) {
      setNotification({ type: "error", message: t("training.selectFirst") });
      return;
    }
    addPendingAssignment(coach.id, selectedPlayer.id, selectedPlayer.isGoalkeeper);
  };

  const addPendingAssignment = (coachId: string, playerId: number, isGoalkeeper: boolean) => {
    const coach = staffList.find((member) => member.id === coachId);
    if (!coach) return;

    if (coach.role === "goalkeeper_coach" && !isGoalkeeper) {
      setNotification({ type: "error", message: t("training.cannotAssignGoalkeeper") });
      return;
    }
    if (isGoalkeeper && coach.role === "technical_coach") {
      setNotification({ type: "error", message: t("training.goalkeeperCannotTechnical") });
      return;
    }

    if (pendingRemovals.has(pendingKey(coachId, playerId))) {
      setPendingRemovals((prev) => {
        const next = new Map(prev);
        next.delete(pendingKey(coachId, playerId));
        return next;
      });
      setSelectedPlayerId(null);
      return;
    }

    const displayed = getDisplayedPlayers(coachId);
    if (displayed.some((player) => player.playerId === playerId)) {
      // Re-adding a player who is only pending removal restores the committed
      // assignment instead of queuing a pointless unassign+assign pair.
      setPendingRemovals((prev) => {
        const next = new Map(prev);
        next.delete(pendingKey(coachId, playerId));
        return next;
      });
      setSelectedPlayerId(null);
      return;
    }

    const otherCoach = Array.from(assignments.entries()).find(([otherCoachId, list]) =>
      otherCoachId !== coachId &&
      !pendingRemovals.has(pendingKey(otherCoachId, playerId)) &&
      list.some((assignment) => assignment.playerId === playerId),
    );
    if (otherCoach) {
      setNotification({ type: "error", message: t("training.alreadyAssigned") });
      return;
    }

    if (displayed.length >= MAX_PLAYERS_PER_COACH) {
      setNotification({ type: "error", message: t("training.slotFull") });
      return;
    }

    setPendingAssignments((prev) => {
      const next = new Map(prev);
      const coachPlayers = new Set(next.get(coachId) || []);
      coachPlayers.add(playerId);
      next.set(coachId, coachPlayers);
      return next;
    });
    setPendingRemovals((prev) => {
      const next = new Map(prev);
      next.delete(pendingKey(coachId, playerId));
      return next;
    });
    setSelectedPlayerId(null);
  };

  const handleDragStart = (event: React.DragEvent, player: { playerId: number; playerName: string; isGoalkeeper: boolean }) => {
    setDraggedPlayer(player);
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", String(player.playerId));
  };

  const handleDragEnd = () => {
    setDraggedPlayer(null);
    setDragOverCoachId(null);
  };

  const handleDragOver = (event: React.DragEvent, coachId: string) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    setDragOverCoachId(coachId);
  };

  const handleDrop = (event: React.DragEvent, coachId: string) => {
    event.preventDefault();
    if (!draggedPlayer) return;
    addPendingAssignment(coachId, draggedPlayer.playerId, draggedPlayer.isGoalkeeper);
    handleDragEnd();
  };

  const handleUnassign = (coachId: string, playerId: number) => {
    const isPendingAdd = pendingAssignments.get(coachId)?.has(playerId) || false;
    if (isPendingAdd) {
      setPendingAssignments((prev) => {
        const next = new Map(prev);
        const coachPlayers = next.get(coachId);
        if (coachPlayers) {
          coachPlayers.delete(playerId);
          if (coachPlayers.size === 0) next.delete(coachId);
        }
        return next;
      });
      return;
    }

    const isCurrent = assignments.get(coachId)?.some((assignment) => assignment.playerId === playerId);
    if (isCurrent) {
      setPendingRemovals((prev) =>
        new Map(prev).set(pendingKey(coachId, playerId), { coachId, playerId }),
      );
    }
  };

  const saveAssignments = async () => {
    if (!hasPendingChanges) return;
    setIsSaving(true);
    try {
      for (const { coachId, playerId } of pendingRemovals.values()) {
        await api.staff.unassignPlayer(coachId, playerId);
      }
      for (const [coachId, playerIds] of pendingAssignments) {
        for (const playerId of playerIds) {
          await api.staff.assignPlayer(coachId, playerId);
        }
      }

      const coachIds = staffList.map((member) => member.id);
      const assignmentLists = await Promise.all(coachIds.map((id) => api.staff.getAssignments(id)));
      const map = new Map<string, CoachAssignment[]>();
      coachIds.forEach((id, index) => map.set(id, assignmentLists[index]));
      setAssignments(map);
      setPendingAssignments(new Map());
      setPendingRemovals(new Map());

      const preview = await api.training.getWeeklyPoints();
      setTrainingPreview(preview);
      setNotification({ type: "success", message: t("training.assignmentsSaved") });
    } catch (error) {
      console.error("Failed to save assignments:", error);
      setNotification({ type: "error", message: t("training.assignmentsSaveFailed") });
    } finally {
      setIsSaving(false);
    }
  };

  const cancelPending = () => {
    setPendingAssignments(new Map());
    setPendingRemovals(new Map());
  };

  const handleUpdateTrainedSkill = async (coachId: string, coachRole: string) => {
    const skillToSave = newTrainedSkill || COACH_SKILLS[coachRole]?.[0]?.value;
    if (!skillToSave) return;
    setIsUpdatingSkill(true);
    try {
      const updatedStaff = await api.staff.updateTrainedSkill(coachId, skillToSave);
      setStaffList((prev) => prev.map((member) => (member.id === coachId ? updatedStaff : member)));
      setEditingTrainedSkillCoachId(null);
      setNewTrainedSkill("");
      setNotification({ type: "success", message: t("training.updateSkillSuccess") });
    } catch (error) {
      console.error("Failed to update trained skill:", error);
      setNotification({
        type: "error",
        message: error instanceof Error ? error.message : t("training.updateSkillFailed"),
      });
    } finally {
      setIsUpdatingSkill(false);
    }
  };

  if (!authLoading && !isOwnTeam) {
    return <OwnTeamOnlyNotice />;
  }

  if (isLoading) {
    return (
      <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-5 p-4 md:p-6">
        <div className="h-28 animate-pulse rounded-2xl bg-surface-container-low" />
        <div className="grid gap-5 lg:grid-cols-[340px_minmax(0,1fr)]">
          <div className="h-[620px] animate-pulse rounded-2xl bg-surface-container-low" />
          <div className="h-[620px] animate-pulse rounded-2xl bg-surface-container-low" />
        </div>
      </div>
    );
  }

  const lockTime = rosterLock?.lockedAt ?? rosterLock?.lockDeadline;

  return (
    <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-5 p-4 md:p-6">
      {notification && (
        <div className="fixed right-5 top-20 z-[200] flex max-w-[360px]">
          <div
            className={`relative flex w-full items-center gap-3 overflow-hidden rounded-2xl border px-4 py-3 backdrop-blur-2xl ${
              notification.type === "success"
                ? "border-accent/30 bg-ink-600/95 text-accent"
                : "border-error/30 bg-danger-surface/95 text-error"
            }`}
          >
            <AppIcon name={notification.type === "success" ? "check_circle" : "error"} className="text-xl" />
            <p className="min-w-0 flex-1 text-sm font-medium">{notification.message}</p>
            <button
              onClick={() => setNotification(null)}
              className="rounded-lg p-1 text-on-surface-variant transition-colors hover:bg-white/5 hover:text-on-surface"
              aria-label={t("training.cancel")}
            >
              <AppIcon name="close" className="text-base" />
            </button>
          </div>
        </div>
      )}

      <header className="glass-panel flex flex-wrap items-center justify-between gap-4 rounded-2xl px-5 py-4">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary">
            <AppIcon name="fitness_center" className="text-xl" />
          </span>
          <div className="min-w-0">
            <h1 className="truncate font-headline text-3xl font-black tracking-tight text-on-surface">
              {t("training.title")}
            </h1>
            <p className="mt-0.5 text-label text-on-surface-variant">{t("training.subtitle")}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <HeaderStat label={t("training.coaches")} value={`${specializedCoaches.length}/${MAX_SPECIALIZED_COACHES}`} />
          <span className="h-7 w-px bg-outline-variant/40" />
          <HeaderStat
            label={t("training.slots")}
            value={`${playerCoachMap.size}/${totalSlots}`}
            tone="text-accent"
          />
          {rosterLock && (
            <span
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold ${
                rosterLock.locked
                  ? "border-signal-amber/25 bg-signal-amber/10 text-signal-amber"
                  : "border-accent/20 bg-accent/5 text-accent"
              }`}
              title={
                rosterLock.locked
                  ? t("training.rosterLockedDescription", {
                      time: lockTime ? formatLockTime(lockTime, locale) : "",
                    })
                  : t("training.rosterUnlockedDescription", {
                      time: rosterLock.lockDeadline ? formatLockTime(rosterLock.lockDeadline, locale) : "",
                    })
              }
            >
              <AppIcon name={rosterLock.locked ? "lock" : "schedule"} className="text-sm" />
              {rosterLock.locked ? t("training.locked") : t("training.open")}
            </span>
          )}
        </div>
      </header>

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[320px_minmax(0,1fr)] xl:grid-cols-[360px_minmax(0,1fr)]">
        <SquadPlayerList
          players={players}
          selectedPlayerId={selectedPlayerId}
          onSelect={(player) => setSelectedPlayerId(player.id)}
          locale={locale}
          sort={sort}
          onSortChange={setSort}
          title={t("training.playerList")}
          countLabel={`${players.length}`}
          emptyText={t("training.noPlayers")}
          className="h-[420px] lg:sticky lg:top-4 lg:h-[620px]"
          renderRow={(player, isSelected) => {
            const assignment = playerCoachMap.get(player.id);
            const short = assignment ? COACH_SHORT[assignment.coachRole] : null;
            return (
              <div
                draggable={!assignment}
                onDragStart={(event) => {
                  if (assignment) {
                    event.preventDefault();
                    return;
                  }
                  handleDragStart(event, {
                    playerId: player.id,
                    playerName: player.name,
                    isGoalkeeper: player.isGoalkeeper,
                  });
                }}
                onDragEnd={handleDragEnd}
                className={`transition-opacity ${assignment ? "opacity-55" : "cursor-grab active:cursor-grabbing"}`}
              >
                <SquadPlayerRow
                  player={player}
                  isSelected={isSelected}
                  locale={locale}
                  onSelect={(picked) => setSelectedPlayerId(picked.id)}
                  statusSlot={
                    assignment ? (
                      <span
                        className={`rounded px-1.5 py-0.5 font-label text-[9px] font-semibold uppercase tracking-wide ${
                          assignment.pending
                            ? "bg-signal-amber/15 text-signal-amber"
                            : "bg-surface-container-high text-on-surface-variant"
                        }`}
                      >
                        {assignment.pending
                          ? t("training.pendingBadge")
                          : short
                            ? short[locale === "zh" ? "zh" : "en"]
                            : t("training.assignedTo")}
                      </span>
                    ) : undefined
                  }
                />
              </div>
            );
          }}
          footer={
            workspaceView === "assign" ? (
              selectedPlayer ? (
              <div className="flex items-center gap-2 px-1">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-label font-semibold text-on-surface">{selectedPlayer.name}</p>
                  <p className="text-[10px] text-on-surface-variant">
                    OVR {selectedPlayer.overall} · {conditionLabel(selectedPlayer.stamina, locale)} ·{" "}
                    {conditionLabel(selectedPlayer.form, locale)}
                  </p>
                </div>
                <button
                  onClick={() => setSelectedPlayerId(null)}
                  className="shrink-0 rounded p-1 text-on-surface-variant hover:bg-white/5 hover:text-on-surface"
                  aria-label={t("training.clearSelection")}
                >
                  <AppIcon name="close" className="text-sm" />
                </button>
              </div>
            ) : (
              <p className="px-1 text-[10px] leading-relaxed text-on-surface-variant/70">
                {t("training.selectHint")}
              </p>
            )
            ) : undefined
          }
        />

        <div className="min-w-0 space-y-5">
          <GlassPanel size="sm" className="overflow-visible">
            <div className="flex flex-wrap items-start justify-between gap-3 pb-4">
              <div>
                <div className="flex items-center gap-2">
                  <KickerLabel>{t("training.specializedCoaches")}</KickerLabel>
                  <span className="rounded bg-surface-container-high px-1.5 py-0.5 font-label text-[10px] tabular-nums text-on-surface-variant">
                    {specializedCoaches.length}/{MAX_SPECIALIZED_COACHES}
                  </span>
                </div>
                {workspaceView === "assign" ? (
                  <p className="mt-1 text-label text-on-surface-variant">
                    {selectedPlayer
                      ? t("training.selectedHint", { name: selectedPlayer.name })
                      : t("training.selectHint")}
                  </p>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2">
                <div className="inline-flex rounded-lg border border-white/[0.08] bg-surface-container-lowest/60 p-0.5">
                  {([
                    ["assign", "training.viewAssign"],
                    ["projection", "training.viewProjection"],
                  ] as const).map(([view, key]) => (
                    <button
                      key={view}
                      onClick={() => setWorkspaceView(view)}
                      aria-pressed={workspaceView === view}
                      className={`rounded-md px-2.5 py-1 font-label text-[10px] transition-colors ${
                        workspaceView === view
                          ? "bg-primary font-bold text-on-primary"
                          : "text-on-surface-variant hover:text-on-surface"
                      }`}
                    >
                      {t(key)}
                    </button>
                  ))}
                </div>
                {hasPendingChanges ? (
                  <span className="rounded-full border border-signal-amber/25 bg-signal-amber/10 px-2 py-1 font-label text-[10px] text-signal-amber">
                    {t("training.pendingChanges", { count: pendingCount })}
                  </span>
                ) : null}
              </div>
            </div>

            {workspaceView === "assign" ? (
              specializedCoaches.length === 0 ? (
              <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-outline-variant/25 bg-surface-container-low/40 px-6 py-12 text-center">
                <span className="flex h-12 w-12 items-center justify-center rounded-full bg-surface-container text-on-surface-variant">
                  <AppIcon name="sports" className="text-xl" />
                </span>
                <p className="font-headline text-title font-bold text-on-surface">
                  {t("training.noSpecializedCoaches")}
                </p>
                <p className="max-w-[360px] text-label text-on-surface-variant/75">
                  {t("training.noCoachHint")}
                </p>
                <Link
                  href={`/${locale}/staff?team=${team?.id ?? ""}`}
                  className="mt-2 rounded-lg bg-primary px-4 py-2 text-label font-bold text-on-primary hover:bg-primary/90"
                >
                  {t("training.goToStaff")}
                </Link>
              </div>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                {specializedCoaches.map((coach) => {
                  const theme = ROLE_THEME[coach.role] ?? ROLE_THEME.technical_coach;
                  const roleLabel = STAFF_ROLE_LABELS[coach.role] ?? { label: coach.role, labelEn: coach.role };
                  const displayedPlayers = getDisplayedPlayers(coach.id);
                  const remainingSlots = MAX_PLAYERS_PER_COACH - displayedPlayers.length;
                  const portrait = staffPortraitUrl(coach);
                  const isDragOver = dragOverCoachId === coach.id;

                  return (
                    <div
                      key={coach.id}
                      onDragOver={(event) => handleDragOver(event, coach.id)}
                      onDragLeave={() => setDragOverCoachId((current) => (current === coach.id ? null : current))}
                      onDrop={(event) => handleDrop(event, coach.id)}
                      className={`relative overflow-hidden rounded-2xl border bg-surface-container-low/55 p-4 transition-all ${
                        isDragOver
                          ? "border-primary/60 ring-2 ring-primary/20"
                          : "border-white/[0.06] hover:border-white/[0.12]"
                      }`}
                    >
                      <div className={`absolute inset-x-0 top-0 h-[2px] ${theme.bar} opacity-80`} />

                      <div className="flex items-start gap-3">
                        <div className={`h-24 w-20 shrink-0 overflow-hidden rounded-xl border ${theme.border} ${theme.bg}`}>
                          {portrait ? (
                            <img src={portrait} alt="" className="h-full w-full object-cover" />
                          ) : (
                            <span className={`flex h-full w-full items-center justify-center text-sm font-bold ${theme.text}`}>
                              {getInitials(coach.name)}
                            </span>
                          )}
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <h3 className="truncate font-headline text-title font-bold text-on-surface">{coach.name}</h3>
                            <span className={`shrink-0 rounded px-1.5 py-0.5 font-label text-[9px] font-bold uppercase tracking-wide ${theme.bg} ${theme.text}`}>
                              {locale === "zh" ? roleLabel.label : roleLabel.labelEn}
                            </span>
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-on-surface-variant">
                            <span className={coachLevelColorClass(coach.level)}>{coachLevelLabel(coach.level)}</span>
                            <span className="text-outline">·</span>
                            <span>{t("training.contractExpiry")} {formatDate(coach.contractExpiry)}</span>
                          </div>
                        </div>

                      </div>

                      <div className="mt-3 flex items-center justify-between gap-2 rounded-lg border border-white/[0.05] bg-surface-container-lowest/60 px-2.5 py-1.5">
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="font-label text-[9px] font-bold uppercase tracking-[0.12em] text-outline">
                            {locale === "zh" ? "训练技能" : "Trained skill"}
                          </span>
                          {editingTrainedSkillCoachId === coach.id ? (
                            <>
                              <select
                                value={newTrainedSkill || COACH_SKILLS[coach.role]?.[0]?.value || ""}
                                onChange={(event) => setNewTrainedSkill(event.target.value)}
                                className="min-w-0 flex-1 rounded border border-outline-variant/30 bg-surface-container-low px-2 py-1 text-[11px] text-on-surface"
                              >
                                {COACH_SKILLS[coach.role]?.map((skill) => (
                                  <option key={skill.value} value={skill.value}>
                                    {locale === "zh" ? skill.label : skill.labelEn}
                                  </option>
                                ))}
                              </select>
                              <button
                                onClick={() => handleUpdateTrainedSkill(coach.id, coach.role)}
                                disabled={isUpdatingSkill}
                                className="inline-flex h-[26px] w-14 items-center justify-center rounded bg-primary text-[11px] font-bold text-on-primary disabled:opacity-50"
                              >
                                {t("training.save")}
                              </button>
                              <button
                                onClick={() => {
                                  setEditingTrainedSkillCoachId(null);
                                  setNewTrainedSkill("");
                                }}
                                className="inline-flex h-[26px] w-14 items-center justify-center rounded bg-surface-container text-[11px] text-on-surface"
                              >
                                {t("training.cancel")}
                              </button>
                            </>
                          ) : (
                            <>
                              <span className={`truncate text-[11px] font-semibold ${theme.text}`}>
                                {getSkillLabel(
                                  coach.trainedSkill || COACH_SKILLS[coach.role]?.[0]?.value || "",
                                  locale,
                                )}
                              </span>
                              <button
                                onClick={() => {
                                  setEditingTrainedSkillCoachId(coach.id);
                                  setNewTrainedSkill(
                                    coach.trainedSkill || COACH_SKILLS[coach.role]?.[0]?.value || "",
                                  );
                                }}
                                className="rounded p-1 text-on-surface-variant transition-colors hover:bg-white/5 hover:text-on-surface"
                                aria-label={t("training.changeLevel")}
                              >
                                <AppIcon name="edit" className="text-xs" />
                              </button>
                            </>
                          )}
                        </div>
                        <span className="shrink-0 font-label text-[10px] tabular-nums text-on-surface-variant">
                          {displayedPlayers.length}/{MAX_PLAYERS_PER_COACH}
                        </span>
                      </div>

                      <div className="mt-3 grid grid-cols-3 gap-2">
                        {displayedPlayers.map((player) => {
                          const pendingRemoval = pendingRemovals.has(pendingKey(coach.id, player.playerId));
                          return (
                            <div
                              key={player.id}
                              className={`group relative flex min-h-[120px] flex-col items-center justify-center rounded-xl border p-2 text-center transition-colors ${
                                pendingRemoval
                                  ? "border-error/40 bg-error/10 opacity-60"
                                  : player.pending
                                    ? "border-primary/40 bg-primary/10"
                                    : "border-white/[0.06] bg-surface-container-lowest/70"
                              }`}
                            >
                              <span className={`flex h-14 w-14 items-center justify-center rounded-lg font-headline text-title font-bold ${
                                pendingRemoval
                                  ? "bg-error/20 text-error"
                                  : player.pending
                                    ? "bg-primary/20 text-primary"
                                    : "bg-surface-container text-on-surface"
                              }`}>
                                {getInitials(player.playerName)}
                              </span>
                              <span className="mt-1 w-full truncate text-[10px] font-semibold text-on-surface">
                                {player.playerName}
                              </span>
                              <span
                                className="mt-1.5 w-full px-0.5"
                                title={`${player.recentMatchMinutes ?? 0} / 180 min`}
                              >
                                <span className="flex items-baseline justify-between gap-1">
                                  <span className="text-[8px] font-semibold uppercase tracking-[0.1em] text-on-surface-variant/55">
                                    {t("training.progressShort")}
                                  </span>
                                  <span className={`text-[11px] font-bold tabular-nums ${(player.exposure ?? 0.2) >= 0.8 ? "text-accent" : (player.exposure ?? 0.2) >= 0.5 ? "text-signal-lime" : "text-signal-amber"}`}>
                                    {Math.round((player.exposure ?? 0.2) * 100)}%
                                  </span>
                                </span>
                                <span className="mt-1 block h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                                  <span
                                    className={`block h-full rounded-full transition-[width] duration-300 ${(player.exposure ?? 0.2) >= 0.8 ? "bg-accent" : (player.exposure ?? 0.2) >= 0.5 ? "bg-signal-lime" : "bg-signal-amber"}`}
                                    style={{ width: `${Math.round((player.exposure ?? 0.2) * 100)}%` }}
                                  />
                                </span>
                              </span>
                              <button
                                onClick={() => handleUnassign(coach.id, player.playerId)}
                                className="absolute -right-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full border border-error/30 bg-surface-container text-error opacity-0 transition-opacity group-hover:opacity-100"
                                aria-label={t("training.cancel")}
                              >
                                <AppIcon name="close" className="text-[10px]" />
                              </button>
                            </div>
                          );
                        })}

                        {Array.from({ length: remainingSlots }).map((_, index) => (
                          <button
                            key={`empty-${index}`}
                            onClick={() => handleAssignSelected(coach)}
                            className="flex min-h-[120px] flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-outline-variant/25 text-on-surface-variant/55 transition-colors hover:border-accent/35 hover:bg-accent/[0.03] hover:text-accent"
                          >
                            <AppIcon name="add" className="text-lg" />
                            <span className="px-1 text-[9px] leading-tight">
                              {selectedPlayer ? t("training.assignSelected") : t("training.slotHint")}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}

                {specializedCoaches.length < MAX_SPECIALIZED_COACHES ? (
                  <Link
                    href={`/${locale}/staff?team=${team?.id ?? ""}`}
                    className="flex min-h-[268px] flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-outline-variant/20 bg-surface-container-lowest/25 px-6 text-center transition-colors hover:border-accent/30 hover:bg-accent/[0.03]"
                  >
                    <span className="flex h-12 w-12 items-center justify-center rounded-full border border-white/[0.06] bg-surface-container text-on-surface-variant">
                      <AppIcon name="groups" className="text-xl" />
                    </span>
                    <span className="font-headline text-title font-bold text-on-surface">
                      {t("training.goToStaff")}
                    </span>
                    <span className="max-w-[240px] text-label text-on-surface-variant/65">
                      {t("training.noCoachHint")}
                    </span>
                    <span className="mt-2 flex flex-wrap justify-center gap-1.5">
                      {SPECIALIZED_COACH_TYPES.map((type) => (
                        <span
                          key={type.value}
                          className="rounded-full border border-white/[0.06] bg-surface-container/60 px-2 py-0.5 font-label text-[9px] text-on-surface-variant/65"
                        >
                          {locale === "zh" ? type.label : type.labelEn}
                        </span>
                      ))}
                    </span>
                  </Link>
                ) : null}
              </div>
            )
            ) : (
              <ProjectionView rows={projectionRows} locale={locale} />
            )}
          </GlassPanel>

          <GlassPanel size="sm" className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent/10 text-accent">
                  <AppIcon name="trending_up" className="text-lg" />
                </span>
                <div>
                  <h2 className="font-headline text-title font-bold text-on-surface">{t("training.weeklyUpdate")}</h2>
                  <p className="text-[11px] text-on-surface-variant">
                    {t("training.reportHint")}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <select
                  value={selectedSeason}
                  onChange={(event) => {
                    setSelectedSeason(Number(event.target.value));
                    setSelectedWeek(1);
                  }}
                  className="rounded-lg border border-white/[0.08] bg-surface-container-low px-2 py-1.5 text-[11px] text-on-surface focus:border-accent/50 focus:outline-none"
                >
                  {[...new Set([1, currentGame.season, ...availableUpdates.map((update) => update.season)])]
                    .sort((a, b) => a - b)
                    .map((season, index) => (
                      <option key={`season-${season}-${index}`} value={season}>
                        {t("league.season")} {season}
                      </option>
                    ))}
                </select>
                <select
                  value={selectedWeek}
                  onChange={(event) => setSelectedWeek(Number(event.target.value))}
                  className="rounded-lg border border-white/[0.08] bg-surface-container-low px-2 py-1.5 text-[11px] text-on-surface focus:border-accent/50 focus:outline-none"
                >
                  {Array.from({ length: getMaxWeekForSeason(selectedSeason) }, (_, index) => index + 1).map((week) => (
                    <option key={week} value={week}>
                      {t("training.week")} {week}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {latestUpdate && latestUpdate.playerUpdates.length > 0 ? (
              <div className="mt-4 space-y-2.5">
                {latestUpdate.playerUpdates.map((update) => (
                  <div
                    key={update.playerId}
                    className="grid items-center gap-3 rounded-xl border border-white/[0.05] bg-surface-container-lowest/55 p-3 md:grid-cols-[40px_minmax(120px,160px)_minmax(0,1fr)]"
                  >
                    <Link
                      href={`/${locale}/players/${update.playerId}`}
                      className="flex h-10 w-10 items-center justify-center rounded-xl bg-surface-container text-[11px] font-bold text-accent transition-colors hover:bg-accent/10"
                    >
                      {getInitials(update.playerName)}
                    </Link>
                    <div className="min-w-0">
                      <Link
                        href={`/${locale}/players/${update.playerId}`}
                        className="block truncate text-label font-semibold text-on-surface hover:text-accent hover:underline"
                      >
                        {update.playerName}
                      </Link>
                      <span className="text-[10px] text-outline">
                        {t("league.season")} {latestUpdate.season} · {t("training.week")} {latestUpdate.week}
                      </span>
                    </div>
                    <div className="grid gap-2 sm:grid-cols-3">
                      {[
                        { key: "form", label: t("training.formFull"), changes: update.changes.filter((change) => change.field === "form") },
                        { key: "stamina", label: t("training.staminaFull"), changes: update.changes.filter((change) => change.field === "stamina") },
                        { key: "skills", label: t("training.skillsFull"), changes: update.changes.filter((change) => change.field.startsWith("skill:")) },
                      ].map((group) => (
                        <div key={group.key} className="rounded-lg border border-white/[0.04] bg-surface-container-low/50 px-2.5 py-2">
                          <div className="mb-1 font-label text-[9px] font-bold uppercase tracking-[0.12em] text-outline">
                            {group.label}
                          </div>
                          <div className="flex flex-wrap gap-1">
                            {group.changes.length === 0 ? (
                              <span className="text-[11px] text-on-surface-variant/40">—</span>
                            ) : (
                              group.changes.map((change, index) => (
                                <WeeklyChangeChip key={`${change.field}-${index}`} change={change} locale={locale} />
                              ))
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="mt-4 flex flex-col items-center justify-center rounded-xl border border-dashed border-outline-variant/20 bg-surface-container-lowest/35 py-10 text-center">
                <AppIcon name="info" className="text-2xl text-on-surface-variant/35" />
                <p className="mt-2 text-label text-on-surface-variant/65">{t("training.noUpdates")}</p>
              </div>
            )}
          </GlassPanel>
        </div>
      </div>

      {hasPendingChanges && (
        <div className="sticky bottom-4 z-40 flex items-center justify-between gap-3 rounded-2xl border border-primary/25 bg-ink-700/95 px-4 py-3 shadow-[0_12px_40px_rgba(0,0,0,0.55)] backdrop-blur-xl">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-primary/15 text-primary">
              <AppIcon name="swap_horiz" className="text-sm" />
            </span>
            <span className="text-label font-semibold text-on-surface">
              {t("training.pendingChanges", { count: pendingCount })}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={cancelPending}
              className="rounded-lg bg-surface-container px-3 py-1.5 text-label font-medium text-on-surface hover:bg-surface-container-high"
            >
              {t("training.cancel")}
            </button>
            <button
              onClick={saveAssignments}
              disabled={isSaving}
              className="rounded-lg bg-primary px-4 py-1.5 text-label font-bold text-on-primary hover:bg-primary/90 disabled:opacity-50"
            >
              {isSaving ? t("training.savingAssignments") : t("training.saveAssignments")}
            </button>
          </div>
        </div>
      )}

    </div>
  );
}

export default function TrainingPage() {
  return (
    <Suspense fallback={null}>
      <TrainingPageContent />
    </Suspense>
  );
}
