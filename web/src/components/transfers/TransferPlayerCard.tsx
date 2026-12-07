"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { type TransferAuction } from "@/lib/api";
import { displayPlayerName, playerInitials } from "@/lib/player-name";
import { SpecialtyIcon } from "@/components/player/SpecialtyIcon";
import { PlayerInjuryIcon } from "@/components/player/PlayerInjuryIcon";
import { barClassFor } from "@/components/player/skill-display";
import { getSpecialtyLabel, getSpecialtyTierTextClass } from "@/lib/specialties";
import { StatTile } from "@/components/player/profile/player-profile-primitives";
import { conditionLabel, conditionLevel, formToneClass, staminaToneClass } from "@/lib/condition-tone";
import { getExperienceLevel } from "@/lib/skill-tier";
import { ExperienceTierLabel } from "@/components/ExperienceTierLabel";
import { clubHref } from "@/lib/team-view";
import { useRouter } from "next/navigation";
import { useGameStore } from "@/stores/gameStore";
import { AppIcon } from "@/components/icons/AppIcon";

interface TransferPlayerCardProps {
  transfer: TransferAuction;
  isSelected?: boolean;
  onClick?: () => void;
  formatCurrency: (value: number) => string;
  formatTimeRemaining: (expiresAt: string) => string;
  bidStatus?: "leading" | "outbid" | "won" | "lost";
  /** Current price vs comparable sales (transfer-compare P2). */
  marketTag?: "below" | "near" | "above" | "unknown";
  /** Interest list (意向). */
  isWatched?: boolean;
  onToggleWatch?: () => void;
}

const SKILL_MAX = 20;

// Skill-bar colors must match the player detail page
// (web/src/app/[locale]/players/[id]/page.tsx) and the transfer
// market right-side detail panel
// (web/src/app/[locale]/transfers/page.tsx):
//   - technical / GK  = #a1ffc2
//   - physical        = #60a5fa
//   - mental          = #abf853
//   - set pieces      = #f59e0b
// If you change one here, change all three.
function renderSkillBar(
  label: string,
  current: number,
  potential: number,
  colorClass: string,
) {
  const percentage = (current / SKILL_MAX) * 100;
  const potentialPct = (Math.max(current, potential) / SKILL_MAX) * 100;
  const barClass = barClassFor(colorClass);
  return (
    <div className="space-y-1">
      <div className="flex justify-between text-kicker font-bold uppercase tracking-wider text-on-surface-variant">
        <span>{label}</span>
        <span className={colorClass}>
          {/* Floored like SkillBar: skills are shown as whole levels, and
              transfer compare matches on the shown level (D11). */}
          {Math.floor(current)}/{Math.floor(potential)}
        </span>
      </div>
      {/* Potential = faint track behind the current level, same recipe as
          SkillBar on the player profile. */}
      <div className="relative h-1.5 w-full bg-surface-container rounded-full overflow-hidden">
        <div
          className={`absolute inset-y-0 left-0 ${barClass} opacity-25 rounded-full`}
          style={{ width: `${potentialPct}%` }}
        />
        <div
          className={`absolute inset-y-0 left-0 ${barClass} rounded-full`}
          style={{ width: `${percentage}%` }}
        />
      </div>
    </div>
  );
}

