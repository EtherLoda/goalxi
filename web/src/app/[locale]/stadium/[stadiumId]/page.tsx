"use client";

import { AppIcon, type MaterialIconName } from "@/components/icons/AppIcon";
import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useAuth } from "@/contexts/AuthContext";
import { useGameStore } from "@/stores/gameStore";
import {
  api,
  type RecentHomeMatch,
  type StadiumConstruction,
  type StadiumSummary,
} from "@/lib/api";
import { ConstructionDialog } from "@/components/club/ConstructionDialog";
import { StadiumStage } from "@/components/club/StadiumStage";
import { StadiumWeather } from "@/components/weather/StadiumWeather";
import { RenameStadiumDialog } from "@/components/club/RenameStadiumDialog";
import { TeamCrest } from "@/components/match/TeamCrest";

type Locale = "en" | "zh";

/** 把 0-1 的上座率渲染成球场座位 — 用「按行 hash 决定是否点亮」的方式,
 *  不需要后端返回真实座位图,只在客户端渲染纯装饰。
 */
function StadiumPitch({
  fillRate,
  capacity,
}: {
  fillRate: number;
  capacity: number;
}) {
  // 用容量决定「总席位数」,但视觉只画 4800 个点(60行 × 80列),足够细腻
  const ROWS = 40;
  const COLS = 80;
  const totalDots = ROWS * COLS;
  const filled = Math.round(totalDots * Math.max(0, Math.min(1, fillRate)));
  // 用容量给点数加一个「呼吸」效果 — 越大场地看起来越空旷
  const sizeTone =
    capacity > 50_000 ? "rare" : capacity > 20_000 ? "normal" : "cozy";

  return (
    <div className="relative w-full aspect-[2.4/1] rounded-[2rem] overflow-hidden bg-gradient-to-br from-surface-container-high via-surface-container to-surface-container-low border border-outline-variant/15">
      {/* 球场草地 */}
      <div className="absolute inset-[14%] rounded-2xl bg-gradient-to-br from-pitch-deep/40 via-pitch-mid/30 to-pitch-deep/40 border border-pitch-line/30">
        <div className="absolute inset-0 opacity-30">
          {/* 草皮条纹 */}
          {Array.from({ length: 8 }).map((_, i) => (
            <div
              key={i}
              className="absolute left-0 right-0 h-[12.5%] border-t border-pitch-line/20"
              style={{ top: `${i * 12.5}%` }}
            />
          ))}
          {/* 中圈 */}
          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-24 h-24 rounded-full border border-pitch-mark/30" />
          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-2 h-2 rounded-full bg-pitch-mark/40" />
          <div className="absolute top-1/2 left-0 right-0 h-px bg-pitch-mark/20" />
        </div>
      </div>

      {/* 四面看台座位点 — 围绕草地的环 */}
      <svg
        viewBox={`0 0 ${COLS * 6} ${ROWS * 6}`}
        className="absolute inset-0 w-full h-full"
        preserveAspectRatio="none"
        aria-hidden
      >
        {Array.from({ length: totalDots }).map((_, i) => {
          const row = Math.floor(i / COLS);
          const col = i % COLS;
          const x = col * 6 + 3;
          const y = row * 6 + 3;
          // 排除在场地内的点
          const insidePitchX = col > 12 && col < COLS - 13;
          const insidePitchY = row > 5 && row < ROWS - 6;
          if (insidePitchX && insidePitchY) return null;
          const isFilled = i < filled;
          return (
            <rect
              key={i}
              x={x}
              y={y}
              width="4"
              height="4"
              rx="0.5"
              className={
                isFilled
                  ? sizeTone === "cozy"
                    ? "fill-amber-300/80"
                    : sizeTone === "normal"
                      ? "fill-amber-300/70"
                      : "fill-amber-300/55"
                  : "fill-on-surface-variant/15"
              }
            />
          );
        })}
      </svg>

      {/* 角落强光,强化氛围 */}
      <div className="absolute inset-0 pointer-events-none">
        <div className="absolute top-0 left-1/4 w-1/2 h-px bg-gradient-to-r from-transparent via-primary/40 to-transparent" />
        <div className="absolute bottom-0 left-1/4 w-1/2 h-px bg-gradient-to-r from-transparent via-primary/40 to-transparent" />
      </div>
    </div>
  );
}

