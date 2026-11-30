"use client";

import { AcademyFoundPanel } from "@/components/academy/AcademyFound";
import { AcademyLoading } from "@/components/academy/AcademyUi";
import { AppIcon } from "@/components/icons/AppIcon";
import { OwnTeamOnlyNotice, useOwnTeamAccess } from "@/components/OwnTeamOnlyNotice";
import { useAuth } from "@/contexts/AuthContext";
import {
  api,
  type AcademyOffer,
  type AcademyOverview,
  type AcademyScoutingState,
  type AcademyStaff,
  type AcademyStaffState,
  type StaffCostSummary,
} from "@/lib/api";
import { coachLevelColorClass, coachLevelLabel } from "@/lib/coach-level";
import { getSkillTierLabel } from "@/lib/skill-tier";
import { getSpecialtyLabel, getSpecialtyTierLabel } from "@/lib/specialties";
import { useLocale, useTranslations } from "next-intl";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";

const STAFF_PORTRAIT_BASE_URL = (process.env.NEXT_PUBLIC_STAFF_PORTRAIT_BASE_URL ?? "").replace(/\/+$/, "");

type AcademyRole = "coach" | "scout" | "analyst";

const ROLE_ICONS: Record<AcademyRole, "school" | "visibility" | "analytics"> = {
  coach: "school",
  scout: "visibility",
  analyst: "analytics",
};

// Fallback salary ladder, used before /staffs/cost-summary has loaded.
const SALARY_FALLBACK: Record<number, number> = { 1: 5000, 2: 10000, 3: 20000 };

function formatDate(value: string): string {
  return new Date(value).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

function formatMoney(value: number): string {
  return "$" + value.toLocaleString();
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-on-surface-variant">{label}</span>
      <span className="font-semibold text-on-surface">{value}</span>
    </div>
  );
}

