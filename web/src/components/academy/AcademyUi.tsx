"use client";

import clsx from "clsx";
import type { ReactNode } from "react";
import { AppIcon, type MaterialIconName } from "@/components/icons/AppIcon";
import { useTranslations } from "next-intl";
import { useState } from "react";

export type ReadinessBand = "ready" | "caution" | "blocked";

export function StatTile({
  icon,
  label,
  value,
  hint,
}: {
  icon: MaterialIconName;
  label: string;
  value: ReactNode;
  hint?: ReactNode;
}) {
  return (
    <div className="rounded-2xl glass-panel p-5">
      <div className="flex items-center gap-2 font-label text-[10px] font-black uppercase tracking-[0.2em] text-on-surface-variant">
        <AppIcon name={icon} className="text-sm text-primary/80" />
        {label}
      </div>
      <div className="mt-3 font-headline text-2xl font-black text-on-surface">{value}</div>
      {hint ? <div className="mt-1 text-[11px] text-outline">{hint}</div> : null}
    </div>
  );
}

export function RatingStars({ rating }: { rating: number }) {
  return (
    <span className="inline-flex items-center gap-0.5">
      {[1, 2, 3, 4, 5].map((i) => (
        <AppIcon
          key={i}
          name="star"
          fill={i <= rating}
          className={clsx("text-base", i <= rating ? "text-primary" : "text-white/15")}
        />
      ))}
    </span>
  );
}

const BAND_TEXT: Record<ReadinessBand, string> = {
  ready: "text-primary",
  caution: "text-secondary",
  blocked: "text-outline",
};

const BAND_BAR: Record<ReadinessBand, string> = {
  ready: "bg-primary",
  caution: "bg-secondary",
  blocked: "bg-faint/60",
};

export function ReadinessMeter({ score, band }: { score: number; band: ReadinessBand }) {
  const pct = Math.round(score * 100);
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 w-24 overflow-hidden rounded-full bg-white/5">
        <div
          className={clsx("h-full rounded-full transition-all duration-500", BAND_BAR[band])}
          style={{ width: Math.max(4, Math.min(100, pct)) + "%" }}
        />
      </div>
      <span className={clsx("font-label text-[10px] font-bold tabular-nums tracking-wider", BAND_TEXT[band])}>
        {pct}%
      </span>
    </div>
  );
}

