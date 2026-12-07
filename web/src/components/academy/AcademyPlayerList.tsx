"use client";

import clsx from "clsx";
import type React from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { AppIcon } from "@/components/icons/AppIcon";
import { GoalkeeperIcon } from "@/components/squad/GoalkeeperIcon";
import { PlayerInjuryIcon } from "@/components/player/PlayerInjuryIcon";
import { SpecialtyIcon } from "@/components/player/SpecialtyIcon";

type SpecialtyTier = NonNullable<React.ComponentProps<typeof SpecialtyIcon>["tier"]>;
import { Tooltip } from "@/components/ui/Tooltip";
import { getSpecialtyLabel, getSpecialtyTierTextClass } from "@/lib/specialties";
import { displayPlayerName, playerInitials } from "@/lib/player-name";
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
  const t = useTranslations();
  const tCommon = useTranslations("common");
  const locale = useLocale();
  return (
    <div
      role="button"
      tabIndex={0}
      aria-pressed={selected}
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
          : "border-transparent hover:border-white/[0.06] hover:bg-white/[0.04]",
      )}
    >
      <div className={clsx("flex h-10 w-10 shrink-0 items-center justify-center rounded-lg font-headline text-label font-bold transition-colors", selected ? "bg-primary/20 text-primary" : "bg-surface-container-high text-on-surface-variant group-hover:text-on-surface")}>
        {playerInitials(player.name, player.latinName)}
      </div>
      <div className="min-w-0 flex-1">
        {/* Inline, not `block`: a block link fills the row, so a click
            anywhere opened the dossier instead of selecting the player.
            Same as the senior SquadPlayerRow — only the name navigates. */}
        <span className="flex min-w-0 items-center gap-1.5">
          <Link
            href={"/" + locale + "/academy/squad/" + player.id}
            onClick={(event) => event.stopPropagation()}
            className="truncate font-headline text-title font-semibold text-on-surface transition-colors hover:text-primary hover:underline"
          >
            {displayPlayerName(player, locale)}
          </Link>
          {(player.recentReveals?.length ?? 0) > 0 ? (
            <Tooltip label={t("youth.academy.recentRevealHint")} side="bottom">
              <span
                className={clsx(
                  "h-1.5 w-1.5 shrink-0 rounded-full",
                  player.recentReveals?.some((r) => r.side === "potential")
                    ? "bg-signal-gold shadow-[0_0_6px_rgba(251,191,36,0.75)]"
                    : "bg-primary shadow-[0_0_6px_rgba(0,228,121,0.75)]",
                )}
                aria-label={t("youth.academy.recentRevealHint")}
              />
            </Tooltip>
          ) : null}
          {/* Same marker set and order as the senior SquadPlayerRow:
              injury, goalkeeper, specialty. */}
          {player.injury ? (
            <PlayerInjuryIcon
              player={{
                currentInjuryValue: player.injury.weeks,
                injuryState: player.injury.state,
                injuryType: player.injury.type,
              }}
              estimatedDays={player.injury.weeks * 7}
            />
          ) : null}
          {player.isGoalkeeper ? (
            <Tooltip label={t("squad.gkHint")} side="bottom">
              <span
                className="flex h-5 w-5 shrink-0 items-center justify-center"
                aria-label={t("squad.gkHint")}
              >
                <GoalkeeperIcon size={18} />
              </span>
            </Tooltip>
          ) : null}
          {player.specialty ? (
            <span
              className={clsx(
                "flex h-4 w-4 shrink-0 items-center justify-center",
                getSpecialtyTierTextClass(player.specialty.tier),
              )}
              title={getSpecialtyLabel(player.specialty.code, locale === "en" ? "en" : "zh")}
            >
              <SpecialtyIcon
                code={player.specialty.code}
                tier={(player.specialty.tier ?? undefined) as SpecialtyTier | undefined}
                size="md"
                tooltipSide="bottom"
              />
            </span>
          ) : null}
        </span>
        <div className="mt-0.5 font-label text-kicker uppercase tracking-[0.08em] text-on-surface-variant/75">
          {tCommon("ageFormat", { y: player.age, d: player.ageDays })}
        </div>
      </div>
      <AppIcon name="chevron_right" className={clsx("shrink-0 text-[16px] transition-colors", selected ? "text-primary" : "text-outline group-hover:text-on-surface-variant")} />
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
