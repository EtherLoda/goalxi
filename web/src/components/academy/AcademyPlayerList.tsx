"use client";

import clsx from "clsx";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { AppIcon } from "@/components/icons/AppIcon";
import type { AcademyPlayer } from "@/lib/api";

/** How many of the player skills the scout has pinned at all. */
export function AwarenessPips({
  awareness,
  total = 10,
}: {
  awareness: number;
  total?: number;
}) {
  return (
    <span className="rounded-full border border-outline-variant/25 px-1.5 py-0.5 font-label text-kicker font-bold tabular-nums text-on-surface-variant/80">
      {awareness}/{total}
    </span>
  );
}

function initialsOf(name: string): string {
  return name
    .split(" ")
    .map((part) => part.charAt(0))
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

/**
 * One academy row, deliberately bare: avatar, name and age. The senior row
 * carries position, fitness, form and wage; a youth has none of those, and the
 * awareness chip, the training-slot button and the overall number were dropped
 * on request (2026-11-18). The slot toggle now lives in the detail card.
 */
export function AcademyPlayerRow({
  player,
  selected,
  onSelect,
}: {
  player: AcademyPlayer;
  selected: boolean;
  onSelect: () => void;
}) {
  const tCommon = useTranslations("common");
  const locale = useLocale();
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onSelect();
        }
      }}
      className={clsx(
        "group flex w-full cursor-pointer items-center gap-tight rounded-xl border px-tight py-2 transition-colors",
        selected
          ? "border-primary/30 bg-primary/10"
          : "border-transparent hover:bg-white/[0.03]",
      )}
    >
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-surface-container-high font-headline text-[13px] font-black text-on-surface-variant">
        {initialsOf(player.name)}
      </div>
      <div className="min-w-0 flex-1">
        <Link
          href={"/" + locale + "/academy/squad/" + player.id}
          onClick={(event) => event.stopPropagation()}
          className="block truncate font-headline text-title font-semibold text-on-surface transition-colors hover:text-primary"
        >
          {player.name}
        </Link>
        <div className="mt-0.5 font-label text-kicker uppercase tracking-[0.08em] text-on-surface-variant/75">
          {tCommon("ageFormat", { y: player.age, d: player.ageDays })}
        </div>
      </div>
      <AppIcon name="chevron_right" className="shrink-0 text-[16px] text-outline" />
    </div>
  );
}

export function AcademyListSkeleton() {
  return (
    <div className="space-y-tight p-3">
      {Array.from({ length: 9 }).map((_, index) => (
        <div
          key={index}
          className="h-14 animate-pulse rounded-xl bg-surface-container-low"
        />
      ))}
    </div>
  );
}
