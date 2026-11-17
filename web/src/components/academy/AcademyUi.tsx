"use client";

import clsx from "clsx";
import type { ReactNode } from "react";
import { AppIcon, type MaterialIconName } from "@/components/icons/AppIcon";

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
    <div className="rounded-2xl border border-white/5 bg-surface-container/70 p-5">
      <div className="flex items-center gap-2 font-label text-[10px] font-black uppercase tracking-[0.2em] text-muted">
        <AppIcon name={icon} className="text-sm text-primary/80" />
        {label}
      </div>
      <div className="mt-3 font-headline text-2xl font-black text-frost">{value}</div>
      {hint ? <div className="mt-1 text-[11px] text-faint">{hint}</div> : null}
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
  blocked: "text-faint",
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
        <h3 className="font-headline text-lg font-black text-frost">{title}</h3>
        <p className="mt-2 text-xs leading-relaxed text-muted">{body}</p>
        <div className="mt-6 flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg border border-white/10 px-4 py-2 font-label text-[11px] font-bold uppercase tracking-wider text-muted transition-colors hover:text-frost"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={clsx(
              "rounded-lg px-4 py-2 font-label text-[11px] font-bold uppercase tracking-wider transition-opacity hover:opacity-90",
              danger ? "bg-red-500/90 text-white" : "bg-primary text-on-primary",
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
          : "border-red-400/30 bg-red-500/10 text-red-300",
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
        <h1 className="mt-1 font-headline text-3xl font-black tracking-tight text-frost">{title}</h1>
        {subtitle ? <p className="mt-1 font-headline text-xs text-muted">{subtitle}</p> : null}
      </div>
      {right}
    </div>
  );
}