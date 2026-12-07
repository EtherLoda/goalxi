"use client";

import { AppIcon } from "@/components/icons/AppIcon";
import { OwnTeamOnlyNotice, useOwnTeamAccess } from "@/components/OwnTeamOnlyNotice";
import { useAuth } from "@/contexts/AuthContext";
import { api, type Staff, type StaffCostSummary } from "@/lib/api";
import { coachLevelColorClass, coachLevelLabel } from "@/lib/coach-level";
import { getSeniorStaffEffect } from "@/lib/staff-effect";
import { useTranslations } from "next-intl";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";

const STAFF_PORTRAIT_BASE_URL = (process.env.NEXT_PUBLIC_STAFF_PORTRAIT_BASE_URL ?? "").replace(/\/+$/, "");

const ROLE_ORDER = [
  { value: "fitness_coach", icon: "fitness_center" },
  { value: "strength_coach", icon: "fitness_center" },
  { value: "technical_coach", icon: "tactics" },
  { value: "psychology_coach", icon: "psychology" },
  { value: "set_piece_coach", icon: "sports_soccer" },
  { value: "goalkeeper_coach", icon: "sports" },
  { value: "team_doctor", icon: "medical_services" },
  { value: "tactical_assistant", icon: "strategy" },
  { value: "finance_director", icon: "payments" },
  { value: "psychology_expert", icon: "psychology" },
] as const;

const NO_EFFECT_ROLES = new Set([
  "tactical_assistant",
]);

const ROLE_TRAINED_SKILLS: Record<string, readonly string[]> = {
  strength_coach: ["pace", "strength"],
  technical_coach: ["finishing", "passing", "dribbling", "defending"],
  psychology_coach: ["positioning", "composure"],
  set_piece_coach: ["freeKicks", "penalties"],
  goalkeeper_coach: ["reflexes", "handling", "aerial"],
};

const ROLE_INDEX = new Map<string, number>(
  ROLE_ORDER.map((role, index) => [role.value, index]),
);