export default function StadiumPage() {
  const t = useTranslations("club.stadiumPage");
  const tCommon = useTranslations();
  const tStadium = useTranslations("club.stadium");
  const tConstruction = useTranslations("club.stadiumPage.construction");
  const tDialog = useTranslations("club.stadiumPage.constructionDialog");
  const tProfile = useTranslations("stadium_profile");
  const params = useParams();
  const { team, isLoading: authLoading } = useAuth();
  const locale = (params.locale as Locale) || "en";
  const stadiumId = (params.stadiumId as string) || null;
  const myTeamId = team?.id ?? null;

  // One page, two audiences. The stadium is addressed by its own id so a
  // neutral-venue fixture still links to the right ground; ownership — not
  // the URL — decides whether rename/construction controls exist.
  const [summary, setSummary] = useState<StadiumSummary | null>(null);
  const [recent, setRecent] = useState<RecentHomeMatch[]>([]);
  const [constructions, setConstructions] = useState<StadiumConstruction[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Owning club's name, so a ground reached from a fixture card tells the
  // reader whose it is. Fetched alongside the rest; null if it fails.
  const [clubName, setClubName] = useState<string | null>(null);

  // Dialog state
  const [dialogKind, setDialogKind] = useState<"expand" | "demolish" | null>(
    null,
  );
  // The rename dialog is independent of the
  // expand/demolish dialog (different API endpoint,
  // different schema) so it lives in its own state
  // slot rather than overloading `dialogKind` with a
  // "rename" value that would be a type-lie.
  const [isRenameOpen, setIsRenameOpen] = useState(false);
  const [isUpgrading, setIsUpgrading] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const ownerTeamId = summary?.teamId ?? null;
  const isOwner = Boolean(myTeamId && ownerTeamId && myTeamId === ownerTeamId);
  const setViewTeam = useGameStore((s) => s.setViewTeam);

  useEffect(() => {
    if (!ownerTeamId || !myTeamId) return;
    const next = ownerTeamId === myTeamId ? null : ownerTeamId;
    if (useGameStore.getState().viewTeamId !== next) setViewTeam(next);
  }, [ownerTeamId, myTeamId, setViewTeam]);

  const refresh = async () => {
    if (!stadiumId) return;
    const s = await api.stadium.getSummaryById(stadiumId).catch(() => null);
    setSummary(s);
    const teamId = s?.teamId ?? null;
    if (!teamId) {
      setRecent([]);
      setConstructions([]);
      return;
    }
    // `/teams/:teamId/stadium/constructions` is not public, so a visitor
    // must not call it — an anonymous 401 would flash an error on a page
    // they are allowed to read.
    const owner = Boolean(myTeamId && myTeamId === teamId);
    const [r, c, club] = await Promise.all([
      api.stadium.getRecentHomeMatches(teamId, 6).catch(() => []),
      owner
        ? api.stadium.listConstructions(teamId).catch(() => [])
        : Promise.resolve([] as StadiumConstruction[]),
      api.teams.getById(teamId).catch(() => null),
    ]);
    setRecent(r);
    setConstructions(c);
    setClubName(club?.name ?? null);
  };

  useEffect(() => {
    if (!stadiumId) return;
    setIsLoading(true);
    setError(null);
    refresh()
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : tCommon("common.error"));
      })
      .finally(() => setIsLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stadiumId, myTeamId, tCommon]);

  // Auto-dismiss toast
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 4_000);
    return () => clearTimeout(id);
  }, [toast]);

  const fillRate = summary?.lastHomeFillRate ?? 0;
  const avgAttendance = summary?.currentSeasonAvgAttendance;
  const occupancyText = useMemo(() => {
    if (fillRate === 0) return "—";
    return `${Math.round(fillRate * 100)}%`;
  }, [fillRate]);


  const activeConstructions = constructions.filter(
    (c) => c.status === "IN_PROGRESS",
  );
  const blockedByActive = activeConstructions.length > 0;

  const handleDialogSuccess = async (info: {
    delta: number;
    weeks: number;
    cost: number;
  }) => {
    const wasKind = dialogKind;
    setDialogKind(null);
    setToast(
      wasKind === "demolish"
        ? tConstruction("queuedDemolishToast", {
            delta: info.delta.toLocaleString(),
            weeks: tConstruction("weeksTotal", { n: info.weeks }),
          })
        : tConstruction("queuedExpandToast", {
            delta: info.delta.toLocaleString(),
            weeks: tConstruction("weeksTotal", { n: info.weeks }),
          }),
    );
    await refresh();
  };

  /**
   * Queue the level upgrade. Kept off the construction dialog because an
   * upgrade has no seat delta to pick — there is exactly one thing to do,
   * so a dialog would be a form with a single button in it.
   */
  const queueUpgrade = async () => {
    if (!ownerTeamId || isUpgrading) return;
    if (!summary || summary.level >= summary.maxLevel) return;
    setIsUpgrading(true);
    setError(null);
    try {
      const info = await api.stadium.upgradeStadium(ownerTeamId);
      setToast(
        tConstruction("queuedUpgradeToast", {
          level: summary.level + 1,
          weeks: tConstruction("weeksTotal", { n: info.weeks }),
        }),
      );
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsUpgrading(false);
    }
  };

  if (authLoading || isLoading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <div className="font-headline text-sm font-bold uppercase tracking-widest text-on-surface-variant animate-pulse">
          {tCommon("common.loading")}
        </div>
      </div>
    );
  }
  if (!summary) {
    // Either the id is not a stadium, or it was deleted. A visitor gets a
    // plain not-found rather than the login wall this page used to be.
    return (
      <div className="flex items-center justify-center min-h-[60vh] px-6">
        <div className="text-center space-y-2 max-w-md">
          <div className="font-headline text-sm font-bold uppercase tracking-widest text-on-surface-variant">
            {tProfile("notFound")}
          </div>
          <p className="font-body text-sm text-on-surface-variant/80">
            {tProfile("notFoundHint")}
          </p>
          <Link
            href={`/${locale}/matches`}
            className="inline-block font-body text-sm text-primary hover:underline pt-1"
          >
            {tCommon("dashboard.nav.matches")}
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="px-6 py-8 lg:px-10 lg:py-10 max-w-[1152px] mx-auto space-y-8">
      {/* Header */}
      <header>
        <div className="flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.3em] text-primary/70 mb-3">
          <AppIcon name="stadium" className="text-base" />
          <span>{tCommon("dashboard.nav.overview")}</span>
        </div>
        <h1 className="font-headline text-4xl font-black uppercase tracking-tight text-on-surface">
          {summary.name}
        </h1>
        <p className="font-body text-sm text-on-surface-variant mt-2 max-w-2xl">
          {clubName ? (
            <>
              <span className="text-on-surface-variant/70">
                {t("affiliatedTo")}
              </span>
              <Link
                href={`/${locale}/teams/${summary.teamId}`}
                className="ml-1.5 text-primary hover:underline"
              >
                {clubName}
              </Link>
            </>
          ) : (
            <span className="text-on-surface-variant">—</span>
          )}
        </p>
      </header>

      {error && (
        <div className="px-4 py-3 rounded-lg border border-error/30 bg-error/10 text-error text-sm">
          {error}
        </div>
      )}

      {toast && (
        <div className="fixed top-6 left-1/2 -translate-x-1/2 z-40 px-4 py-2 rounded-lg bg-surface-container-highest border border-primary/30 text-on-surface font-body text-sm shadow-lg">
          {toast}
        </div>
      )}

      {isLoading ? (
        <div className="space-y-4">
          <div className="h-72 rounded-2xl bg-surface-container/30 animate-pulse" />
          <div className="h-40 rounded-xl bg-surface-container/30 animate-pulse" />
        </div>
      ) : (
        <>
          {/* Hero — the ground on the left, the money on the right */}
          <section className="grid grid-cols-1 lg:grid-cols-[minmax(0,4fr)_minmax(0,1fr)] xl:grid-cols-[minmax(0,5fr)_minmax(0,1fr)] gap-4 items-stretch">
            <StadiumStage
              level={summary.level}
              occupancyText={occupancyText}
              weather={<StadiumWeather />}
              labels={{
                level: t("levelBadge", {
                  level: summary.level,
                  max: summary.maxLevel,
                }),
                occupancy: t("lastMatchAttendance"),
                rename: t("renameCta"),
              }}
              onRename={isOwner ? () => setIsRenameOpen(true) : undefined}
            >
              <StadiumPitch fillRate={fillRate} capacity={summary.capacity} />
            </StadiumStage>

            {/* One stack, not a grid: the figures share the stadium card's
                height, so the hero reads as two equal columns. */}
            <aside className="flex h-full flex-col gap-3">
              <MiniStat
                className="flex-1"
                label={tStadium("capacity")}
                value={summary.capacity.toLocaleString()}
                icon="event_seat"
              />
              <MiniStat
                className="flex-1"
                label={tStadium("estRevenue")}
                value={summary.estMatchdayRevenue.toLocaleString()}
                icon="payments"
                tone="primary"
              />
              <MiniStat
                className="flex-1"
                label={tStadium("avgAttendance")}
                value={
                  avgAttendance != null ? avgAttendance.toLocaleString() : "—"
                }
                icon="groups"
              />
              <MiniStat
                className="flex-1"
                label={t("maxRevenueLabel")}
                value={summary.maxMatchdayRevenue.toLocaleString()}
                icon="trending_up"
              />
              <MiniStat
                className="flex-1"
                label={t("maintenanceLabel")}
                value={summary.weeklyMaintenance.toLocaleString()}
                icon="handyman"
              />
            </aside>
          </section>

          <div className={`grid grid-cols-1 ${isOwner ? "lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] xl:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]" : ""} gap-4 items-stretch`}>
{/* Construction — dialog-driven queue. Owner-only: a visitor is here to
    read the ground, not to queue someone else's expansion. */}
          {isOwner && (
          <section className="bg-surface-container-low rounded-2xl p-6 border border-outline-variant/10 flex h-full flex-col">
            <header className="flex items-center justify-between mb-5">
              <div>
                <div className="flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.3em] text-on-surface-variant mb-1">
                  <AppIcon name="construction" className="text-base" />
                  <span>{tConstruction("eyebrow")}</span>
                </div>
                <h3 className="font-headline text-xl font-black text-on-surface">
                  {tConstruction("title")}
                </h3>
                <p className="text-xs text-on-surface-variant mt-1 max-w-xl">
                  {tConstruction("subtitle")}
                </p>
              </div>
            </header>

            <div className="flex flex-wrap items-center gap-2">
              
              <button
                type="button"
                onClick={() => void queueUpgrade()}
                disabled={blockedByActive || isUpgrading || summary.level >= summary.maxLevel}
                title={
                  summary.level >= summary.maxLevel
                    ? tConstruction("upgradeMaxed")
                    : tConstruction("upgradeHint", {
                        cost: (summary.upgradeCost ?? 0).toLocaleString(),
                        weeks: tConstruction("weeksTotal", {
                          n: summary.upgradeWeeks ?? 0,
                        }),
                      })
                }
                className="inline-flex items-center gap-1.5 rounded-full border border-primary/40 bg-primary/10 px-3 py-1.5 text-[10px] font-black uppercase tracking-widest text-primary hover:bg-primary/20 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <AppIcon name="north" className="text-sm leading-none" />
                {tConstruction("upgradeCta", { level: summary.level + 1 })}
              </button>

              <button
                type="button"
                onClick={() => setDialogKind("expand")}
                disabled={blockedByActive}
                className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/5 px-3 py-1.5 text-[10px] font-black uppercase tracking-widest text-primary hover:bg-primary/15 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <AppIcon name="add" className="text-sm leading-none" />
                {tConstruction("expandCta")}
              </button>

              <button
                type="button"
                onClick={() => setDialogKind("demolish")}
                disabled={blockedByActive}
                className="inline-flex items-center gap-1.5 rounded-full border border-error/30 bg-error/5 px-3 py-1.5 text-[10px] font-black uppercase tracking-widest text-error hover:bg-error/15 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <AppIcon name="remove" className="text-sm leading-none" />
                {tConstruction("demolishCta")}
              </button>
            </div>

            {blockedByActive && (
              <p className="mt-4 text-xs text-on-surface-variant">
                {tDialog("oneAtATime")}
              </p>
            )}

            <div className="mt-auto pt-5">
              <div className="mb-2 flex items-center gap-2">
                <AppIcon name="schedule" className="text-sm text-on-surface-variant" />
                <h4 className="text-[10px] font-black uppercase tracking-widest text-on-surface-variant">
                  {tConstruction("activeProjects")}
                </h4>
              </div>
              {activeConstructions.length === 0 ? (
                <p className="text-xs text-on-surface-variant">
                  {tConstruction("emptyProjects")}
                </p>
              ) : (
                <div className="space-y-3">
                  {activeConstructions.map((c) => (
                    <ActiveConstructionCard
                      key={c.id}
                      construction={c}
                      locale={locale}
                      labels={{
                        weeksLeft: (n: number) =>
                          tConstruction("weeksLeft", { n }),
                        progress: (pct: number) =>
                          tConstruction("progressPct", { pct }),
                        expand: tConstruction("kindExpand"),
                        demolish: tConstruction("kindDemolish"),
                        seats: tConstruction("unitSeats"),
                      }}
                    />
                  ))}
                </div>
              )}
            </div>
          </section>
          )}

          {/* Recent matches */}
          <section className="bg-surface-container-low rounded-2xl p-6 border border-outline-variant/10 @container">
            <div className="flex items-center justify-between mb-5">
              <div>
                <div className="flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.3em] text-on-surface-variant mb-1">
                  <AppIcon name="history" className="text-base" />
                  <span>{t("recentMatches.eyebrow")}</span>
                </div>
                <h3 className="font-headline text-xl font-black text-on-surface">
                  {t("recentMatches.title")}
                </h3>
              </div>
              <Link
                href={summary.teamId ? `/${locale}/matches?team=${summary.teamId}` : `/${locale}/matches`}
                className="text-[10px] font-bold uppercase tracking-widest text-primary hover:underline"
              >
                {t("recentMatches.viewAll")}
              </Link>
            </div>
            {recent.length === 0 ? (
              <div className="text-center py-8">
                <AppIcon name="sports_soccer" className="text-3xl text-on-surface-variant/40" />
                <p className="font-body text-sm text-on-surface-variant mt-2">
                  {t("recentMatches.empty")}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 @min-[880px]:grid-cols-2">
                {recent.slice(0, 4).map((m) => (
                  <RecentMatchCard
                    key={m.id}
                    match={m}
                    locale={locale}
                    labels={{
                      attendance: t("recentMatches.attendance"),
                      ticketRevenue: t("recentMatches.ticketRevenue"),
                      fillRate: t("recentMatches.fillRate"),
                      competitions: {
                        league: t("recentMatches.compLeague"),
                        cup: t("recentMatches.compCup"),
                        playoff: t("recentMatches.compPlayoff"),
                        tournament: t("recentMatches.compTournament"),
                        friendly: t("recentMatches.compFriendly"),
                        national_team: t("recentMatches.compNational"),
                      },
                    }}
                  />
                ))}
              </div>
            )}
          </section>

          </div>
        </>
      )}

      {isOwner && dialogKind && summary && (
        <ConstructionDialog
          kind={dialogKind}
          teamId={ownerTeamId ?? ""}
          currentCapacity={summary.capacity}
          costPerSeat={summary.seatAdjustCost}
          ticketPrice={summary.ticketPrice}
          capacityCap={summary.capacityCap}
          onCancel={() => setDialogKind(null)}
          onSuccess={handleDialogSuccess}
        />
      )}

      {/* Rename dialog — independent of the construction
          dialog (different API endpoint, different
          schema) so it lives in its own render block. */}
      {isOwner && isRenameOpen && summary && (
        <RenameStadiumDialog
          teamId={ownerTeamId ?? ""}
          currentName={summary.name}
          onCancel={() => setIsRenameOpen(false)}
          onSuccess={(newName) => {
            // Optimistic update: stamp the new name into
            // the local summary so the title re-renders
            // immediately. The full `refresh()` below
            // re-fetches the stadium stats (capacity,
            // attendance, recent matches) so the
            // rest of the page stays consistent with
            // the backend's view of the row.
            setSummary((prev) =>
              prev ? { ...prev, name: newName } : prev,
            );
            setIsRenameOpen(false);
            setToast(tCommon("common.updated"));
            void refresh();
          }}
        />
      )}
    </div>
  );
}

