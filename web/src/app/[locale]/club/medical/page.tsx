"use client";

import { AppIcon, type MaterialIconName } from "@/components/icons/AppIcon";
import { useTranslations } from "next-intl";
import { useEffect, useState, Suspense, type ReactNode } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { OwnTeamOnlyNotice, useOwnTeamAccess } from "@/components/OwnTeamOnlyNotice";
import { useAuth } from "@/contexts/AuthContext";
import {
  api,
  type PlayerInjuryStatus,
  type TeamDoctor,
} from "@/lib/api";
import { coachLevelLabel, coachLevelColorClass } from "@/lib/coach-level";
import { formatRecoveryWeeks } from "@/lib/format-recovery-weeks";

const INJURY_TYPE_ICONS: Record<string, MaterialIconName> = {
  muscle: "fitness_center",
  ligament: "healing",
  joint: "accessibility",
  head: "psychology",
  other: "medical_services",
};

const STAFF_PORTRAIT_BASE_URL =
  process.env.NEXT_PUBLIC_STAFF_PORTRAIT_BASE_URL;

const INTENSITY_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;

function clampIntensity(value: number): number {
  return Math.max(0.1, Math.min(1, value));
}

type StaffMember = Awaited<ReturnType<typeof api.staff.getAll>>[number];
type TeamInfo = Awaited<ReturnType<typeof api.teams.getById>>;
type LatestTrainingUpdate = Awaited<
  ReturnType<typeof api.training.getLatestUpdate>
>;