export function ScaledBar({
  min,
  max,
  value,
  fogged,
  exact,
}: {
  min: number;
  max: number;
  value: number | null;
  fogged: boolean;
  exact: boolean;
}) {
  const scale = 20;
  if (fogged) {
    return <div className="h-1.5 w-full rounded-full border border-dashed border-white/10 bg-white/[0.02]" />;
  }
  const left = ((Math.max(1, min) - 1) / scale) * 100;
  const width = ((Math.min(scale, max) - Math.max(1, min) + 1) / scale) * 100;
  return (
    <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-white/5">
      <div
        className={clsx("absolute inset-y-0 rounded-full", exact ? "bg-primary" : "bg-primary/35")}
        style={{ left: left + "%", width: Math.max(4, width) + "%" }}
      />
      {exact && value !== null ? (
        <div
          className="absolute inset-y-0 w-[2px] bg-white/90"
          style={{ left: ((Math.max(1, value) - 1) / scale) * 100 + "%" }}
        />
      ) : null}
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  body,
  confirmLabel,
  cancelLabel,
  danger,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  body: string;
  confirmLabel: string;
  cancelLabel: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4 backdrop-blur-sm">
      <div className="w-full max-w-sm rounded-2xl border border-white/10 bg-surface-container p-6 shadow-2xl">
        <h3 className="font-headline text-lg font-black text-on-surface">{title}</h3>
        <p className="mt-2 text-xs leading-relaxed text-on-surface-variant">{body}</p>
        <div className="mt-6 flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg border border-white/10 px-4 py-2 font-label text-[11px] font-bold uppercase tracking-wider text-on-surface-variant transition-colors hover:text-on-surface"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={clsx(
              "rounded-lg px-4 py-2 font-label text-[11px] font-bold uppercase tracking-wider transition-opacity hover:opacity-90",
              danger ? "bg-error text-on-error" : "bg-primary text-on-primary",
            )}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export function Toast({ kind, text }: { kind: "success" | "error"; text: string }) {
  return (
    <div
      className={clsx(
        "fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-lg border px-4 py-2.5 text-xs font-bold shadow-xl",
        kind === "success"
          ? "border-primary/30 bg-primary/10 text-primary"
          : "border-error/30 bg-error/10 text-error",
      )}
    >
      {text}
    </div>
  );
}

export function PageHeader({
  kicker,
  title,
  subtitle,
  right,
}: {
  kicker?: string;
  title: ReactNode;
  subtitle?: string;
  right?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        {kicker ? (
          <div className="font-label text-[10px] font-black uppercase tracking-[0.25em] text-primary/70">{kicker}</div>
        ) : null}
        <h1 className="mt-1 font-headline text-3xl font-black tracking-tight text-on-surface">{title}</h1>
        {subtitle ? <p className="mt-1 font-headline text-xs text-on-surface-variant">{subtitle}</p> : null}
      </div>
      {right}
    </div>
  );
}
/** Suspense fallback for academy pages, localised. */
export function AcademyLoading() {
  const t = useTranslations("common");
  return <div className="px-8 py-6 font-headline text-sm text-on-surface-variant">{t("loading")}</div>;
}

/**
 * The page strip every academy page opens with. Same shape as the senior
 * `/training` header: icon tile + title + subtitle on the left, right-aligned
 * stats (or actions) on the right, inside one glass panel.
 */
export function AcademyHeader({
  icon,
  title,
  subtitle,
  kicker,
  children,
}: {
  icon: MaterialIconName;
  title: ReactNode;
  subtitle?: ReactNode;
  kicker?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="glass-panel relative flex flex-wrap items-center justify-between gap-4 overflow-hidden rounded-2xl px-5 py-4">
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-br from-primary/[0.06] via-transparent to-transparent" />
      <div className="relative flex min-w-0 items-center gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary">
          <AppIcon name={icon} className="text-xl" />
        </span>
        <div className="min-w-0">
          {kicker ? (
            <div className="font-label text-[10px] font-black uppercase tracking-[0.22em] text-primary/80">{kicker}</div>
          ) : null}
          <h1 className="truncate font-headline text-2xl font-black tracking-tight text-on-surface md:text-3xl">{title}</h1>
          {subtitle ? <p className="mt-0.5 max-w-[640px] text-label text-on-surface-variant">{subtitle}</p> : null}
        </div>
      </div>
      {children ? <div className="relative flex flex-wrap items-center gap-4">{children}</div> : null}
    </header>
  );
}

/** Right-aligned stat for `AcademyHeader`, identical to the senior one. */
export function HeaderStat({ label, value, tone = "text-on-surface" }: { label: string; value: ReactNode; tone?: string }) {
  return (
    <div className="flex flex-col items-end gap-0.5">
      <span className={"font-headline text-title font-black leading-none tabular-nums " + tone}>{value}</span>
      <span className="font-label text-kicker uppercase tracking-[0.12em] text-outline">{label}</span>
    </div>
  );
}

export function HeaderDivider() {
  return <span className="h-7 w-px bg-outline-variant/40" />;
}

/** Section title used inside academy panels (icon + kicker + optional count). */
export function SectionTitle({ icon, children, count, right }: { icon: MaterialIconName; children: ReactNode; count?: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-4 flex items-center justify-between gap-3">
      <h2 className="flex items-center gap-2 font-headline text-sm font-bold text-on-surface">
        <AppIcon name={icon} className="text-base text-primary" />
        {children}
        {count !== undefined ? (
          <span className="font-label text-[10px] font-black tracking-widest text-on-surface-variant/60">{count}</span>
        ) : null}
      </h2>
      {right}
    </div>
  );
}

/** The academy's public id, shortened for display; click copies the full id. */
export function AcademyIdChip({ id }: { id: string }) {
  const t = useTranslations("youth.academy");
  const [copied, setCopied] = useState(false);
  const short = id.replace(/-/g, "").slice(0, 8).toUpperCase();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(id);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard unavailable: the title still shows the full id */
    }
  };
  return (
    <button
      type="button"
      onClick={copy}
      title={id}
      aria-label={t("academyId.copy")}
      className="inline-flex items-center gap-1 rounded-full border border-outline-variant/25 px-2 py-0.5 align-middle font-label text-kicker tabular-nums text-outline transition-colors hover:border-primary/40 hover:text-primary"
    >
      <span>{"Y-" + short}</span>
      {copied ? <AppIcon name="check_circle" className="text-[11px] text-primary" /> : null}
    </button>
  );
}

/** Academy name length cap; must match the API's ACADEMY_NAME_MAX. */
export const ACADEMY_NAME_MAX = 32;

/** Fired after the academy is founded or closed so the sidebar can refresh. */
export const ACADEMY_CHANGED_EVENT = "goalxi:academy-changed";

export function notifyAcademyChanged() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(ACADEMY_CHANGED_EVENT));
}
