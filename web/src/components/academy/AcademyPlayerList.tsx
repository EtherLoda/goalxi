"use client";

import clsx from "clsx";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { AppIcon } from "@/components/icons/AppIcon";
import type { AcademyPlayer } from "@/lib/api";

/** How many of the player's skills the scout has pinned at all. */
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
 * One academy row, shaped like the senior `SquadPlayerRow`: 40px avatar, name
 * over a meta line, the number on the right. Two youth-only differences: the
 * training-slot toggle sits on the left edge, and there is no wage line
 * because a youth costs nothing.
 */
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
  const t = useTranslations("youth.academy");
  const tCommon = useTranslations("common");
  const locale = useLocale();
  const total = player.isGoalkeeper ? 9 : 10;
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
      <button
        type="button"
        aria-pressed={slotIndex >= 0}
        aria-label={t("slots")}
        disabled={slotLocked}
        onClick={(event) => {
          event.stopPropagation();
          onToggleSlot();
        }}
        className={clsx(
          "flex h-6 w-6 shrink-0 items-center justify-center rounded-full border font-label text-[9px] font-bold tabular-nums transition-colors",
          slotIndex >= 0
            ? "border-primary/50 bg-primary/20 text-primary"
            : "border-outline-variant/30 text-outline hover:border-primary/40 hover:text-primary",
          slotLocked && "opacity-30",
        )}
      >
        {slotIndex >= 0 ? slotIndex + 1 : "+"}
      </button>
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
        <div className="mt-0.5 flex items-center gap-tight font-label text-kicker uppercase tracking-[0.08em] text-on-surface-variant/75">
          <span>{player.position ?? "—"}</span>
          <span className="text-outline-variant/60">·</span>
          <span>{tCommon("ageFormat", { y: player.age, d: player.ageDays })}</span>
          <span className="text-outline-variant/60">·</span>
          <AwarenessPips awareness={player.awareness} total={total} />
        </div>
      </div>
      <div className="shrink-0 text-right">
        <div className="font-headline text-lg font-black leading-none tabular-nums text-on-surface">
          {player.overall}
        </div>
        <div className="mt-0.5 font-label text-kicker uppercase tracking-[0.08em] text-outline">
          {slotIndex >= 0 ? t("slot") + " " + (slotIndex + 1) : "—"}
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
