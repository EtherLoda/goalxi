"use client";

import { InjuryIcon, MinorInjuryIcon } from "@/components/match/commentary-icons";
import { getRecoveryEstimate } from "@/lib/format-recovery-weeks";
import type { Player } from "@/lib/api";
import { useTranslations } from "next-intl";

interface PlayerInjuryIconProps {
  player: Pick<
    Player,
    | "currentInjuryValue"
    | "injuryType"
    | "injuryState"
    | "estimatedRecoveryDays"
  >;
  /** Override the player-payload estimate when the screen has a fresher one. */
  estimatedDays?: number;
  className?: string;
}

/**
 * Compact injury marker for the line that carries a player's name.
 *
 * Minor injuries use the amber bandage icon; severe injuries use the red
 * hospital icon plus a corner badge with the estimated weeks out. The badge is
 * intentionally number-only — the full type/severity/ETA is in the tooltip and
 * aria-label, so the name row stays scannable.
 */
export function PlayerInjuryIcon({
  player,
  estimatedDays,
  className,
}: PlayerInjuryIconProps) {
  const t = useTranslations("medical");
  const value = player.currentInjuryValue ?? 0;

  if (value <= 0) return null;

  const isMinor = player.injuryState === "minor";
  const injuryType = player.injuryType ?? "other";
  const eta = getRecoveryEstimate(
    estimatedDays ?? player.estimatedRecoveryDays ?? Math.ceil(value / 8),
  );
  const typeLabel = t(`injuryTypes.${injuryType}`);
  const severityLabel = t(isMinor ? "summary.minor" : "summary.severe");
  const etaLabel =
    eta.unit === "days"
      ? t("recoveryDays", { n: eta.value })
      : t("recoveryWeeks", { n: eta.value });
  const label = `${typeLabel} · ${severityLabel} · ${etaLabel}`;

  return (
    <span
      className={[
        "relative inline-flex h-5 w-5 shrink-0 items-center justify-center",
        className ?? "",
      ]
        .filter(Boolean)
        .join(" ")}
      title={label}
      aria-label={label}
      role="img"
    >
      {/* Same glyphs as the match report (commentary-icons): a plaster for a
          knock, the red cross tile for a real injury. */}
      {isMinor ? <MinorInjuryIcon size={18} /> : <InjuryIcon size={18} />}
      {!isMinor && (
        <span
          aria-hidden="true"
          className="absolute -right-1.5 -top-1.5 flex h-[14px] min-w-[14px] items-center justify-center rounded-full bg-error px-[3px] font-label text-[9px] font-black leading-none text-on-error tabular-nums ring-2 ring-surface-container-low"
        >
          {eta.unit === "days" ? `${eta.value}d` : eta.value}
        </span>
      )}
    </span>
  );
}

export default PlayerInjuryIcon;
