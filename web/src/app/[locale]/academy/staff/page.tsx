"use client";

import { AcademyFoundPanel } from "@/components/academy/AcademyFound";
import { AppIcon } from "@/components/icons/AppIcon";
import { useAuth } from "@/contexts/AuthContext";
import { AcademySkillGrid, FogLegend } from "@/components/academy/AcademyFog";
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
import { getSpecialtyLabel } from "@/lib/specialties";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useState } from "react";

const STAFF_PORTRAIT_BASE_URL = (process.env.NEXT_PUBLIC_STAFF_PORTRAIT_BASE_URL ?? "").replace(/\/+$/, "");

type AcademyRole = "coach" | "scout";

const ROLE_ICONS: Record<AcademyRole, "school" | "visibility"> = {
  coach: "school",
  scout: "visibility",
};

// Fallback salary ladder, used before /staffs/cost-summary has loaded.
const SALARY_FALLBACK: Record<number, number> = { 1: 500, 2: 2000, 3: 8000 };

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
  onCall?: () => void;
  onHire: (role: AcademyRole) => void;
  onFire: (role: AcademyRole, staff: AcademyStaff) => void;
}) {
  const t = useTranslations("youth.academy");
  const icon = ROLE_ICONS[role];
  const roleLabel = role === "coach" ? t("staff.coach") : t("staff.scout");
  const roleHint = role === "coach" ? t("staff.coachHint") : t("staff.scoutHint");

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
            label={role === "scout" ? t("scouting.callsLeft") : t("staff.levelLabel")}
            value={role === "scout" ? callsLeft + "/" + callsTotal : coachLevelLabel(staff.level)}
          />
          <DetailRow label={t("staff.contractExpiry")} value={formatDate(staff.contractExpiry)} />
        </div>
        <div className="mt-auto pt-3">
          {role === "scout" && onCall ? (
            <button
              type="button"
              disabled={busy || callsLeft <= 0 || recruitedThisWeek}
              onClick={onCall}
              className="mb-2 flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-3 py-2 font-label text-[10px] font-bold uppercase tracking-wider text-on-primary transition hover:bg-primary/90 disabled:opacity-40"
            >
              <AppIcon name="search" className="text-[13px]" />
              {t("scouting.call")}
              <span className="tabular-nums opacity-70">
                {callsLeft}/{callsTotal}
              </span>
            </button>
          ) : null}
          <div className="flex items-center gap-2">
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
    </div>
  );
}