export default function TransferPlayerCard({
  transfer,
  isSelected,
  onClick,
  formatCurrency,
  formatTimeRemaining,
  bidStatus,
  marketTag,
  isWatched,
  onToggleWatch,
}: TransferPlayerCardProps) {
  const t = useTranslations();
  const locale = useLocale();
  const router = useRouter();
  const { setViewTeam } = useGameStore();
  const player = transfer.player;
  const initials = playerInitials(player.name, player.latinName);
  const isSold = transfer.status === "SOLD";
  const isUnsold = transfer.status === "EXPIRED";
  const isSettling = transfer.status === "SETTLING";
  const isEnded = isSold || isUnsold || transfer.status === "CANCELLED";
  const timeLeft = formatTimeRemaining(transfer.expiresAt);
  const isExpired = !isEnded && !isSettling && timeLeft === t("transfers.expired");
  const statusLabel = isSold
    ? t("transfers.auctionStatus.sold")
    : isUnsold
      ? t("transfers.auctionStatus.expired")
      : isSettling
        ? t("transfers.auctionStatus.settling")
        : timeLeft;
  const statusTone = isSold
    ? "bg-primary/15 text-primary"
    : isUnsold || isExpired
      ? "bg-danger/15 text-danger"
      : isSettling
        ? "bg-amber-400/15 text-amber-300"
        : "bg-surface-container-high text-on-surface-variant";
  const skills = player.currentSkills;
  const potential = player.potentialSkills;
  const isGK = player.isGoalkeeper;

  // Same contract as the standings: switch the app into this club's mode, then
  // open its page. Scouting a target should not leave you in your own club.
  const handleTeamClick = (clickedTeamId: number) => {
    setViewTeam(clickedTeamId);
    router.push(clubHref(locale, clickedTeamId));
  };

  return (
    <div
      onClick={onClick}
      className={`rounded-xl border p-tight transition-colors duration-quick ${
        onClick ? "cursor-pointer" : ""
      } ${
        isSelected
          ? "border-primary/30 bg-primary/10"
          : isEnded
            ? "border-outline-variant/20 bg-surface-container-low/70 opacity-80 hover:border-white/[0.08] hover:opacity-100"
            : "border-transparent bg-surface-container-low hover:border-white/[0.06] hover:bg-white/[0.04]"
      }`}
    >
      {/* Header */}
      <div className="flex items-start gap-panel">
        <div
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-white/[0.08] font-headline text-xl font-black text-on-surface"
          style={{ background: "linear-gradient(135deg, #00e47926, #00e4790a)" }}
          aria-hidden="true"
        >
          {initials}
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-micro">
          <div className="flex min-w-0 flex-wrap items-center gap-tight">
            <Link
              href={`/${locale}/players/${player.id}`}
              className={`truncate font-headline text-lg font-bold transition-colors duration-quick hover:text-primary ${
                isSelected ? "text-primary" : "text-on-surface"
              }`}
            >
              {displayPlayerName(player, locale)}
            </Link>
            <PlayerInjuryIcon player={player} />
            <span className="rounded-md border border-white/[0.08] bg-white/[0.03] px-1.5 py-0.5 font-label text-kicker font-bold tabular-nums text-outline">
              #{player.id}
            </span>
            {/* Age rides with the identifier: it is the one thing you check
                while scanning a shortlist, and it is not a stat you train. */}
            <span className="font-label text-kicker font-bold tabular-nums text-on-surface-variant">
              {t("common.ageFormat", { y: player.age, d: player.ageDays })}
            </span>
          </div>

          {/* The club is a chip, not a run-on sentence: the old line read
              "30岁13天 · Club · £4,694/周" and wrapped mid-number at the
              container's narrowest width. */}
          <div className="flex flex-wrap items-center gap-tight">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleTeamClick(transfer.team.id);
              }}
              className="inline-flex items-center gap-micro rounded-full border border-white/[0.08] bg-white/[0.04] px-tight py-micro font-label text-kicker transition-colors duration-quick hover:border-primary/40"
            >
              <span className="uppercase tracking-[0.08em] text-outline">
                {t("player_profile.club")}
              </span>
              <span className="font-bold text-on-surface">
                {player.teamName || transfer.team.name}
              </span>
            </button>
            {player.position ? (
              <span className="inline-flex items-center rounded-full border border-white/[0.08] bg-white/[0.04] px-tight py-micro font-label text-kicker font-bold text-on-surface-variant">
                {player.position}
              </span>
            ) : null}
            {player.coreSpecialty ? (
              <span
                className={`inline-flex items-center gap-micro font-label text-kicker font-bold ${getSpecialtyTierTextClass(player.coreSpecialtyTier)}`}
              >
                <SpecialtyIcon
                  code={player.coreSpecialty}
                  tier={player.coreSpecialtyTier}
                  size="sm"
                />
                {getSpecialtyLabel(player.coreSpecialty, locale === "en" ? "en" : "zh")}
              </span>
            ) : null}
          </div>

        </div>

        {/* Price block: label, number, unit, countdown — stacked on the
            same right edge so they read as one object. The wage used to
            sit under the price with no label, which made it look like a
            second price. */}
        <div className="flex shrink-0 flex-col items-end gap-micro text-right">
          <div className="flex items-center gap-micro">
          {!isEnded && onToggleWatch ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleWatch();
              }}
              aria-pressed={isWatched}
              title={isWatched ? t("transfers.watch.remove") : t("transfers.watch.add")}
              className={`flex h-6 w-6 items-center justify-center rounded-md transition-colors duration-quick ${
                isWatched
                  ? "bg-orange-400/15 text-orange-400"
                  : "text-outline hover:bg-white/[0.06] hover:text-orange-400"
              }`}
            >
              <AppIcon name="local_fire_department" className={`text-sm ${isWatched ? "fill-current" : ""}`} />
            </button>
          ) : null}
          <span
            className={`rounded-md px-tight py-0.5 font-label text-kicker font-bold uppercase tracking-wider tabular-nums ${statusTone}`}
            title={isSold ? t("transfers.detail.finalPrice") : t("transfers.detail.currentPrice")}
          >
            {statusLabel}
          </span>
          </div>
          <span
            className={`font-headline text-2xl font-bold leading-none tabular-nums ${
              isSold || bidStatus === "leading" || bidStatus === "won"
                ? "text-primary"
                : isUnsold
                  ? "text-on-surface-variant"
                  : "text-on-surface"
            }`}
          >
            {formatCurrency(transfer.currentPrice)}
          </span>
          {!isEnded && marketTag && marketTag !== "unknown" ? (
            <span
              className={`rounded-md px-tight py-0.5 font-label text-kicker font-bold ${
                marketTag === "below"
                  ? "bg-primary/15 text-primary"
                  : marketTag === "above"
                    ? "bg-error/15 text-error"
                    : "bg-surface-container-high text-on-surface-variant"
              }`}
              title={t("transfers.compare.tagHint")}
            >
              {t(`transfers.compare.tag.${marketTag}`)}
            </span>
          ) : null}
        </div>
      </div>

      {/* Stat strip — same tile recipe as the profile's three-up condition
          strip, so a candidate reads like the player he becomes. Four tiles
          here because this card has no separate meta row for age. */}
      <div className="mt-tight grid grid-cols-2 gap-tight sm:grid-cols-4">
        <StatTile
          label={t("squad.wage")}
          value={`${t("common.currencySymbol")}${(player.currentWage ?? 0).toLocaleString()}`}
          tone="text-on-surface"
        />
        <StatTile
          label={t("squad.stamina")}
          value={conditionLabel(player.stamina ?? 4, locale)}
          tone={staminaToneClass(player.stamina ?? 4)}
          tooltip={String(conditionLevel(player.stamina ?? 4))}
        />
        <StatTile
          label={t("squad.form")}
          value={conditionLabel(player.form ?? 4, locale)}
          tone={formToneClass(player.form ?? 4)}
          tooltip={String(conditionLevel(player.form ?? 4))}
        />
        <StatTile
          label={t("squad.exp")}
          value={
            <ExperienceTierLabel
              value={player.experience}
              className="font-black leading-none"
              showTitle={false}
            />
          }
          tone="text-on-surface"
          tooltip={String(getExperienceLevel(player.experience ?? 0))}
        />
      </div>

      {/* Skills - Profile Style */}
      <div className="mt-tight grid grid-cols-4 gap-x-6">
        {/* Technical */}
        <div>
          <div className="flex items-center gap-2 mb-1.5">
            <div className="w-1.5 h-4 bg-accent rounded-full" />
            <h3 className="text-xs font-black tracking-widest uppercase text-on-surface-variant">
              {t("transfers.detail.technical")}
            </h3>
          </div>
          <div className="space-y-1.5">
            {isGK ? (
              <>
                {renderSkillBar(
                  t("squad.skills.reflexes"),
                  skills?.technical?.reflexes || 0,
                  potential?.technical?.reflexes || 0,
                  "text-accent",
                )}
                {renderSkillBar(
                  t("squad.skills.handling"),
                  skills?.technical?.handling || 0,
                  potential?.technical?.handling || 0,
                  "text-accent",
                )}
                {renderSkillBar(
                  t("squad.skills.aerial"),
                  skills?.technical?.aerial || 0,
                  potential?.technical?.aerial || 0,
                  "text-accent",
                )}
              </>
            ) : (
              <>
                {renderSkillBar(
                  t("squad.skills.finishing"),
                  skills?.technical?.finishing || 0,
                  potential?.technical?.finishing || 0,
                  "text-accent",
                )}
                {renderSkillBar(
                  t("squad.skills.passing"),
                  skills?.technical?.passing || 0,
                  potential?.technical?.passing || 0,
                  "text-accent",
                )}
                {renderSkillBar(
                  t("squad.skills.dribbling"),
                  skills?.technical?.dribbling || 0,
                  potential?.technical?.dribbling || 0,
                  "text-accent",
                )}
                {renderSkillBar(
                  t("squad.skills.defending"),
                  skills?.technical?.defending || 0,
                  potential?.technical?.defending || 0,
                  "text-accent",
                )}
              </>
            )}
          </div>
        </div>

        {/* Physical */}
        <div>
          <div className="flex items-center gap-2 mb-1.5">
            <div className="w-1.5 h-4 bg-signal-blue rounded-full" />
            <h3 className="text-xs font-black tracking-widest uppercase text-on-surface-variant">
              {t("transfers.detail.physical")}
            </h3>
          </div>
          <div className="space-y-1.5">
            {renderSkillBar(
              t("squad.skills.pace"),
              skills?.physical?.pace || 0,
              potential?.physical?.pace || 0,
              "text-signal-blue",
            )}
            {renderSkillBar(
              t("squad.skills.strength"),
              skills?.physical?.strength || 0,
              potential?.physical?.strength || 0,
              "text-signal-blue",
            )}
          </div>
        </div>

        {/* Mental */}
        <div>
          <div className="flex items-center gap-2 mb-1.5">
            <div className="w-1.5 h-4 bg-signal-lilac rounded-full" />
            <h3 className="text-xs font-black tracking-widest uppercase text-on-surface-variant">
              {t("transfers.detail.mental")}
            </h3>
          </div>
          <div className="space-y-1.5">
            {renderSkillBar(
              t("squad.skills.composure"),
              skills?.mental?.composure || 0,
              potential?.mental?.composure || 0,
              "text-signal-lilac",
            )}
            {renderSkillBar(
              t("squad.skills.positioning"),
              skills?.mental?.positioning || 0,
              potential?.mental?.positioning || 0,
              "text-signal-lilac",
            )}
          </div>
        </div>

        {/* Set Pieces */}
        <div>
          <div className="flex items-center gap-2 mb-1.5">
            <div className="w-1.5 h-4 bg-signal-gold rounded-full" />
            <h3 className="text-xs font-black tracking-widest uppercase text-on-surface-variant">
              {t("squad.skills.setPieces")}
            </h3>
          </div>
          <div className="space-y-1.5">
            {renderSkillBar(
              t("squad.skills.freeKicks"),
              skills?.setPieces?.freeKicks || 0,
              potential?.setPieces?.freeKicks || 0,
              "text-signal-gold",
            )}
            {renderSkillBar(
              t("squad.skills.penalties"),
              skills?.setPieces?.penalties || 0,
              potential?.setPieces?.penalties || 0,
              "text-signal-gold",
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
