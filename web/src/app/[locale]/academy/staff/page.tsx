"use client";

import { AppIcon } from "@/components/icons/AppIcon";
import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { api, type AcademyStaff, type AcademyStaffState } from "@/lib/api";
import { PageHeader, RatingStars, Toast } from "@/components/academy/AcademyUi";

function money(value: number) {
  return value.toLocaleString();
}

function StaffCard({
  staff,
  role,
  title,
  hint,
  busy,
  onHire,
  onFire,
}: {
  staff: AcademyStaff | null;
  role: "coach" | "scout";
  title: string;
  hint: string;
  busy: boolean;
  onHire: (level: number) => void;
  onFire: () => void;
}) {
  const t = useTranslations("youth.academy");
  const [picking, setPicking] = useState(false);

  const salaryFor = (level: number) => [0, 500, 2000, 8000][level] ?? 0;

  return (
    <section className="rounded-2xl border border-white/5 bg-surface-container/40 p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <AppIcon
              name={role === "coach" ? "school" : "visibility"}
              className="text-base text-primary"
            />
            <h2 className="font-headline text-sm font-black uppercase tracking-wider text-frost">
              {title}
            </h2>
          </div>
          <p className="mt-1 font-headline text-[11px] leading-relaxed text-faint">{hint}</p>
        </div>
        {staff ? (
          <span className="rounded border border-primary/30 bg-primary/10 px-2 py-0.5 font-label text-[9px] uppercase tracking-wider text-primary">
            {t("staff.level", { level: staff.level })}
          </span>
        ) : null}
      </div>

      {staff ? (
        <div className="mt-4 space-y-3">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/10 bg-white/[0.03] font-headline text-sm font-black text-primary">
              {staff.name.slice(0, 2).toUpperCase()}
            </div>
            <div className="min-w-0">
              <div className="truncate font-headline text-sm font-bold text-frost">{staff.name}</div>
              <div className="font-label text-[10px] uppercase tracking-wider text-faint">
                {t("staff.salary")} {money(staff.salary)}/{t("staff.week")}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => setPicking((prev) => !prev)}
              className="rounded-lg border border-white/10 px-3 py-1.5 font-label text-[10px] uppercase tracking-wider text-muted hover:border-primary/40 hover:text-primary disabled:opacity-40"
            >
              {t("staff.upgrade")}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={onFire}
              className="rounded-lg border border-white/10 px-3 py-1.5 font-label text-[10px] uppercase tracking-wider text-faint hover:border-red-400/40 hover:text-red-300 disabled:opacity-40"
            >
              {t("staff.fire")}
            </button>
          </div>
        </div>
      ) : (
        <p className="mt-4 font-headline text-[12px] text-muted">{t("staff.empty")}</p>
      )}

      {(!staff || picking) && (
        <div className="mt-4 border-t border-white/5 pt-3">
          <div className="font-label text-[9px] uppercase tracking-[0.14em] text-faint">
            {staff ? t("staff.upgradeHint") : t("staff.hireHint")}
          </div>
          <div className="mt-2 grid grid-cols-3 gap-2">
            {[1, 2, 3].map((level) => (
              <button
                key={level}
                type="button"
                disabled={busy || (staff !== null && staff.level === level)}
                onClick={() => {
                  setPicking(false);
                  onHire(level);
                }}
                className="rounded-lg border border-white/10 px-2 py-2 text-center transition-colors hover:border-primary/40 disabled:opacity-30"
              >
                <div className="font-headline text-[12px] font-black text-frost">Lv{level}</div>
                <div className="mt-0.5 font-label text-[9px] uppercase tracking-wider text-faint">
                  {money(salaryFor(level))}/{t("staff.week")}
                </div>
                <div className="font-label text-[8px] uppercase tracking-wider text-faint/70">
                  +{money(salaryFor(level) * 11)}
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

export default function AcademyStaffPage() {
  const t = useTranslations("youth.academy");
  const [state, setState] = useState<AcademyStaffState | null>(null);
  const [overview, setOverview] = useState<{ rating: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [fireTarget, setFireTarget] = useState<"coach" | "scout" | null>(null);
  const [toast, setToast] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  const load = useCallback(async () => {
    const [staff, ov] = await Promise.all([api.academy.staff(), api.academy.overview()]);
    setState(staff);
    setOverview(ov.academy ? { rating: ov.academy.rating } : null);
  }, []);

  useEffect(() => {
    let cancelled = false;
    load().catch((err: unknown) => {
      if (!cancelled) {
        setToast({ kind: "error", text: err instanceof Error ? err.message : "load failed" });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [load]);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(id);
  }, [toast]);

  const hire = async (role: "coach" | "scout", level: number) => {
    setBusy(true);
    try {
      const next = role === "coach" ? await api.academy.hireCoach(level) : await api.academy.hireScout(level);
      setState(next);
      setToast({ kind: "success", text: t("staff.hired") });
    } catch (err) {
      setToast({ kind: "error", text: err instanceof Error ? err.message : "hire failed" });
    } finally {
      setBusy(false);
    }
  };

  const confirmFire = async () => {
    if (!fireTarget) return;
    const role = fireTarget;
    setFireTarget(null);
    setBusy(true);
    try {
      const next = role === "coach" ? await api.academy.fireCoach() : await api.academy.fireScout();
      setState(next);
      setToast({ kind: "success", text: t("staff.fired") });
    } catch (err) {
      setToast({ kind: "error", text: err instanceof Error ? err.message : "fire failed" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-[1120px] flex-col gap-gutter p-4 md:p-6">
      <PageHeader
        kicker="ACADEMY STAFF"
        title={t("staff.title")}
        subtitle={t("staff.subtitle")}
      />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-white/5 bg-white/[0.02] px-3 py-2">
          <div className="font-label text-[9px] uppercase tracking-[0.14em] text-faint">{t("staff.payroll")}</div>
          <div className="mt-0.5 font-headline text-sm font-black tabular-nums text-frost">
            {money(state?.payroll ?? 0)}
          </div>
        </div>
        <div className="rounded-xl border border-white/5 bg-white/[0.02] px-3 py-2">
          <div className="font-label text-[9px] uppercase tracking-[0.14em] text-faint">{t("staff.calls")}</div>
          <div className="mt-0.5 font-headline text-sm font-black tabular-nums text-frost">
            {state?.callsTotal ?? 0}
          </div>
        </div>
        <div className="rounded-xl border border-white/5 bg-white/[0.02] px-3 py-2">
          <div className="font-label text-[9px] uppercase tracking-[0.14em] text-faint">{t("staff.senior")}</div>
          <div className="mt-0.5 font-headline text-sm font-black tabular-nums text-frost">
            {state?.seniorStaffCount ?? 0}/{state?.maxSeniorStaff ?? 5}
          </div>
        </div>
        <div className="rounded-xl border border-white/5 bg-white/[0.02] px-3 py-2">
          <div className="font-label text-[9px] uppercase tracking-[0.14em] text-faint">{t("rating")}</div>
          <div className="mt-0.5">
            <RatingStars rating={overview?.rating ?? 0} />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <StaffCard
          role="coach"
          staff={state?.coach ?? null}
          title={t("staff.coach")}
          hint={t("staff.coachHint")}
          busy={busy}
          onHire={(level) => hire("coach", level)}
          onFire={() => setFireTarget("coach")}
        />
        <StaffCard
          role="scout"
          staff={state?.scout ?? null}
          title={t("staff.scout")}
          hint={t("staff.scoutHint")}
          busy={busy}
          onHire={(level) => hire("scout", level)}
          onFire={() => setFireTarget("scout")}
        />
      </div>

      <p className="font-headline text-[11px] leading-relaxed text-faint">{t("staff.capHint")}</p>

      {fireTarget ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-sm rounded-2xl border border-white/10 bg-surface-container p-5">
            <h3 className="font-headline text-sm font-black text-frost">{t("staff.fireTitle")}</h3>
            <p className="mt-2 font-headline text-[12px] leading-relaxed text-muted">
              {t("staff.fireBody")}
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setFireTarget(null)}
                className="rounded-lg border border-white/10 px-3 py-1.5 font-label text-[10px] uppercase tracking-wider text-faint"
              >
                {t("cancel")}
              </button>
              <button
                type="button"
                onClick={confirmFire}
                className="rounded-lg bg-red-500/90 px-3 py-1.5 font-label text-[10px] font-bold uppercase tracking-wider text-white"
              >
                {t("confirm")}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {toast ? <Toast kind={toast.kind} text={toast.text} /> : null}
    </div>
  );
}
