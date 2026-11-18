"use client";

import clsx from "clsx";
import Link from "next/link";
import { useLocale } from "next-intl";
import type { AcademyPlayer } from "@/lib/api";
import { AppIcon } from "@/components/icons/AppIcon";
import { ReadinessMeter } from "@/components/academy/AcademyUi";

/** Fog awareness as three pips: how much of this player the staff really know. */
export function AwarenessPips({ awareness }: { awareness: number }) {
  return (
    <span className="flex items-center gap-0.5" title={"Awareness " + awareness + "/3"}>
      {[1, 2, 3].map((step) => (
        <span
          key={step}
          className={clsx(
            "h-1 w-2.5 rounded-full",
            step <= awareness ? "bg-primary/80" : "bg-white/10",
          )}
        />
      ))}
    </span>
  );
}

export function AcademyPlayerRow({
  player,
  slotIndex,
  slotLocked,
  selected,
  onSelect,
  onToggleSlot,
}: {
  player: AcademyPlayer;
  slotIndex: number;
  slotLocked: boolean;
  selected: boolean;
  onSelect: () => void;
  onToggleSlot: () => void;
}) {
  const locale = useLocale();
  const initials = player.name
    .split(" ")
    .map((part) => part.charAt(0))
    .slice(0, 2)
    .join("")
    .toUpperCase();
  return (
    <li
      className={clsx(
        "flex items-center gap-3 border-l-2 px-3 py-2.5 transition-colors",
        selected
          ? "border-primary bg-primary/10"
          : "border-transparent hover:bg-white/[0.03]",
      )}
    >
      <button
        type="button"
        disabled={slotLocked}
        onClick={onToggleSlot}
        aria-label="training slot"
        className={clsx(
          "flex h-6 w-6 shrink-0 items-center justify-center rounded-full border font-label text-[9px] font-black transition-colors",
          slotIndex >= 0
            ? "border-primary bg-primary text-on-primary"
            : slotLocked
              ? "border-white/5 text-white/20"
              : "border-white/10 text-faint hover:border-primary/50 hover:text-primary",
        )}
      >
        {slotIndex >= 0 ? slotIndex + 1 : "+"}
      </button>

      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.03] font-headline text-[11px] font-black text-primary">
        {initials}
      </div>

      <button type="button" onClick={onSelect} className="min-w-0 flex-1 text-left">
        <div className="truncate font-headline text-sm font-bold text-frost">{player.name}</div>
        <div className="mt-0.5 flex items-center gap-2 font-label text-[10px] uppercase tracking-wider text-faint">
          <span>{player.position ?? "—"}</span>
          <span className="text-white/10">·</span>
          <span>{player.age}</span>
          <span className="text-white/10">·</span>
          <AwarenessPips awareness={player.awareness} />
        </div>
      </button>

      <div className="hidden sm:block">
        <ReadinessMeter score={player.readiness.score} band={player.readiness.band} />
      </div>

      <div className="w-10 text-right font-headline text-sm font-black tabular-nums text-frost">
        {player.overall}
      </div>

      <Link
        href={"/" + locale + "/academy/squad/" + player.id}
        aria-label="open dossier"
        className="text-faint transition-colors hover:text-primary"
      >
        <AppIcon name="chevron_right" className="text-base" />
      </Link>
    </li>
  );
}

export function AcademyListSkeleton() {
  return (
    <div className="space-y-2 p-3">
      {Array.from({ length: 9 }).map((_, index) => (
        <div key={index} className="flex items-center gap-3">
          <div className="h-6 w-6 rounded-full bg-white/5" />
          <div className="h-10 w-10 rounded-xl bg-white/5" />
          <div className="flex-1 space-y-1.5">
            <div className="h-3 w-1/2 rounded bg-white/5" />
            <div className="h-2 w-1/3 rounded bg-white/[0.03]" />
          </div>
          <div className="h-3 w-10 rounded bg-white/5" />
        </div>
      ))}
    </div>
  );
}