function ActiveConstructionCard({
  construction,
  labels,
}: {
  construction: StadiumConstruction;
  locale: Locale;
  labels: {
    weeksLeft: (n: number) => string;
    progress: (pct: number) => string;
    expand: string;
    demolish: string;
    seats: string;
  };
}) {
  const isExpand = construction.kind === "EXPAND";
  const progressPct = Math.min(
    100,
    Math.max(
      0,
      ((construction.totalWeeks - construction.remainingWeeks) /
        construction.totalWeeks) *
        100,
    ),
  );
  const sign = isExpand ? "+" : "−";
  return (
    <div className="rounded-xl border border-outline-variant/15 bg-surface-container/40 p-4">
      <div className="flex items-start justify-between gap-3 mb-3">
        <div>
          <div
            className={
              "text-[10px] font-black uppercase tracking-widest mb-0.5 " +
              (isExpand ? "text-primary" : "text-error")
            }
          >
            {isExpand ? labels.expand : labels.demolish}
          </div>
          <div className="font-headline text-xl font-black text-on-surface tabular-nums">
            {sign}
            {construction.deltaSeats.toLocaleString()}{" "}
            <span className="text-xs text-on-surface-variant font-body font-normal">
              {labels.seats}
            </span>
          </div>
          <div className="text-[10px] text-on-surface-variant mt-1">
            {construction.startingCapacity.toLocaleString()} →{" "}
            {construction.endingCapacity.toLocaleString()}
          </div>
        </div>
        <div className="text-right">
          <div className="font-headline text-sm font-bold text-on-surface">
            {labels.weeksLeft(construction.remainingWeeks)}
          </div>
          <div className="text-[10px] text-on-surface-variant mt-0.5">
            {labels.progress(Math.round(progressPct))}
          </div>
        </div>
      </div>
      <div className="h-2 rounded-full bg-surface-container overflow-hidden">
        <div
          className={
            "h-full transition-[width] duration-deliberate " +
            (isExpand
              ? "bg-gradient-to-r from-primary via-primary to-amber-300"
              : "bg-gradient-to-r from-error via-error to-amber-300")
          }
          style={{ width: `${Math.round(progressPct)}%` }}
        />
      </div>
    </div>
  );
}