function StaffCard({
  role,
  staff,
  busy,
  callsLeft = 0,
  callsTotal = 0,
  recruitedThisWeek = false,
  observationNextWeek = 1,
  onCall,
  onHire,
  onFire,
}: {
  role: AcademyRole;
  staff: AcademyStaff | null;
  busy: boolean;
  callsLeft?: number;
  callsTotal?: number;
  recruitedThisWeek?: boolean;
  /** Analyst card: next week's observation budget. */
  observationNextWeek?: number;
  onCall?: () => void;
  onHire: (role: AcademyRole) => void;
  onFire: (role: AcademyRole, staff: AcademyStaff) => void;
}) {
  const t = useTranslations("youth.academy");
  const icon = ROLE_ICONS[role];
  const roleLabel = t("staff." + role);
  const roleHint = t("staff." + role + "Hint");

  if (!staff) {
    return (
      <button
        type="button"
        disabled={busy}
        onClick={() => onHire(role)}
        className="group flex min-h-64 flex-col items-center justify-center rounded-2xl border border-dashed border-outline-variant/30 bg-surface-container-low/50 p-5 text-center transition hover:border-primary/50 hover:bg-primary/5 disabled:opacity-60"
      >
        <span className="flex h-14 w-14 items-center justify-center rounded-2xl border border-outline-variant/20 bg-surface-container/60 text-on-surface-variant transition group-hover:border-primary/40 group-hover:text-primary">
          <AppIcon name={icon} className="text-2xl" />
        </span>
        <span className="mt-4 text-sm font-semibold text-on-surface">{t("staff.emptySlot")}</span>
        <span className="mt-1 px-4 text-center text-xs text-on-surface-variant">{roleLabel}</span>
        <span className="mt-2 px-4 text-center text-[11px] leading-relaxed text-on-surface-variant/70">{roleHint}</span>
      </button>
    );
  }

  const portraitUrl =
    staff.portraitKey && STAFF_PORTRAIT_BASE_URL
      ? STAFF_PORTRAIT_BASE_URL + "/360/" + staff.portraitKey + ".webp"
      : null;

  return (
    <div className="flex min-h-64 flex-col overflow-hidden rounded-2xl border border-outline-variant/15 bg-surface-container-low shadow-[0_16px_40px_rgba(0,0,0,0.28)]">
      <div className="relative aspect-[4/5] w-full overflow-hidden bg-surface-container">
        {portraitUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={portraitUrl}
            alt={staff.name}
            srcSet={
              STAFF_PORTRAIT_BASE_URL + "/96/" + staff.portraitKey + ".webp 96w, " +
              STAFF_PORTRAIT_BASE_URL + "/360/" + staff.portraitKey + ".webp 360w"
            }
            sizes="(min-width: 640px) 33vw, 100vw"
            className="h-full w-full object-cover"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center">
            <AppIcon name={icon} className="text-5xl text-on-surface-variant/60" />
          </div>
        )}
        <span className="absolute left-2 top-2 flex h-7 w-7 items-center justify-center rounded-lg bg-black/55 text-white/90 backdrop-blur">
          <AppIcon name={icon} className="text-[14px]" />
        </span>
        <span
          className={
            "absolute right-2 top-2 rounded-full border border-black/20 bg-black/65 px-2 py-1 font-label text-[10px] font-bold backdrop-blur " +
            coachLevelColorClass(staff.level)
          }
        >
          {coachLevelLabel(staff.level)}
        </span>
      </div>
      <div className="flex flex-1 flex-col p-4">
        <div className="truncate font-headline text-base font-bold text-on-surface">{staff.name}</div>
        <div className="mt-1 text-xs font-medium text-primary">{roleLabel}</div>
        <div className="mt-3 space-y-1.5 border-t border-outline-variant/10 pt-3 text-[11px]">
          <DetailRow label={t("staff.salary")} value={formatMoney(staff.salary) + " / " + t("staff.week")} />
          <DetailRow
            label={
              role === "scout"
                ? t("scouting.callsLeft")
                : role === "analyst"
                  ? t("staff.observationWeekly")
                  : t("staff.levelLabel")
            }
            value={
              role === "scout"
                ? callsLeft + "/" + callsTotal
                : role === "analyst"
                  ? t("staff.observationValue", { points: observationNextWeek })
                  : coachLevelLabel(staff.level)
            }
          />
          <DetailRow label={t("staff.contractExpiry")} value={formatDate(staff.contractExpiry)} />
        </div>
        <div className="mt-auto flex items-center gap-2 pt-3">
          {role === "scout" && onCall ? (
            <button
              type="button"
              disabled={busy || callsLeft <= 0 || recruitedThisWeek}
              onClick={onCall}
              aria-label={t("scouting.call")}
              title={t("scouting.call")}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-primary/40 bg-primary/15 text-primary transition hover:bg-primary/25 disabled:opacity-35"
            >
              <AppIcon name="call" className="text-[15px]" />
            </button>
          ) : null}
          <button
            type="button"
            disabled={busy}
            onClick={() => onHire(role)}
            className="flex-1 rounded-lg border border-outline-variant/25 px-3 py-2 font-label text-[10px] font-bold uppercase tracking-wider text-on-surface-variant transition hover:border-primary/40 hover:text-primary disabled:opacity-50"
          >
            {t("staff.upgrade")}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => onFire(role, staff)}
            className="rounded-lg border border-error/25 px-3 py-2 font-label text-[10px] font-bold uppercase tracking-wider text-error transition hover:bg-error/10 disabled:opacity-50"
          >
            {t("staff.fire")}
          </button>
        </div>
      </div>
    </div>
  );
}