function MedicalPageContent() {
  const t = useTranslations("medical");
  const tCommon = useTranslations();
  const params = useParams();
  const { user, isLoading: authLoading } = useAuth();
  const { isOwnTeam, ownTeamId } = useOwnTeamAccess();
  const locale = (params.locale as "en" | "zh") || "en";

  const [injured, setInjured] = useState<PlayerInjuryStatus[]>([]);
  const [doctor, setDoctor] = useState<TeamDoctor | null>(null);
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [team, setTeam] = useState<TeamInfo | null>(null);
  const [latestUpdate, setLatestUpdate] =
    useState<LatestTrainingUpdate>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [intensityDraft, setIntensityDraft] = useState(0.1);
  const [isSavingIntensity, setIsSavingIntensity] = useState(false);
  const [intensityNotice, setIntensityNotice] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  useEffect(() => {
    if (!ownTeamId || !isOwnTeam) return;
    let cancelled = false;
    setIsLoading(true);
    setError(null);

    Promise.all([
      api.injuries.getTeamInjured(ownTeamId),
      api.staff.getDoctor(ownTeamId).catch(() => null),
      api.staff.getAll().catch(() => []),
      api.training.getLatestUpdate().catch(() => null),
      api.teams.getById(ownTeamId).catch(() => null),
    ])
      .then(([injuredData, doctorData, staffData, updateData, teamData]) => {
        if (cancelled) return;
        setInjured(injuredData);
        setDoctor(doctorData);
        setStaff(staffData);
        setLatestUpdate(updateData);
        setTeam(teamData);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : tCommon("common.error"));
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [ownTeamId, isOwnTeam, tCommon]);

  useEffect(() => {
    setIntensityDraft(clampIntensity(team?.staminaTrainingIntensity ?? 0.1));
  }, [team?.staminaTrainingIntensity]);

  const doctorStaff = staff.find(
    (s) => s.role === "team_doctor" && s.isActive,
  );
  const fitnessCoach = staff.find(
    (s) => s.role === "fitness_coach" && s.isActive,
  );

  const intensity = Math.max(
    0,
    Math.min(1, team?.staminaTrainingIntensity ?? 0.1),
  );
  const intensityPct = Math.round(intensity * 100);
  const intensityDraftPct = Math.round(intensityDraft * 100);
  const cooldownUntil = team?.trainingIntensityLastChangedAt
    ? new Date(team.trainingIntensityLastChangedAt).getTime() +
      INTENSITY_COOLDOWN_MS
    : 0;
  const cooldownActive = cooldownUntil > Date.now();
  const intensityDirty = Math.abs(intensityDraft - intensity) > 0.001;
  const canSaveIntensity =
    intensityDirty && !isSavingIntensity && !cooldownActive;
  const doctorBonus = doctor
    ? Math.max(0, Math.round((doctor.recoveryBonus - 1) * 100))
    : 0;

  const staminaChanges =
    latestUpdate?.playerUpdates
      .flatMap((player) =>
        player.changes
          .filter((change) => change.field === "stamina")
          .map((change) => ({
            playerId: player.playerId,
            playerName: player.playerName,
            oldValue: change.oldValue,
            newValue: change.newValue,
          })),
      )
      .sort((a, b) => b.newValue - a.newValue) ?? [];

  async function handleSaveIntensity() {
    if (!ownTeamId || !canSaveIntensity) return;
    setIsSavingIntensity(true);
    setIntensityNotice(null);
    try {
      const updated = await api.teams.update(ownTeamId, {
        staminaTrainingIntensity: intensityDraft,
      });
      setTeam(updated);
      setIntensityDraft(
        clampIntensity(updated.staminaTrainingIntensity ?? intensityDraft),
      );
      setIntensityNotice({ type: "success", message: t("fitness.saved") });
    } catch (err: unknown) {
      setIntensityNotice({
        type: "error",
        message:
          err instanceof Error ? err.message : t("fitness.saveFailed"),
      });
    } finally {
      setIsSavingIntensity(false);
    }
  }

  if (authLoading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <div className="font-headline text-sm font-bold uppercase tracking-widest text-on-surface-variant animate-pulse">
          {tCommon("common.loading")}
        </div>
      </div>
    );
  }

  if (!isOwnTeam) {
    return <OwnTeamOnlyNotice />;
  }

  if (!user || !ownTeamId) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <div className="font-headline text-sm font-bold uppercase tracking-widest text-error">
          {tCommon("auth.loginRequired")}
        </div>
      </div>
    );
  }

  return (
    <div className="px-6 py-8 lg:px-10 lg:py-10 max-w-[1280px] mx-auto">
      <header className="relative mb-7 overflow-hidden rounded-3xl border border-outline-variant/10 bg-surface-container-low px-6 py-7 lg:px-8">
        <div className="pointer-events-none absolute inset-y-0 right-0 w-2/3 bg-[radial-gradient(ellipse_at_70%_35%,rgba(74,222,128,0.10),transparent_58%),radial-gradient(ellipse_at_92%_78%,rgba(248,113,113,0.08),transparent_52%)]" />
        <div className="relative flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <div className="flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.3em] text-primary/75 mb-3">
              <AppIcon name="medical_services" className="text-base" />
              <span>{t("eyebrow")}</span>
            </div>
            <h1 className="font-headline text-4xl font-black uppercase tracking-tight text-on-surface">
              {t("title")}
            </h1>
            <p className="font-body text-sm text-on-surface-variant mt-2 max-w-2xl">
              {t("subtitle")}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <StatusPill
              icon="local_hospital"
              label={t("status.injured")}
              value={String(injured.length)}
              tone="error"
            />
            <StatusPill
              icon="healing"
              label={t("status.doctorBonus")}
              value={doctor ? `+${doctorBonus}%` : t("status.none")}
              tone="primary"
            />
            <StatusPill
              icon="fitness_center"
              label={t("status.intensity")}
              value={`${intensityPct}%`}
              tone="gold"
            />
          </div>
        </div>
      </header>

      {error && (
        <div className="mb-6 px-4 py-3 rounded-lg border border-error/30 bg-error/10 text-error text-sm">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Medical half */}
        <section className="relative overflow-hidden rounded-2xl border border-outline-variant/10 bg-surface-container-low/90">
          <div className="h-0.5 bg-gradient-to-r from-error/80 via-signal-gold/60 to-transparent" />
          <div className="p-5 lg:p-6">
            <PanelHeader
              icon="medical_services"
              title={t("care.title")}
              subtitle={t("care.subtitle")}
              right={
                <span className="text-[10px] font-black uppercase tracking-widest text-on-surface-variant">
                  {t("care.count", { n: injured.length })}
                </span>
              }
            />

            {isLoading ? (
              <SkeletonBlock />
            ) : doctor || doctorStaff ? (
              <div className="mt-5 flex items-center gap-4 rounded-xl border border-primary/15 bg-gradient-to-br from-primary/10 via-surface-container/40 to-transparent p-4">
                <StaffPortrait
                  name={doctor?.name ?? doctorStaff?.name ?? ""}
                  portraitKey={doctorStaff?.portraitKey}
                  className="h-20 w-16"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <h3 className="truncate font-headline text-base font-black text-on-surface">
                      {doctor?.name ?? doctorStaff?.name}
                    </h3>
                    <span
                      className={`font-headline text-xs font-black ${coachLevelColorClass(
                        doctor?.level ?? doctorStaff?.level ?? 1,
                      )}`}
                    >
                      {coachLevelLabel(
                        doctor?.level ?? doctorStaff?.level ?? 1,
                      )}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[10px] font-black uppercase tracking-widest text-primary/75">
                    {t("care.doctor")}
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-3">
                    <MiniStat
                      label={t("care.recoveryBonus")}
                      value={doctor ? `+${doctorBonus}%` : "—"}
                      tone="primary"
                    />
                    <MiniStat
                      label={t("care.contractEnds")}
                      value={
                        doctor
                          ? new Date(doctor.contractExpiry).toLocaleDateString(
                              locale,
                            )
                          : "—"
                      }
                    />
                  </div>
                </div>
              </div>
            ) : (
              <div className="mt-5 flex flex-col items-center justify-center rounded-xl border border-dashed border-outline-variant/20 bg-surface-container/20 px-5 py-7 text-center">
                <AppIcon
                  name="medical_information"
                  className="text-3xl text-on-surface-variant/45"
                />
                <p className="mt-2 font-headline text-sm font-bold text-on-surface">
                  {t("care.noDoctor")}
                </p>
                <p className="mt-1 max-w-xs font-body text-xs text-on-surface-variant">
                  {t("care.noDoctorHint")}
                </p>
                <Link
                  href={`/${locale}/staff?team=${ownTeamId}`}
                  className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-3 py-1.5 text-[10px] font-black uppercase tracking-widest text-primary transition-colors hover:bg-primary/20"
                >
                  {t("care.manageStaff")}
                  <AppIcon name="chevron_right" className="text-sm" />
                </Link>
              </div>
            )}

            <div className="mt-6 flex items-center justify-between">
              <h3 className="font-headline text-xs font-black uppercase tracking-[0.18em] text-on-surface-variant">
                {t("care.active")}
              </h3>
              <span className="text-[10px] font-bold uppercase tracking-widest text-on-surface-variant/70">
                {t("care.severeCount", { n: injured.filter((p) => p.injuryState !== "minor").length })}
              </span>
            </div>

            {isLoading ? (
              <SkeletonRows rows={3} />
            ) : injured.length === 0 ? (
              <div className="mt-3 flex flex-col items-center justify-center rounded-xl border border-dashed border-primary/20 bg-primary/5 py-10 text-center">
                <AppIcon name="verified" className="text-4xl text-primary/70" />
                <p className="mt-2 font-headline text-sm font-bold text-on-surface">
                  {t("care.healthy")}
                </p>
                <p className="mt-1 font-body text-xs text-on-surface-variant">
                  {t("care.healthyHint")}
                </p>
              </div>
            ) : (
              <div className="mt-3 space-y-2.5">
                {injured.map((player) => (
                  <InjuryRow key={player.playerId} player={player} />
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Fitness half */}
        <section className="relative overflow-hidden rounded-2xl border border-outline-variant/10 bg-surface-container-low/90">
          <div className="h-0.5 bg-gradient-to-r from-primary via-primary/50 to-transparent" />
          <div className="p-5 lg:p-6">
            <PanelHeader
              icon="fitness_center"
              title={t("fitness.title")}
              subtitle={t("fitness.subtitle")}
              right={
                <span className="rounded-full border border-outline-variant/15 bg-surface-container/70 px-2.5 py-1 text-[9px] font-black uppercase tracking-widest text-on-surface-variant">
                  {t("fitness.oncePerWeek")}
                </span>
              }
            />

            {isLoading ? (
              <SkeletonBlock />
            ) : fitnessCoach ? (
              <div className="mt-5 flex items-center gap-4 rounded-xl border border-primary/15 bg-gradient-to-br from-primary/10 via-surface-container/40 to-transparent p-4">
                <StaffPortrait
                  name={fitnessCoach.name}
                  portraitKey={fitnessCoach.portraitKey}
                  className="h-20 w-16"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <h3 className="truncate font-headline text-base font-black text-on-surface">
                      {fitnessCoach.name}
                    </h3>
                    <span
                      className={`font-headline text-xs font-black ${coachLevelColorClass(
                        fitnessCoach.level,
                      )}`}
                    >
                      {coachLevelLabel(fitnessCoach.level)}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[10px] font-black uppercase tracking-widest text-primary/75">
                    {t("fitness.coach")}
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-3">
                    <MiniStat
                      label={t("fitness.trainingBonus")}
                      value={`+${Math.round(fitnessCoach.level * 5)}%`}
                      tone="primary"
                    />
                    <MiniStat
                      label={t("care.contractEnds")}
                      value={new Date(
                        fitnessCoach.contractExpiry,
                      ).toLocaleDateString(locale)}
                    />
                  </div>
                </div>
              </div>
            ) : (
              <div className="mt-5 flex flex-col items-center justify-center rounded-xl border border-dashed border-outline-variant/20 bg-surface-container/20 px-5 py-7 text-center">
                <AppIcon
                  name="fitness_center"
                  className="text-3xl text-on-surface-variant/45"
                />
                <p className="mt-2 font-headline text-sm font-bold text-on-surface">
                  {t("fitness.noCoach")}
                </p>
                <p className="mt-1 max-w-xs font-body text-xs text-on-surface-variant">
                  {t("fitness.noCoachHint")}
                </p>
                <Link
                  href={`/${locale}/staff?team=${ownTeamId}`}
                  className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-3 py-1.5 text-[10px] font-black uppercase tracking-widest text-primary transition-colors hover:bg-primary/20"
                >
                  {t("care.manageStaff")}
                  <AppIcon name="chevron_right" className="text-sm" />
                </Link>
              </div>
            )}

            {isLoading ? (
              <SkeletonBlock />
            ) : (
              <div className="mt-4 rounded-xl border border-outline-variant/10 bg-surface-container/40 p-4">
                <div className="flex flex-col items-center gap-5 sm:flex-row">
                  <IntensityRing percent={intensityDraftPct} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <div className="font-headline text-xs font-black uppercase tracking-[0.18em] text-on-surface-variant">
                        {t("fitness.intensity")}
                      </div>
                      {intensityDirty && (
                        <span className="rounded-full border border-signal-gold/30 bg-signal-gold/10 px-2 py-0.5 text-[8px] font-black uppercase tracking-widest text-signal-gold">
                          {t("fitness.unsaved")}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 font-body text-sm text-on-surface">
                      {t("fitness.intensityHint", {
                        n: 100 - intensityDraftPct,
                      })}
                    </p>
                    <div className="relative mt-4 h-4">
                      <div className="absolute inset-x-0 top-1/2 h-2 -translate-y-1/2 rounded-full bg-gradient-to-r from-primary/30 via-signal-gold/60 to-primary" />
                      <div
                        className="pointer-events-none absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface-container-low bg-on-surface shadow-[0_0_0_3px_rgba(255,255,255,0.06)]"
                        style={{ left: `${intensityDraftPct}%` }}
                      />
                      <input
                        type="range"
                        min="0.1"
                        max="1"
                        step="0.01"
                        value={intensityDraft}
                        onChange={(e) =>
                          setIntensityDraft(parseFloat(e.target.value))
                        }
                        disabled={cooldownActive || isSavingIntensity}
                        aria-label={t("fitness.intensity")}
                        className="absolute inset-0 h-full w-full cursor-pointer appearance-none bg-transparent opacity-0 disabled:cursor-not-allowed"
                      />
                    </div>
                    <div className="mt-1.5 flex justify-between text-[9px] font-bold uppercase tracking-widest text-on-surface-variant/70">
                      <span>{t("fitness.skills")}</span>
                      <span>{t("fitness.balance")}</span>
                      <span>{t("fitness.stamina")}</span>
                    </div>
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[10px] text-on-surface-variant">
                        {t("fitness.lastAdjusted")}:{" "}
                        {team?.trainingIntensityLastChangedAt
                          ? new Date(
                              team.trainingIntensityLastChangedAt,
                            ).toLocaleDateString(locale)
                          : t("fitness.neverAdjusted")}
                      </span>
                      <button
                        type="button"
                        onClick={handleSaveIntensity}
                        disabled={!canSaveIntensity}
                        className="rounded-full bg-primary px-3 py-1.5 text-[9px] font-black uppercase tracking-widest text-on-primary transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        {cooldownActive
                          ? t("fitness.weeklyLockedShort")
                          : isSavingIntensity
                            ? t("fitness.saving")
                            : t("fitness.save")}
                      </button>
                    </div>
                    {cooldownActive && (
                      <p className="mt-2 text-[10px] leading-relaxed text-signal-gold/85">
                        {t("fitness.weeklyLocked", {
                          date: new Date(cooldownUntil).toLocaleDateString(
                            locale,
                          ),
                        })}
                      </p>
                    )}
                    {intensityNotice && (
                      <p
                        className={`mt-2 text-[10px] ${
                          intensityNotice.type === "success"
                            ? "text-primary"
                            : "text-error"
                        }`}
                      >
                        {intensityNotice.message}
                      </p>
                    )}
                  </div>
                </div>
              </div>
            )}

            <div className="mt-4 rounded-xl border border-outline-variant/10 bg-surface-container/35 p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="font-headline text-xs font-black uppercase tracking-[0.18em] text-on-surface-variant">
                    {t("fitness.weekly")}
                  </h3>
                  <p className="mt-1 font-body text-[11px] text-on-surface-variant/80">
                    {t("fitness.weeklyHint")}
                  </p>
                </div>
                {latestUpdate && (
                  <span className="shrink-0 rounded-full border border-outline-variant/15 bg-surface-container/70 px-2.5 py-1 text-[9px] font-black uppercase tracking-widest text-on-surface-variant">
                    {t("fitness.week", {
                      season: latestUpdate.season,
                      week: latestUpdate.week,
                    })}
                  </span>
                )}
              </div>

              {isLoading ? (
                <SkeletonRows rows={2} />
              ) : staminaChanges.length === 0 ? (
                <div className="mt-4 flex items-center gap-3 rounded-lg border border-dashed border-outline-variant/15 px-3 py-4">
                  <AppIcon
                    name="trending_flat"
                    className="text-xl text-on-surface-variant/40"
                  />
                  <p className="font-body text-xs text-on-surface-variant">
                    {t("fitness.weeklyEmpty")}
                  </p>
                </div>
              ) : (
                <div className="mt-3 max-h-56 space-y-1.5 overflow-y-auto pr-1">
                  {staminaChanges.map((change) => (
                    <div
                      key={change.playerId}
                      className="flex items-center justify-between gap-3 rounded-lg bg-surface-container/55 px-3 py-2"
                    >
                      <span className="truncate font-headline text-xs font-bold text-on-surface">
                        {change.playerName}
                      </span>
                      <span className="flex shrink-0 items-center gap-2 font-mono text-[11px]">
                        <span className="text-on-surface-variant/60">
                          {change.oldValue}
                        </span>
                        <AppIcon
                          name="arrow_forward"
                          className="text-[13px] text-on-surface-variant/40"
                        />
                        <span className="font-headline font-black text-primary">
                          {change.newValue}
                        </span>
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

interface StatusPillProps {
  icon: MaterialIconName;
  label: string;
  value: string;
  tone: "error" | "primary" | "gold";
}

function StatusPill({ icon, label, value, tone }: StatusPillProps) {
  const toneClass = {
    error: "text-error border-error/20 bg-error/10",
    primary: "text-primary border-primary/20 bg-primary/10",
    gold: "text-amber-300 border-signal-gold/20 bg-signal-gold/10",
  }[tone];

  return (
    <div
      className={`flex items-center gap-2.5 rounded-full border px-3.5 py-2 ${toneClass}`}
    >
      <AppIcon name={icon} className="text-base" />
      <span className="text-[9px] font-black uppercase tracking-widest opacity-70">
        {label}
      </span>
      <span className="font-headline text-sm font-black">{value}</span>
    </div>
  );
}

interface PanelHeaderProps {
  icon: MaterialIconName;
  title: string;
  subtitle: string;
  right?: ReactNode;
}

function PanelHeader({ icon, title, subtitle, right }: PanelHeaderProps) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-outline-variant/10 bg-surface-container/60">
          <AppIcon name={icon} className="text-xl text-primary" />
        </div>
        <div>
          <h2 className="font-headline text-xl font-black uppercase tracking-tight text-on-surface">
            {title}
          </h2>
          <p className="mt-0.5 font-body text-xs text-on-surface-variant">
            {subtitle}
          </p>
        </div>
      </div>
      {right}
    </div>
  );
}

function MiniStat({
  label,
  value,
  tone = "default",
}: {
  label: string;
  value: string;
  tone?: "default" | "primary";
}) {
  return (
    <div>
      <div className="text-[9px] font-black uppercase tracking-widest text-on-surface-variant/65">
        {label}
      </div>
      <div
        className={`mt-0.5 font-headline text-sm font-black ${
          tone === "primary" ? "text-primary" : "text-on-surface"
        }`}
      >
        {value}
      </div>
    </div>
  );
}

function IntensityRing({ percent }: { percent: number }) {
  const t = useTranslations("medical");
  const radius = 44;
  const circumference = 2 * Math.PI * radius;

  return (
    <div className="relative h-32 w-32 shrink-0">
      <svg
        viewBox="0 0 120 120"
        className="h-full w-full -rotate-90"
        aria-hidden="true"
      >
        <circle
          cx="60"
          cy="60"
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeWidth="8"
          className="text-outline-variant/15"
        />
        <circle
          cx="60"
          cy="60"
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={`${(circumference * percent) / 100} ${circumference}`}
          className="text-primary transition-[stroke-dasharray] duration-500"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-headline text-3xl font-black text-on-surface">
          {percent}%
        </span>
        <span className="mt-0.5 text-[9px] font-black uppercase tracking-widest text-on-surface-variant">
          {t("fitness.stamina")}
        </span>
      </div>
    </div>
  );
}

function InjuryRow({ player }: { player: PlayerInjuryStatus }) {
  const t = useTranslations("medical");
  const isMinor = player.injuryState === "minor";
  const weeks = Math.max(1, formatRecoveryWeeks(player.estimatedRecoveryDays ?? 0));
  const recoveryPct = Math.max(
    0,
    Math.min(100, Math.round(100 - player.currentInjuryValue)),
  );
  const injuryLabel = player.injuryType
    ? t(`injuryTypes.${player.injuryType}`)
    : "—";

  return (
    <div
      className={`relative overflow-hidden rounded-xl border bg-surface-container/35 p-3.5 ${
        isMinor ? "border-signal-gold/20" : "border-error/20"
      }`}
    >
      <div
        className={`absolute inset-y-0 left-0 w-0.5 ${
          isMinor ? "bg-signal-gold" : "bg-error"
        }`}
      />
      <div className="flex items-start gap-3">
        <div
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full border text-xs font-black ${
            isMinor
              ? "border-signal-gold/25 bg-signal-gold/10 text-amber-300"
              : "border-error/25 bg-error/10 text-error"
          }`}
        >
          {initials(player.playerName)}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="truncate font-headline text-sm font-black text-on-surface">
              {player.playerName}
            </span>
            <span
              className={`rounded-full border px-2 py-0.5 text-[9px] font-black uppercase tracking-wider ${
                isMinor
                  ? "border-signal-gold/30 bg-signal-gold/10 text-amber-300"
                  : "border-error/30 bg-error/10 text-error"
              }`}
            >
              {t(isMinor ? "active.minorTag" : "active.severeTag")}
            </span>
          </div>

          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] text-on-surface-variant">
            <span className="inline-flex items-center gap-1">
              <AppIcon
                name={INJURY_TYPE_ICONS[player.injuryType ?? "other"] ?? "medical_services"}
                className="text-sm"
              />
              {injuryLabel}
            </span>
            <span className="text-on-surface-variant/30">·</span>
            <span>
              {t("care.injuryValue", {
                n: Math.round(player.currentInjuryValue),
              })}
            </span>
          </div>

          <div className="mt-2 flex items-center gap-2">
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-container">
              <div
                className={`h-full rounded-full ${
                  isMinor ? "bg-signal-gold" : "bg-error"
                }`}
                style={{ width: `${recoveryPct}%` }}
              />
            </div>
            <span className="w-9 text-right text-[9px] font-bold text-on-surface-variant">
              {recoveryPct}%
            </span>
          </div>
        </div>

        <div className="shrink-0 pl-1 text-right">
          <div className="font-headline text-2xl font-black leading-none text-on-surface">
            {weeks}
            <span className="ml-0.5 text-[10px] font-bold uppercase text-on-surface-variant">
              {t("care.weekUnit")}
            </span>
          </div>
          <div className="mt-1 text-[9px] font-black uppercase tracking-widest text-on-surface-variant/65">
            {t("care.etaLabel")}
          </div>
        </div>
      </div>
    </div>
  );
}

function StaffPortrait({
  name,
  portraitKey,
  className = "",
}: {
  name: string;
  portraitKey?: string;
  className?: string;
}) {
  const url =
    portraitKey && STAFF_PORTRAIT_BASE_URL
      ? `${STAFF_PORTRAIT_BASE_URL}/96/${portraitKey}.webp`
      : null;

  if (url) {
    return (
      <img
        src={url}
        alt={name}
        loading="lazy"
        className={`shrink-0 rounded-lg border border-outline-variant/15 object-cover ${className}`}
      />
    );
  }

  return (
    <div
      className={`flex shrink-0 items-center justify-center rounded-lg border border-primary/20 bg-gradient-to-br from-primary/20 to-surface-container font-headline text-lg font-black text-primary ${className}`}
    >
      {initials(name)}
    </div>
  );
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");
}

function SkeletonBlock() {
  return <div className="mt-5 h-28 animate-pulse rounded-xl bg-surface-container/30" />;
}

function SkeletonRows({ rows }: { rows: number }) {
  return (
    <div className="mt-3 space-y-2">
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="h-16 rounded-xl bg-surface-container/30 animate-pulse"
        />
      ))}
    </div>
  );
}

export default function MedicalPage() {
  return (
    <Suspense fallback={null}>
      <MedicalPageContent />
    </Suspense>
  );
}