const WEATHER_ICON: Record<string, MaterialIconName> = {
  sunny: "wb_sunny",
  cloudy: "cloud",
  rainy: "rainy",
  windy: "air",
  foggy: "foggy",
  snowy: "ac_unit",
  stormy: "thunderstorm",
};

function MiniStat({
  label,
  value,
  icon,
  tone,
  hint,
  className = "",
}: {
  label: string;
  value: string;
  icon: MaterialIconName;
  tone?: "primary";
  hint?: string;
  className?: string;
}) {
  return (
    <div
      className={`flex h-full flex-col justify-between gap-2 bg-surface-container/70 rounded-lg p-3 border border-outline-variant/10 ${className}`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="font-label text-[10px] font-black uppercase tracking-widest text-on-surface-variant">
          {label}
        </span>
        <AppIcon name={icon} className={(tone === "primary" ? "text-primary" : "text-on-surface-variant")} />
      </div>
      <div>
        <div className="font-headline text-xl font-black leading-none tabular-nums text-on-surface">
          {value}
        </div>
        {hint && (
          <div className="mt-0.5 font-mono text-[10px] tabular-nums text-on-surface-variant">
            {hint}
          </div>
        )}
      </div>
    </div>
  );
}

/** Icon per competition, so a cup tie does not look like a league fixture. */
const COMPETITION_ICON: Record<string, MaterialIconName> = {
  league: "emoji_events",
  cup: "workspace_premium",
  playoff: "military_tech",
  tournament: "emoji_events",
  friendly: "sports_handshake",
  national_team: "flag",
};

function RecentMatchCard({
  match,
  locale,
  labels,
}: {
  match: RecentHomeMatch;
  locale: Locale;
  labels: {
    attendance: string;
    fillRate: string;
    ticketRevenue: string;
    competitions: Record<string, string>;
  };
}) {
  const date = new Date(match.scheduledAt);
  const dateText = date.toLocaleDateString(locale, {
    month: "short",
    day: "numeric",
  });

  const homeName = match.homeTeamName || "—";
  const awayName = match.awayTeamName || match.opponentName || "—";
  const fillPct =
    match.fillRate != null ? Math.round(match.fillRate * 100) : null;

  // Older payloads predate the competition field; treat them as league rows.
  const competition = match.competition ?? { type: "league", name: null };
  const competitionLabel =
    labels.competitions[competition.type] ?? labels.competitions.league;

  // The result still tints the hairline across the top edge — the score itself
  // carries the outcome, so there is no badge repeating it.
  const edge =
    match.result === "W"
      ? "via-primary/60"
      : match.result === "L"
        ? "via-error/60"
        : match.result === "D"
          ? "via-signal-gold/60"
          : "via-outline-variant/40";

  // The winning side keeps full contrast; the losing side steps back.
  const scoreTone = (own: number | null, other: number | null) =>
    own == null || other == null
      ? "text-on-surface-variant"
      : own > other
        ? "text-on-surface"
        : own < other
          ? "text-on-surface-variant/60"
          : "text-on-surface";

  // Cups and play-offs get the gold treatment so a knockout tie is not read
  // as another league fixture at a glance.
  const knockout =
    competition.type === "cup" ||
    competition.type === "playoff" ||
    competition.type === "tournament";

  return (
    <Link
      href={`/${locale}/matches/${match.id}`}
      className="relative flex flex-col overflow-hidden rounded-2xl border border-outline-variant/10 bg-surface-container/40 p-4 transition-colors hover:border-primary/25 hover:bg-surface-container/70"
    >
      <span
        aria-hidden
        className={`pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent ${edge} to-transparent`}
      />

      {/* Line 1 — when, and in which competition */}
      <div className="flex items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-on-surface-variant">
          <AppIcon
            name={WEATHER_ICON[(match.weather ?? "").toLowerCase()] ?? "cloud"}
            className="shrink-0 text-[13px] opacity-60"
          />
          <span className="truncate">{dateText}</span>
        </span>
        <span
          className={`flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold leading-none ${
            knockout
              ? "border-signal-gold/30 bg-signal-gold/10 text-amber-300"
              : "border-outline-variant/15 bg-surface-container-high/50 text-on-surface-variant"
          }`}
          title={competition.name ?? competitionLabel}
        >
          <AppIcon
            name={COMPETITION_ICON[competition.type] ?? "emoji_events"}
            className={`text-[12px] ${knockout ? "text-amber-300" : "text-primary/70"}`}
          />
          {competitionLabel}
        </span>
      </div>

      {/* Line 2 — the scoreline: crest + name, score, name + crest */}
      <div className="mt-3 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2.5">
        <div className="flex min-w-0 items-center justify-end gap-2">
          <span
            className="truncate font-headline text-[13px] font-bold leading-tight text-on-surface"
            title={homeName}
          >
            {homeName}
          </span>
          <TeamCrest
            name={homeName}
            logo={match.homeTeamLogoUrl}
            tone="home"
            size={34}
          />
        </div>

        <div className="flex items-center gap-1.5 min-w-[68px] justify-center rounded-lg border border-outline-variant/10 bg-surface-container-highest/50 px-2.5 py-1 font-headline text-[22px] font-black leading-none tabular-nums">
          <span className={scoreTone(match.homeScore, match.awayScore)}>
            {match.homeScore ?? "–"}
          </span>
          <span className="text-[11px] font-bold text-on-surface-variant/40">
            :
          </span>
          <span className={scoreTone(match.awayScore, match.homeScore)}>
            {match.awayScore ?? "–"}
          </span>
        </div>

        <div className="flex min-w-0 items-center gap-2">
          <TeamCrest
            name={awayName}
            logo={match.awayTeamLogoUrl}
            tone="away"
            size={34}
          />
          <span
            className="truncate font-headline text-[13px] font-bold leading-tight text-on-surface-variant"
            title={awayName}
          >
            {awayName}
          </span>
        </div>
      </div>

      {/* Line 3 — how full it was, and what the gate took */}
      <div className="mt-3 flex items-center gap-2 border-t border-outline-variant/10 pt-2.5">
        <AppIcon
          name="groups"
          className="text-[14px] text-on-surface-variant/70"
        />
        <span
          className="font-mono text-[12px] tabular-nums text-on-surface-variant"
          title={labels.attendance}
        >
          {match.attendance?.toLocaleString() ?? "—"}
        </span>
        <span
          className="mx-0.5 h-3 w-px bg-outline-variant/25"
          aria-hidden
        />
        <AppIcon
          name="confirmation_number"
          className="text-[14px] text-signal-gold/70"
        />
        <span
          className="font-mono text-[12px] tabular-nums text-on-surface-variant"
          title={labels.ticketRevenue}
        >
          {match.ticketRevenue?.toLocaleString() ?? "—"}
        </span>
        <div className="ml-3 flex flex-1 items-center gap-2">
          <div className="h-1 flex-1 overflow-hidden rounded-full bg-surface-container-high">
            <div
              className="h-full rounded-full bg-gradient-to-r from-primary to-amber-300"
              style={{ width: `${fillPct ?? 0}%` }}
            />
          </div>
          <span
            className="shrink-0 text-right font-mono text-[12px] font-black tabular-nums text-primary"
            title={labels.fillRate}
          >
            {fillPct != null ? `${fillPct}%` : "—"}
          </span>
        </div>
      </div>
    </Link>
  );
}