function formatDate(value: string): string {
  return new Date(value).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function formatMoney(value: number): string {
  return `$${value.toLocaleString()}`;
}

function StaffPageContent() {
  const t = useTranslations("staff");
  const tSkills = useTranslations("squad.skills");
  const { team, isLoading: authLoading } = useAuth();
  const { isOwnTeam } = useOwnTeamAccess();

  const [staff, setStaff] = useState<Staff[]>([]);
  const [cost, setCost] = useState<StaffCostSummary | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notification, setNotification] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const [showHireModal, setShowHireModal] = useState(false);
  const [selectedRole, setSelectedRole] = useState("technical_coach");
  const [selectedTrainedSkill, setSelectedTrainedSkill] = useState<string>("finishing");
  const [selectedLevel, setSelectedLevel] = useState(1);
  const [isHiring, setIsHiring] = useState(false);

  const [fireTarget, setFireTarget] = useState<Staff | null>(null);
  const [isFiring, setIsFiring] = useState(false);
  const [busyStaffId, setBusyStaffId] = useState<number | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const [staffList, costSummary] = await Promise.all([
        api.staff.getAll(),
        api.staff.getCostSummary(),
      ]);
      setStaff(staffList);
      setCost(costSummary);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : t("loadFailed"));
    } finally {
      setIsLoading(false);
    }
  }, [t]);

  useEffect(() => {
    if (!authLoading && !isOwnTeam) {
      setIsLoading(false);
      return;
    }
    if (!authLoading && team?.id) {
      void load();
    } else if (!authLoading) {
      setIsLoading(false);
    }
  }, [authLoading, isOwnTeam, team?.id, load]);

  useEffect(() => {
    if (!notification) return;
    const timer = setTimeout(() => setNotification(null), 4000);
    return () => clearTimeout(timer);
  }, [notification]);

  const maxStaff = cost?.maxStaff ?? 5;
  const orderedStaff = useMemo(
    () =>
      [...staff].sort(
        (a, b) =>
          (ROLE_INDEX.get(a.role) ?? 99) - (ROLE_INDEX.get(b.role) ?? 99),
      ),
    [staff],
  );
  const slotCount = Math.max(maxStaff, orderedStaff.length);
  const hasFreeSlot = staff.length < maxStaff;
  const activeRoles = useMemo(
    () => new Set(staff.map((member) => member.role)),
    [staff],
  );

  const formatEffectLines = (
    roleValue: string,
    level: number,
  ): { lines: string[]; isNone: boolean } => {
    const effect = getSeniorStaffEffect(roleValue, level);
    switch (effect.kind) {
      case "fitness_coach":
        return {
          lines: [
            t("effectValues.fitness_coach", {
              percent: effect.recoveryPercent,
            }),
            t("effectValues.fitness_coach_injury", {
              percent: effect.injuryReductionPercent,
            }),
          ],
          isNone: false,
        };
      case "team_doctor":
        return {
          lines: [t("effectValues.team_doctor", { percent: effect.percent })],
          isNone: false,
        };
      case "specialist_coach":
        switch (effect.role) {
          case "strength_coach":
            return {
              lines: [
                t("effectValues.strength_coach", { percent: effect.percent }),
              ],
              isNone: false,
            };
          case "technical_coach":
            return {
              lines: [
                t("effectValues.technical_coach", { percent: effect.percent }),
              ],
              isNone: false,
            };
          case "psychology_coach":
            return {
              lines: [
                t("effectValues.psychology_coach", { percent: effect.percent }),
              ],
              isNone: false,
            };
          case "set_piece_coach":
            return {
              lines: [
                t("effectValues.set_piece_coach", { percent: effect.percent }),
              ],
              isNone: false,
            };
          case "goalkeeper_coach":
            return {
              lines: [
                t("effectValues.goalkeeper_coach", { percent: effect.percent }),
              ],
              isNone: false,
            };
        }
      case "psychology_expert":
        return {
          lines: [
            t("effectValues.psychology_expert_decay", {
              percent: effect.decayPercent,
            }),
            t("effectValues.psychology_expert_recovery", {
              percent: effect.recoveryPercent,
            }),
          ],
          isNone: false,
        };
      case "finance_director":
        return {
          lines: [
            t("effectValues.finance_director_sponsorship", {
              percent: effect.sponsorshipPercent,
            }),
            t("effectValues.finance_director_fans", {
              fans: effect.fansPerTick,
            }),
          ],
          isNone: false,
        };
      case "none":
        return {
          lines: [t("effectValues.none")],
          isNone: true,
        };
    }
  };

  const selectedRoleEffect = formatEffectLines(selectedRole, selectedLevel);

  const selectHireRole = (roleValue: string) => {
    if (NO_EFFECT_ROLES.has(roleValue)) return;
    setSelectedRole(roleValue);
    const skills = ROLE_TRAINED_SKILLS[roleValue];
    setSelectedTrainedSkill(skills?.[0] ?? "");
  };

  const openHireModal = () => {
    const firstAvailable = ROLE_ORDER.find(
      (role) => !activeRoles.has(role.value) && !NO_EFFECT_ROLES.has(role.value),
    );
    if (!firstAvailable) return;
    selectHireRole(firstAvailable.value);
    setSelectedLevel(1);
    setShowHireModal(true);
  };

  const roleSkills = ROLE_TRAINED_SKILLS[selectedRole] ?? null;

  const handleHire = async () => {
    setIsHiring(true);
    try {
      const skillToHire = roleSkills
        ? selectedTrainedSkill || roleSkills[0]
        : undefined;
      await api.staff.hire(selectedRole, selectedLevel, skillToHire);
      setShowHireModal(false);
      setNotification({ type: "success", message: t("hireSuccess") });
      await load();
    } catch (error) {
      setNotification({
        type: "error",
        message: error instanceof Error ? error.message : t("hireFailed"),
      });
    } finally {
      setIsHiring(false);
    }
  };

  const handleFire = async () => {
    if (!fireTarget) return;
    setIsFiring(true);
    try {
      await api.staff.fire(fireTarget.id);
      setFireTarget(null);
      setNotification({ type: "success", message: t("fireSuccess") });
      await load();
    } catch (error) {
      setNotification({
        type: "error",
        message: error instanceof Error ? error.message : t("fireFailed"),
      });
    } finally {
      setIsFiring(false);
    }
  };

  const toggleAutoRenew = async (member: Staff) => {
    setBusyStaffId(member.id);
    try {
      const updated = await api.staff.setAutoRenew(
        member.id,
        !member.autoRenew,
      );
      setStaff((current) =>
        current.map((item) => (item.id === updated.id ? updated : item)),
      );
    } catch (error) {
      setNotification({
        type: "error",
        message: error instanceof Error ? error.message : t("autoRenewFailed"),
      });
    } finally {
      setBusyStaffId(null);
    }
  };

  if (!authLoading && !isOwnTeam) {
    return <OwnTeamOnlyNotice />;
  }

  if (authLoading || (isLoading && !cost)) {
    return (
      <div className="mx-auto max-w-6xl px-6 py-8 lg:px-10 lg:py-10">
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
          {Array.from({ length: 5 }).map((_, index) => (
            <div
              key={index}
              className="h-64 animate-pulse rounded-2xl bg-surface-container-low"
            />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl px-6 py-8 lg:px-10 lg:py-10">
      {notification && (
        <div
          className={`fixed right-6 top-6 z-[60] flex items-center gap-3 rounded-xl border px-4 py-3 text-sm shadow-xl ${
            notification.type === "success"
              ? "border-positive/30 bg-surface-container-high text-positive"
              : "border-error/30 bg-surface-container-high text-error"
          }`}
        >
          <AppIcon
            name={notification.type === "success" ? "check_circle" : "error"}
            className="text-lg"
          />
          <span>{notification.message}</span>
        </div>
      )}

      {loadError && (
        <div className="mb-6 flex items-center justify-between gap-4 rounded-xl border border-error/30 bg-error/5 px-4 py-3 text-sm text-error">
          <span>{loadError}</span>
          <button
            type="button"
            onClick={() => void load()}
            className="rounded-lg border border-error/30 px-3 py-1.5 font-medium hover:bg-error/10"
          >
            {t("retry")}
          </button>
        </div>
      )}

      {!team?.id ? (
        <div className="rounded-2xl border border-outline-variant/15 bg-surface-container-low p-10 text-center text-on-surface-variant">
          {t("loadFailed")}
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
          {Array.from({ length: slotCount }).map((_, index) => {
            const member = orderedStaff[index];
            if (!member) {
              return (
                <button
                  key={`empty-${index}`}
                  type="button"
                  onClick={openHireModal}
                  disabled={!hasFreeSlot}
                  className="group flex min-h-64 flex-col items-center justify-center rounded-2xl border border-dashed border-outline-variant/30 bg-surface-container-low/50 p-5 text-center transition-colors hover:border-primary/50 hover:bg-primary/5 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <span className="flex h-14 w-14 items-center justify-center rounded-2xl border border-outline-variant/20 bg-surface-container text-on-surface-variant transition-colors group-hover:border-primary/40 group-hover:text-primary">
                    <AppIcon name="add" className="text-2xl" />
                  </span>
                  <span className="mt-4 text-sm font-semibold text-on-surface">
                    {t("emptySlot")}
                  </span>
                  <span className="mt-1 text-xs text-on-surface-variant">
                    {hasFreeSlot ? t("emptyHint") : t("full")}
                  </span>
                </button>
              );
            }

            const role = ROLE_ORDER.find((item) => item.value === member.role);
            const effect = formatEffectLines(member.role, member.level);

            return (
              <div
                key={member.id}
                className="flex min-h-64 flex-col overflow-hidden rounded-2xl border border-outline-variant/15 bg-surface-container-low shadow-[0_16px_40px_rgba(0,0,0,0.28)]"
              >
                <div className="relative aspect-[4/5] w-full overflow-hidden bg-surface-container">
                  {member.portraitKey && STAFF_PORTRAIT_BASE_URL ? (
                    <img
                      src={`${STAFF_PORTRAIT_BASE_URL}/360/${member.portraitKey}.webp`}
                      srcSet={`${STAFF_PORTRAIT_BASE_URL}/96/${member.portraitKey}.webp 96w, ${STAFF_PORTRAIT_BASE_URL}/360/${member.portraitKey}.webp 360w`}
                      sizes="(max-width: 640px) 90vw, (max-width: 1280px) 30vw, 18vw"
                      alt={member.name}
                      loading="lazy"
                      decoding="async"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-primary">
                      <AppIcon
                        name={role?.icon ?? "person"}
                        className="text-5xl opacity-60"
                      />
                    </div>
                  )}
                  <span
                    className={`absolute right-2 top-2 rounded-full border border-black/20 bg-black/65 px-2 py-1 font-label text-[10px] font-bold backdrop-blur ${coachLevelColorClass(member.level)}`}
                  >
                    {coachLevelLabel(member.level)}
                  </span>
                  <span className="absolute left-2 top-2 flex h-7 w-7 items-center justify-center rounded-lg border border-white/10 bg-black/55 text-white/80 backdrop-blur">
                    <AppIcon
                      name={role?.icon ?? "person"}
                      className="text-sm"
                    />
                  </span>
                </div>

                <div className="flex flex-1 flex-col p-4">
                  <h2 className="truncate font-headline text-base font-bold text-on-surface">
                    {member.name}
                  </h2>
                  <p className="mt-1 text-xs font-medium text-primary">
                    {t(`roles.${member.role}`)}
                  </p>

                  <div
                    className={`mt-3 rounded-xl border px-2.5 py-2 ${
                      effect.isNone
                        ? "border-signal-amber/20 bg-signal-amber/5"
                        : "border-primary/20 bg-primary/8"
                    }`}
                  >
                    <div className="font-label text-[9px] font-bold uppercase tracking-[0.14em] text-on-surface-variant">
                      {t("effectLabel")}
                    </div>
                    <div
                      className={`mt-0.5 space-y-0.5 text-[11px] font-semibold leading-snug ${
                        effect.isNone ? "text-signal-amber" : "text-primary"
                      }`}
                    >
                      {effect.lines.map((line) => (
                        <div key={line}>{line}</div>
                      ))}
                    </div>
                  </div>

                  <div className="mt-3 space-y-1.5 border-t border-outline-variant/10 pt-3 text-[11px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-on-surface-variant">
                        {t("weeklySalary")}
                      </span>
                      <span className="font-semibold text-on-surface">
                        {formatMoney(member.salary)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-on-surface-variant">
                        {t("contractExpiry")}
                      </span>
                      <span className="font-medium text-on-surface">
                        {formatDate(member.contractExpiry)}
                      </span>
                    </div>
                  </div>

                  <div className="mt-auto flex items-center gap-2 pt-3">
                    <button
                      type="button"
                      onClick={() => void toggleAutoRenew(member)}
                      disabled={busyStaffId === member.id}
                      className={`flex-1 rounded-lg border px-2 py-1.5 text-[10px] font-medium transition-colors ${
                        member.autoRenew
                          ? "border-positive/30 bg-positive/10 text-positive"
                          : "border-outline-variant/25 bg-surface-container text-on-surface-variant"
                      }`}
                    >
                      {t("autoRenew")}
                    </button>
                    <button
                      type="button"
                      onClick={() => setFireTarget(member)}
                      className="rounded-lg border border-error/25 px-2 py-1.5 text-[10px] font-medium text-error transition-colors hover:bg-error/10"
                    >
                      {t("fire")}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {showHireModal && cost && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
          onClick={() => setShowHireModal(false)}
        >
          <div
            className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-outline-variant/15 bg-surface-container-high p-6 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="mb-5 flex items-start justify-between gap-4">
              <div>
                <h2 className="font-headline text-xl font-bold text-on-surface">
                  {t("hireTitle")}
                </h2>
                <p className="mt-1 text-xs text-on-surface-variant">
                  {t("subtitle", { max: maxStaff })}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowHireModal(false)}
                className="rounded-lg p-2 text-on-surface-variant hover:bg-surface-container"
                aria-label={t("cancel")}
              >
                <AppIcon name="close" className="text-lg" />
              </button>
            </div>

            <div className="grid gap-2 sm:grid-cols-2">
              {ROLE_ORDER.map((role) => {
                const hired = activeRoles.has(role.value);
                const unimplemented = NO_EFFECT_ROLES.has(role.value);
                const unavailable = hired || unimplemented;
                const selected = !unavailable && selectedRole === role.value;
                return (
                  <button
                    key={role.value}
                    type="button"
                    disabled={unavailable}
                    onClick={() => selectHireRole(role.value)}
                    className={`flex items-start gap-3 rounded-xl border p-3 text-left transition-colors ${
                      unavailable
                        ? "cursor-not-allowed border-outline-variant/10 bg-surface-container/40 opacity-45"
                        : selected
                          ? "border-primary bg-primary/10"
                          : "border-outline-variant/15 bg-surface-container-low hover:border-primary/40"
                    }`}
                  >
                    <span
                      className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                        selected
                          ? "bg-primary text-on-primary"
                          : "bg-surface-container text-on-surface-variant"
                      }`}
                    >
                      <AppIcon name={role.icon} className="text-base" />
                    </span>
                    <span className="min-w-0">
                      <span className="flex flex-wrap items-center gap-2 text-sm font-semibold text-on-surface">
                        {t(`roles.${role.value}`)}
                        {unimplemented && (
                          <span className="rounded-full border border-signal-amber/25 px-1.5 py-0.5 text-[9px] font-bold text-signal-amber">
                            {t("noEffectBadge")}
                          </span>
                        )}
                      </span>
                      <span className="mt-1 block text-[11px] leading-relaxed text-on-surface-variant">
                        {t(`roleEffects.${role.value}`)}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>

            {roleSkills && (
              <div className="mt-5">
                <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-on-surface-variant">
                  {t("trainedSkill")}
                </p>
                <div className="flex flex-wrap gap-2">
                  {roleSkills.map((skill) => (
                    <button
                      key={skill}
                      type="button"
                      onClick={() => setSelectedTrainedSkill(skill)}
                      className={`rounded-xl border px-3.5 py-2 text-xs font-bold transition-colors ${
                        selectedTrainedSkill === skill
                          ? "border-primary bg-primary/15 text-primary"
                          : "border-outline-variant/15 bg-surface-container-low text-on-surface-variant hover:border-primary/40 hover:text-on-surface"
                      }`}
                    >
                      {tSkills(skill)}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="mt-5">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-on-surface-variant">
                {t("level")}
              </p>
              <div className="grid grid-cols-5 gap-2">
                {[1, 2, 3, 4, 5].map((level) => (
                  <button
                    key={level}
                    type="button"
                    onClick={() => setSelectedLevel(level)}
                    className={`rounded-xl border px-2 py-3 text-center transition-colors ${
                      selectedLevel === level
                        ? "border-primary bg-primary/10"
                        : "border-outline-variant/15 bg-surface-container-low hover:border-primary/40"
                    }`}
                  >
                    <span
                      className={`block font-headline text-base font-black ${coachLevelColorClass(level)}`}
                    >
                      {coachLevelLabel(level)}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-5 space-y-2 rounded-xl bg-surface-container-low p-4 text-sm">
              <div className="flex items-start justify-between gap-4">
                <span className="text-on-surface-variant">
                  {t("effectLabel")}
                </span>
                <span
                  className={`text-right font-semibold ${
                    selectedRoleEffect.isNone
                      ? "text-signal-amber"
                      : "text-primary"
                  }`}
                >
                  {selectedRoleEffect.lines.join(" · ")}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-on-surface-variant">
                  {t("weeklySalary")}
                </span>
                <span className="font-semibold text-on-surface">
                  {formatMoney(cost.salaryByLevel[selectedLevel] ?? 0)}
                </span>
              </div>
            </div>

            <div className="mt-6 flex gap-3">
              <button
                type="button"
                onClick={() => setShowHireModal(false)}
                disabled={isHiring}
                className="flex-1 rounded-lg bg-surface-container px-4 py-2.5 text-sm font-medium text-on-surface hover:bg-surface-container-highest"
              >
                {t("cancel")}
              </button>
              <button
                type="button"
                onClick={() => void handleHire()}
                disabled={
                  isHiring ||
                  activeRoles.has(selectedRole) ||
                  NO_EFFECT_ROLES.has(selectedRole)
                }
                className="flex-1 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-on-primary hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isHiring ? t("hiring") : t("hire")}
              </button>
            </div>
          </div>
        </div>
      )}

      {fireTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
          onClick={() => setFireTarget(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-outline-variant/15 bg-surface-container-high p-6 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <h2 className="font-headline text-xl font-bold text-on-surface">
              {t("fireTitle")}
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-on-surface-variant">
              {t("fireConfirm", { name: fireTarget.name })}
            </p>
            <div className="mt-4 flex items-center justify-between rounded-lg border border-outline-variant/15 bg-surface-container-low px-4 py-3 text-sm">
              <span className="text-on-surface-variant">
                {t("terminationFee")}
              </span>
              <span className="font-semibold text-error">
                {formatMoney(fireTarget.terminationFee)}
              </span>
            </div>
            <div className="mt-6 flex gap-3">
              <button
                type="button"
                onClick={() => setFireTarget(null)}
                disabled={isFiring}
                className="flex-1 rounded-lg bg-surface-container px-4 py-2.5 text-sm font-medium text-on-surface hover:bg-surface-container-highest"
              >
                {t("cancel")}
              </button>
              <button
                type="button"
                onClick={() => void handleFire()}
                disabled={isFiring}
                className="flex-1 rounded-lg bg-error px-4 py-2.5 text-sm font-semibold text-on-error hover:bg-error/90 disabled:opacity-50"
              >
                {isFiring ? t("firing") : t("fire")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function StaffPage() {
  return (
    <Suspense fallback={null}>
      <StaffPageContent />
    </Suspense>
  );
}