function ScoutPitchDialog({
  offer,
  busy,
  onAccept,
  onReject,
}: {
  offer: AcademyOffer;
  busy: boolean;
  onAccept: () => void;
  onReject: () => void;
}) {
  const t = useTranslations("youth.academy");
  const tSkills = useTranslations("squad.skills");
  const locale = useLocale() === "zh" ? "zh" : "en";
  const pitch = useMemo(() => {
    // Several phrasings per line. The pick is seeded by the offer id and the
    // line's position, so one pitch reads the same on every re-render but
    // two candidates rarely sound alike.
    let seed = 0;
    for (const ch of offer.id) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
    let slot = 0;
    const say = (key: string, values: Record<string, string | number>) => {
      const count = Number(t("scouting." + key + "Count")) || 1;
      const index = (seed + slot * 7919) % count;
      slot += 1;
      return t("scouting." + key + "_" + index, values);
    };
    const lines: string[] = [
      say("pitchIntro", { name: offer.name, age: offer.age, days: offer.ageDays }),
    ];
    const known = offer.skills.filter((skill) => skill.current !== null);
    const ceilings = offer.skills.filter(
      (skill) => skill.current === null && skill.potential !== null,
    );
    if (known.length === 0) lines.push(say("pitchUnknown", {}));
    for (const skill of known) {
      const current = skill.current ?? 0;
      // Ceiling still fogged: say only what the scout saw. Falling back to
      // the current level here made him claim "it tops out at 4".
      if (skill.potential === null) {
        lines.push(
          say("pitchCurrentOnly", {
            skill: tSkills(skill.key),
            current: getSkillTierLabel(current, locale),
            currentLevel: current,
          }),
        );
        continue;
      }
      const potential = Math.max(current, skill.potential);
      lines.push(
        say("pitchSkill", {
          skill: tSkills(skill.key),
          current: getSkillTierLabel(current, locale),
          currentLevel: current,
          potential: getSkillTierLabel(potential, locale),
          potentialLevel: potential,
        }),
      );
    }
    for (const skill of ceilings) {
      const potential = skill.potential as number;
      lines.push(
        say("pitchCeiling", {
          skill: tSkills(skill.key),
          potential: getSkillTierLabel(potential, locale),
          potentialLevel: potential,
        }),
      );
    }
    if (offer.specialty) {
      lines.push(
        say("pitchSpecialty", {
          specialty: getSpecialtyLabel(offer.specialty.code, locale),
          tier: getSpecialtyTierLabel(offer.specialty.tier, locale === "en" ? "en" : "zh"),
        }),
      );
    }
    lines.push(say("pitchOutro", {}));
    return lines.join("\n");
  }, [offer, t, tSkills, locale]);

  // Reduced motion shows the whole pitch at once; otherwise the first frame
  // starts empty and an interval types the lines out.
  const [shown, setShown] = useState(() =>
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? pitch.length
      : 0,
  );
  const done = shown >= pitch.length;

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let cursor = 0;
    const timer = window.setInterval(() => {
      cursor += 2;
      setShown(Math.min(cursor, pitch.length));
      if (cursor >= pitch.length) window.clearInterval(timer);
    }, 24);
    return () => window.clearInterval(timer);
  }, [pitch]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-2xl border border-outline-variant/15 bg-surface-container-high p-6 shadow-2xl">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-full border border-primary/30 bg-primary/10 font-headline text-sm font-black text-primary">
            <AppIcon name="visibility" className="text-base" />
          </div>
          <div className="min-w-0">
            <div className="truncate font-headline text-sm font-bold text-on-surface">{offer.name}</div>
          </div>
        </div>

        <p className="mt-5 min-h-32 whitespace-pre-line font-headline text-sm leading-relaxed text-on-surface">
          {pitch.slice(0, shown)}
          {!done ? (
            <span className="ml-0.5 inline-block h-4 w-[2px] animate-pulse bg-primary align-[-2px]" />
          ) : null}
        </p>

        <div className="mt-6 flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onReject}
            className="rounded-lg border border-outline-variant/25 px-4 py-2 font-label text-[11px] font-bold uppercase tracking-wider text-on-surface-variant transition hover:border-error/40 hover:text-error disabled:opacity-40"
          >
            {t("scouting.reject")}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onAccept}
            className="rounded-lg bg-primary px-4 py-2 font-label text-[11px] font-bold uppercase tracking-wider text-on-primary transition hover:bg-primary/90 disabled:opacity-40"
          >
            {t("scouting.accept")}
          </button>
        </div>
      </div>
    </div>
  );
}

