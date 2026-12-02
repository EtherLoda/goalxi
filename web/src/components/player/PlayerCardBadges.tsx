"use client";

import { useTranslations } from "next-intl";
import { RedCardIcon, YellowCardIcon } from "@/components/match/commentary-icons";
import { Tooltip } from "@/components/ui/Tooltip";
import type { Player } from "@/lib/api";

interface PlayerCardBadgesProps {
  player: Pick<Player, "activeYellowCards" | "suspendedMatches">;
  tooltipSide?: "top" | "bottom";
  size?: number;
}

/**
 * Compact active disciplinary markers rendered next to a player's name:
 *  - 1-2 active yellow cards -> 1 or 2 yellow card icons (3rd converts to red + 1-match ban)
 *  - Red card / active suspension -> red card icon (with remaining-match count when > 1)
 */
export function PlayerCardBadges({
  player,
  tooltipSide = "bottom",
  size = 15,
}: PlayerCardBadgesProps) {
  const t = useTranslations("squad");
  const activeYellows = Math.max(0, player.activeYellowCards ?? 0);
  const suspended = Math.max(0, player.suspendedMatches ?? 0);

  if (activeYellows <= 0 && suspended <= 0) return null;

  const remainingForBan = Math.max(1, 3 - activeYellows);

  return (
    <span className="inline-flex shrink-0 items-center gap-1">
      {activeYellows > 0 ? (
        <Tooltip
          label={t("cards.yellowActive", {
            count: activeYellows,
            remaining: remainingForBan,
          })}
          side={tooltipSide}
        >
          <span
            className="inline-flex shrink-0 items-center -space-x-1"
            aria-label={t("cards.yellowActive", {
              count: activeYellows,
              remaining: remainingForBan,
            })}
            role="img"
          >
            {Array.from({ length: Math.min(activeYellows, 2) }).map((_, i) => (
              <YellowCardIcon key={i} size={size} />
            ))}
          </span>
        </Tooltip>
      ) : null}
      {suspended > 0 ? (
        <Tooltip
          label={t("cards.suspended", { count: suspended })}
          side={tooltipSide}
        >
          <span
            className="inline-flex shrink-0 items-center gap-0.5"
            aria-label={t("cards.suspended", { count: suspended })}
            role="img"
          >
            <RedCardIcon size={size} />
            {suspended > 1 ? (
              <span className="font-label text-[10px] font-bold leading-none tabular-nums text-error">
                {suspended}
              </span>
            ) : null}
          </span>
        </Tooltip>
      ) : null}
    </span>
  );
}