function CandidateCard({
  offer,
  busy,
  onSign,
  onDiscard,
}: {
  offer: AcademyOffer;
  busy: boolean;
  onSign: () => void;
  onDiscard: () => void;
}) {
  const t = useTranslations("youth.academy");
  const tSkills = useTranslations("squad.skills");
  const initials = offer.name
    .split(" ")
    .map((part) => part.charAt(0))
    .slice(0, 2)
    .join("")
    .toUpperCase();

  return (
    <article className="flex flex-col rounded-2xl border border-outline-variant/15 bg-surface-container-low p-4">
      <header className="flex items-start gap-3">
        <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-outline-variant/20 bg-surface-container font-headline text-sm font-black text-primary">
          {initials}
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate font-headline text-sm font-bold text-on-surface">{offer.name}</div>
          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-label text-[10px] uppercase tracking-wider text-on-surface-variant">
            <span className="rounded border border-outline-variant/20 px-1.5 py-0.5">{offer.position ?? "-"}</span>
            <span>{offer.age}</span>
            <span className="text-outline-variant">/</span>
            <span className="font-bold text-on-surface">{offer.overall}</span>
          </div>
        </div>
        <span className="rounded border border-outline-variant/20 px-1.5 py-0.5 font-label text-[8px] uppercase tracking-wider text-on-surface-variant">
          {offer.potentialTier ?? t("potentialUnknown")}
        </span>
      </header>

      <div className="mt-3">
        <AcademySkillGrid skills={offer.skills} nameOf={(key) => tSkills(key)} columns={1} />
      </div>

      <div className="mt-4 flex gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={onSign}
          className="flex-1 rounded-lg bg-primary px-3 py-1.5 font-label text-[10px] font-bold uppercase tracking-wider text-on-primary transition hover:bg-primary/90 disabled:opacity-40"
        >
          {t("scouting.sign")}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={onDiscard}
          className="rounded-lg border border-outline-variant/25 px-3 py-1.5 font-label text-[10px] uppercase tracking-wider text-on-surface-variant transition hover:border-error/40 hover:text-error disabled:opacity-40"
        >
          {t("scouting.discard")}
        </button>
      </div>
    </article>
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
    const lines: string[] = [
      t("scouting.pitchIntro", { name: offer.name, age: offer.age, days: offer.ageDays }),
    ];
    const known = offer.skills.filter((skill) => skill.known && skill.current !== null);
    if (known.length === 0) lines.push(t("scouting.pitchUnknown"));
    for (const skill of known) {
      const current = skill.current ?? 0;
      const potential = Math.max(current, skill.potential ?? current);
      lines.push(
        t("scouting.pitchSkill", {
          skill: tSkills(skill.key),
          current: getSkillTierLabel(current, locale),
          currentLevel: current,
          potential: getSkillTierLabel(potential, locale),
          potentialLevel: potential,
        }),
      );
    }
    if (offer.specialty) {
      lines.push(
        t("scouting.pitchSpecialty", {
          specialty: getSpecialtyLabel(offer.specialty.code, locale),
          tier: offer.specialty.tier ?? "",
        }),
      );
    }
    lines.push(t("scouting.pitchOutro"));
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
            <div className="font-label text-[10px] uppercase tracking-wider text-on-surface-variant">
              {offer.position ?? "-"} · {offer.age} · {"OVR " + offer.overall}
            </div>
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

export default function AcademyStaffPage() {
  const t = useTranslations("youth.academy");
  const { team } = useAuth();
  const [state, setState] = useState<AcademyStaffState | null>(null);
  const [cost, setCost] = useState<StaffCostSummary | null>(null);
  const [overview, setOverview] = useState<AcademyOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [hiring, setHiring] = useState<AcademyRole | null>(null);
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
    } catch {
      setNotice({ kind: "error", text: t("staff.loadFailed") });
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 3200);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const openHire = (role: AcademyRole) => {
    const current = role === "coach" ? state?.coach : state?.scout;
    setPickedLevel(current ? Math.min(current.level + 1, 3) : 1);
    setHiring(role);
  };

  const runHire = async () => {
    if (!hiring) return;
    setBusy(true);
    try {
      const next =
        hiring === "coach" ? await api.academy.hireCoach(pickedLevel) : await api.academy.hireScout(pickedLevel);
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
      const next = fireTarget.role === "coach" ? await api.academy.fireCoach() : await api.academy.fireScout();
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

  if (!team) {
    return (
      <div className="mx-auto max-w-6xl px-6 py-16 text-center text-sm text-on-surface-variant">
        {t("ownTeamOnly")}
      </div>
    );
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

  const maxLevel = hiring === "coach" ? (state?.coachMaxLevel ?? 3) : (state?.scoutMaxLevel ?? 3);
  const salaryForLevel = cost?.salaryByLevel?.[pickedLevel] ?? SALARY_FALLBACK[pickedLevel] ?? 0;
  const feeForLevel = cost?.signingFeesByLevel?.[pickedLevel] ?? salaryForLevel * 11;
  const incumbent = hiring === "coach" ? state?.coach : hiring === "scout" ? state?.scout : null;

  return (
    <div className="mx-auto max-w-6xl px-6 py-8 lg:px-10 lg:py-10">
      <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="mb-2 font-label text-[10px] font-black uppercase tracking-[0.24em] text-primary/70">
            Academy operations
          </p>
          <h1 className="font-headline text-4xl font-bold tracking-tight text-on-surface">{t("staff.title")}</h1>
          <p className="mt-2 max-w-2xl text-sm text-on-surface-variant">{t("staff.subtitle")}</p>
        </div>
        <div className="text-right">
          <div className="font-headline text-2xl font-black tabular-nums text-on-surface">
            {formatMoney(state?.payroll ?? 0)}
          </div>
          <div className="font-label text-[10px] uppercase tracking-[0.12em] text-outline">{t("staff.payroll")}</div>
        </div>
      </header>

      <div className="mx-auto grid max-w-3xl gap-4 sm:grid-cols-2">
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
      </div>

      <p className="mt-6 text-center text-xs text-on-surface-variant">
        {t("staff.capHint")}
        {state ? " · " + t("staff.senior") + " " + state.seniorStaffCount + "/" + state.maxSeniorStaff : null}
      </p>

      {board?.boom ? (
        <div className="mx-auto mt-8 flex max-w-5xl items-center gap-2 rounded-xl border border-amber-400/30 bg-amber-400/10 px-4 py-2.5">
          <AppIcon name="auto_awesome" className="text-sm text-amber-300" />
          <div>
            <div className="font-label text-[10px] font-bold uppercase tracking-wider text-amber-200">
              {t("intakeBoom")}
            </div>
            <div className="font-headline text-[11px] text-amber-100/70">{t("scouting.boomHint")}</div>
          </div>
        </div>
      ) : null}

      {board?.recruitedThisWeek ? (
        <div className="mx-auto mt-4 max-w-5xl rounded-xl border border-primary/30 bg-primary/10 px-4 py-2.5 font-headline text-[12px] text-primary">
          {t("scouting.recruitedHint")}
        </div>
      ) : null}

      <section className="mx-auto mt-10 max-w-5xl">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-label text-[10px] font-black uppercase tracking-[0.18em] text-on-surface-variant">
            {t("scouting.candidates")}
          </h2>
          <FogLegend />
        </div>
        {!board || board.candidates.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-outline-variant/25 px-6 py-12 text-center">
            <AppIcon name="search_off" className="text-2xl text-on-surface-variant/60" />
            <p className="mt-3 font-headline text-sm text-on-surface-variant">{t("scouting.empty")}</p>
            <p className="mt-1 font-headline text-[11px] text-on-surface-variant/70">
              {t("scouting.emptyHint")}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {board.candidates.map((offer) => (
              <CandidateCard
                key={offer.id}
                offer={offer}
                busy={busy}
                onSign={() => signCandidate(offer)}
                onDiscard={() => discardCandidate(offer)}
              />
            ))}
          </div>
        )}
      </section>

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
                  {hiring === "coach" ? t("staff.coachHint") : t("staff.scoutHint")}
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
              <DetailRow label={t("staff.signingFee")} value={formatMoney(feeForLevel)} />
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