function AcademyStaffContent() {
  const t = useTranslations("youth.academy");
  const { team } = useAuth();
  const { isOwnTeam, authLoading } = useOwnTeamAccess();
  const [state, setState] = useState<AcademyStaffState | null>(null);
  const [cost, setCost] = useState<StaffCostSummary | null>(null);
  const [overview, setOverview] = useState<AcademyOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [hiring, setHiring] = useState<AcademyRole | null>(null);
  const [rolesOpen, setRolesOpen] = useState(false);
  const [pickedLevel, setPickedLevel] = useState(1);
  const [fireTarget, setFireTarget] = useState<{ role: AcademyRole; staff: AcademyStaff } | null>(null);
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [board, setBoard] = useState<AcademyScoutingState | null>(null);
  const [pitch, setPitch] = useState<AcademyOffer | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const ov = await api.academy.overview();
      setOverview(ov);
      if (!ov.academy) return;
      const [staffState, costSummary, scoutingState] = await Promise.all([
        api.academy.staff(),
        api.staff.getCostSummary(),
        api.academy.scouting(),
      ]);
      setState(staffState);
      setCost(costSummary);
      setBoard(scoutingState);
      // The pitch is the only surface for a candidate now, so a call that
      // survived a page reload must not become invisible.
      if (scoutingState.candidates.length > 0) {
        setPitch((current) => current ?? scoutingState.candidates[0]);
      }
    } catch {
      setNotice({ kind: "error", text: t("staff.loadFailed") });
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    if (!isOwnTeam) {
      setLoading(false);
      return;
    }
    void load();
  }, [isOwnTeam, load]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 3200);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (!rolesOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setRolesOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [rolesOpen]);

  const openHire = (role: AcademyRole) => {
    const current = state?.[role] ?? null;
    setPickedLevel(current ? Math.min(current.level + 1, 3) : 1);
    setHiring(role);
  };

  const runHire = async () => {
    if (!hiring) return;
    setBusy(true);
    try {
      const next =
        hiring === "coach"
          ? await api.academy.hireCoach(pickedLevel)
          : hiring === "scout"
            ? await api.academy.hireScout(pickedLevel)
            : await api.academy.hireAnalyst(pickedLevel);
      setState(next);
      setHiring(null);
      setNotice({ kind: "ok", text: t("staff.hired") });
    } catch {
      setNotice({ kind: "error", text: t("staff.hireFailed") });
    } finally {
      setBusy(false);
    }
  };

  const runFire = async () => {
    if (!fireTarget) return;
    setBusy(true);
    try {
      const next =
        fireTarget.role === "coach"
          ? await api.academy.fireCoach()
          : fireTarget.role === "scout"
            ? await api.academy.fireScout()
            : await api.academy.fireAnalyst();
      setState(next);
      setFireTarget(null);
      setNotice({ kind: "ok", text: t("staff.fired") });
    } catch {
      setNotice({ kind: "error", text: t("staff.fireFailed") });
    } finally {
      setBusy(false);
    }
  };

  const callScout = async () => {
    setBusy(true);
    try {
      const before = new Set((board?.candidates ?? []).map((offer) => offer.id));
      const next = await api.academy.callScout();
      setBoard(next);
      const fresh = next.candidates.find((offer) => !before.has(offer.id));
      if (fresh) setPitch(fresh);
    } catch {
      setNotice({ kind: "error", text: t("scouting.callFailed") });
    } finally {
      setBusy(false);
    }
  };

  const signCandidate = async (offer: AcademyOffer) => {
    setBusy(true);
    try {
      setBoard(await api.academy.signCandidate(offer.id));
      setPitch(null);
      setNotice({ kind: "ok", text: t("scouting.signed", { name: offer.name }) });
    } catch {
      setNotice({ kind: "error", text: t("scouting.signFailed") });
    } finally {
      setBusy(false);
    }
  };

  const discardCandidate = async (offer: AcademyOffer) => {
    setBusy(true);
    try {
      setBoard(await api.academy.discardCandidate(offer.id));
      setPitch(null);
      setNotice({ kind: "ok", text: t("scouting.discarded") });
    } catch {
      setNotice({ kind: "error", text: t("scouting.discardFailed") });
    } finally {
      setBusy(false);
    }
  };

  if (!authLoading && (!isOwnTeam || !team)) {
    return <OwnTeamOnlyNotice message={t("ownTeamOnly")} />;
  }

  if (loading && !overview) {
    return (
      <div className="mx-auto max-w-6xl px-6 py-10">
        <div className="h-3 w-32 animate-pulse rounded bg-surface-container" />
        <div className="mt-3 h-10 w-48 animate-pulse rounded-lg bg-surface-container" />
        <div className="mt-8 grid gap-4 sm:grid-cols-2">
          <div className="h-64 animate-pulse rounded-2xl bg-surface-container-low" />
          <div className="h-64 animate-pulse rounded-2xl bg-surface-container-low" />
        </div>
      </div>
    );
  }

  if (!overview?.academy) {
    return <AcademyFoundPanel onFounded={load} />;
  }

  const maxLevel =
    hiring === "coach"
      ? (state?.coachMaxLevel ?? 3)
      : hiring === "scout"
        ? (state?.scoutMaxLevel ?? 3)
        : (state?.analystMaxLevel ?? 3);
  const salaryForLevel = cost?.salaryByLevel?.[pickedLevel] ?? SALARY_FALLBACK[pickedLevel] ?? 0;
  const incumbent = hiring ? (state?.[hiring] ?? null) : null;

  return (
    <div className="mx-auto max-w-6xl px-6 py-8 lg:px-10 lg:py-10">
      {/* Title strip, same as the senior /staff page */}
      <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="font-headline text-4xl font-bold tracking-tight text-on-surface">
              {t("staff.title")}
            </h1>
            <button
              type="button"
              onClick={() => setRolesOpen(true)}
              aria-label={t("staff.rolesTitle")}
              title={t("staff.rolesTitle")}
              className="mt-1 flex h-8 w-8 items-center justify-center rounded-full text-on-surface-variant transition-colors hover:bg-white/5 hover:text-primary"
            >
              <AppIcon name="info" className="text-xl" />
            </button>
          </div>
          <p className="mt-2 max-w-2xl text-sm text-on-surface-variant">{t("staff.subtitle")}</p>
        </div>
      </header>

      {/* Three cards, centred. Each card is one track of the senior page's
          5-column grid (max-w-6xl content / 5 tracks, gap-4), so width and —
          via aspect-[4/5] — height match a senior staff card exactly. */}
      <div className="grid justify-center gap-4 sm:grid-cols-2 xl:grid-cols-[repeat(3,calc((100%-4rem)/5))]">
          <StaffCard
            role="coach"
            staff={state?.coach ?? null}
            busy={busy}
            onHire={openHire}
            onFire={(role, staff) => setFireTarget({ role, staff })}
          />
          <StaffCard
            role="scout"
            staff={state?.scout ?? null}
            busy={busy}
            callsLeft={board?.callsLeft ?? 0}
            callsTotal={board?.callsTotal ?? state?.callsTotal ?? 0}
            recruitedThisWeek={board?.recruitedThisWeek ?? false}
            onCall={callScout}
            onHire={openHire}
            onFire={(role, staff) => setFireTarget({ role, staff })}
          />
          <StaffCard
            role="analyst"
            staff={state?.analyst ?? null}
            busy={busy}
            observationNextWeek={state?.observationNextWeek ?? 1}
            onHire={openHire}
            onFire={(role, staff) => setFireTarget({ role, staff })}
          />
      </div>

      {rolesOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
          onClick={() => setRolesOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="academy-roles-title"
            onClick={(event) => event.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-outline-variant/15 bg-surface-container-high p-6 shadow-2xl"
          >
            <div className="mb-4 flex items-start justify-between gap-3">
              <h2 id="academy-roles-title" className="font-headline text-xl font-bold text-on-surface">
                {t("staff.rolesTitle")}
              </h2>
              <button
                type="button"
                onClick={() => setRolesOpen(false)}
                aria-label={t("cancel")}
                className="rounded-lg p-1 text-on-surface-variant hover:text-on-surface"
              >
                <AppIcon name="close" />
              </button>
            </div>
          <ul className="space-y-2.5">
            <li className="rounded-xl border-l-2 border-l-primary bg-surface-container/60 px-3 py-2.5">
              <div className="flex items-center gap-2 font-headline text-body font-bold text-on-surface">
                <AppIcon name={ROLE_ICONS.coach} className="text-[16px] text-primary" />
                {t("staff.coach")}
              </div>
              <p className="mt-1 text-label leading-relaxed text-on-surface-variant">{t("staff.coachHint")}</p>
            </li>
            <li className="rounded-xl border-l-2 border-l-secondary bg-surface-container/60 px-3 py-2.5">
              <div className="flex items-center gap-2 font-headline text-body font-bold text-on-surface">
                <AppIcon name={ROLE_ICONS.scout} className="text-[16px] text-secondary" />
                {t("staff.scout")}
              </div>
              <p className="mt-1 text-label leading-relaxed text-on-surface-variant">{t("staff.scoutHint")}</p>
            </li>
            <li className="rounded-xl border-l-2 border-l-tertiary bg-surface-container/60 px-3 py-2.5">
              <div className="flex items-center gap-2 font-headline text-body font-bold text-on-surface">
                <AppIcon name={ROLE_ICONS.analyst} className="text-[16px] text-tertiary" />
                {t("staff.analyst")}
              </div>
              <p className="mt-1 text-label leading-relaxed text-on-surface-variant">{t("staff.analystHint")}</p>
            </li>
          </ul>
          <p className="mt-4 border-t border-white/5 pt-3 text-[11px] leading-relaxed text-outline">{t("staff.capHint")}</p>
            <p className="mt-4 border-t border-white/5 pt-3 text-[11px] leading-relaxed text-outline">{t("staff.capHint")}</p>
          </div>
        </div>
      ) : null}

      {hiring ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm" onClick={() => setHiring(null)}>
          <div
            className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-outline-variant/15 bg-surface-container-high p-6 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-headline text-xl font-bold text-on-surface">{t("staff.hireTitle")}</h2>
                <p className="mt-1 text-xs text-on-surface-variant">
                  {hiring ? t("staff." + hiring + "Hint") : null}
                </p>
              </div>
              <button type="button" onClick={() => setHiring(null)} className="rounded-lg p-1 text-on-surface-variant hover:text-on-surface">
                <AppIcon name="close" />
              </button>
            </div>

            <div className="mt-5">
              <div className="mb-2 font-label text-[10px] font-bold uppercase tracking-[0.16em] text-on-surface-variant">
                {t("staff.levelLabel")}
              </div>
              <div className="grid grid-cols-3 gap-2">
                {Array.from({ length: maxLevel }, (_, index) => index + 1).map((level) => (
                  <button
                    key={level}
                    type="button"
                    onClick={() => setPickedLevel(level)}
                    className={
                      "flex flex-col items-center gap-1 rounded-xl border px-3 py-3 transition " +
                      (pickedLevel === level
                        ? "border-primary/60 bg-primary/10 text-primary"
                        : "border-outline-variant/20 text-on-surface-variant hover:border-primary/30")
                    }
                  >
                    <span className="flex items-center gap-1 font-headline text-lg font-black">
                      {level}
                      <AppIcon name="star" className="text-[12px]" />
                    </span>
                    <span className="font-label text-[10px] uppercase tracking-wider">
                      {formatMoney(cost?.salaryByLevel?.[level] ?? SALARY_FALLBACK[level] ?? 0)}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-4 space-y-2 rounded-xl bg-surface-container-low p-4 text-xs">
              <DetailRow label={t("staff.weeklySalary")} value={formatMoney(salaryForLevel)} />
            </div>
            <p className="mt-3 text-[11px] leading-relaxed text-on-surface-variant">
              {incumbent ? t("staff.upgradeHint") : t("staff.hireHint")}
            </p>

            <div className="mt-5 flex items-center justify-end gap-2">
              <button type="button" onClick={() => setHiring(null)} className="rounded-lg px-4 py-2 text-xs font-semibold text-on-surface-variant hover:text-on-surface">
                {t("cancel")}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={runHire}
                className="rounded-lg bg-primary px-4 py-2 font-label text-[11px] font-bold uppercase tracking-wider text-on-primary disabled:opacity-40"
              >
                {busy ? t("found.working") : t("staff.hire")}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {fireTarget ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm" onClick={() => setFireTarget(null)}>
          <div
            className="w-full max-w-md rounded-2xl border border-outline-variant/15 bg-surface-container-high p-6 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <h2 className="font-headline text-xl font-bold text-on-surface">{t("staff.fireTitle")}</h2>
            <p className="mt-2 text-sm text-on-surface-variant">
              {t("staff.fireName", { name: fireTarget.staff.name })}
            </p>
            <div className="mt-4 flex items-center justify-between rounded-xl bg-surface-container-low p-4 text-xs">
              <span className="text-on-surface-variant">{t("staff.terminationFee")}</span>
              <span className="font-semibold text-error">{t("staff.noFee")}</span>
            </div>
            <div className="mt-5 flex items-center justify-end gap-2">
              <button type="button" onClick={() => setFireTarget(null)} className="rounded-lg px-4 py-2 text-xs font-semibold text-on-surface-variant hover:text-on-surface">
                {t("cancel")}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={runFire}
                className="rounded-lg bg-error px-4 py-2 font-label text-[11px] font-bold uppercase tracking-wider text-white disabled:opacity-40"
              >
                {t("staff.fire")}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {pitch ? (
        <ScoutPitchDialog
          offer={pitch}
          busy={busy}
          onAccept={() => void signCandidate(pitch)}
          onReject={() => void discardCandidate(pitch)}
        />
      ) : null}

      {notice ? (
        <div
          className={
            "fixed bottom-6 right-6 z-50 rounded-xl border px-4 py-3 text-sm shadow-xl " +
            (notice.kind === "ok" ? "border-primary/30 bg-surface-container-high text-on-surface" : "border-error/40 bg-surface-container-high text-error")
          }
        >
          {notice.text}
        </div>
      ) : null}
    </div>
  );
}

export default function AcademyStaffPage() {
  return (
    <Suspense fallback={<AcademyLoading />}>
      <AcademyStaffContent />
    </Suspense>
  );
}
