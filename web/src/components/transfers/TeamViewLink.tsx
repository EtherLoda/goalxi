"use client";

import { useLocale } from "next-intl";
import { useRouter } from "next/navigation";
import { useGameStore } from "@/stores/gameStore";
import { clubHref } from "@/lib/team-view";

/**
 * Club name that opens the club in view mode — same contract as the market
 * card and the standings: switch the app into that club, then navigate.
 */
export function TeamViewLink({
  teamId,
  name,
  className = "",
}: {
  teamId: string | null | undefined;
  name: string | null | undefined;
  className?: string;
}) {
  const locale = useLocale();
  const router = useRouter();
  const { setViewTeam } = useGameStore();
  if (!teamId || !name) return <span className={className}>{name ?? "—"}</span>;
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        setViewTeam(teamId);
        router.push(clubHref(locale, teamId));
      }}
      className={`min-w-0 truncate text-left transition-colors duration-quick hover:text-primary hover:underline ${className}`}
    >
      {name}
    </button>
  );
}
