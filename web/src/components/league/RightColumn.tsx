"use client";

import { AppIcon, type MaterialIconName } from "@/components/icons/AppIcon";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { clsx } from "clsx";
import StandingsTable from "./StandingsTable";
import TeamStatusTable from "./TeamStatusTable";
import { type Standing, type LeagueTeamStatusBoard } from "@/lib/api";
import type { LeagueZoneModel } from "@/lib/league-zones";

interface RightColumnProps {
  standings: Standing[];
  userTeamId?: string;
  locale?: string;
  /** Promotion / relegation cut-offs for this league, for the standings zones. */
  zones?: LeagueZoneModel | null;
  /** Squad condition board. `null` while loading or when the call failed. */
  teamStatus?: LeagueTeamStatusBoard | null;
}

type TabKey = "standings" | "status";

const TAB_ICONS: Record<TabKey, MaterialIconName> = {
  standings: "leaderboard",
  status: "medical_information",
};

/**
 * The league's two tables.
 *
 * Fixtures and league data used to be two more tabs here. They are their own
 * pages now, reached from the rail: a tab strip over a panel that also had to
 * be exactly sixteen rows tall forced both lists into a scroll box, and
 * neither subject belongs in the same card as the standings.
 */
export default function RightColumn({
  standings,
  userTeamId,
  locale = "en",
  zones = null,
  teamStatus = null,
}: RightColumnProps) {
  const t = useTranslations();
  const [activeTab, setActiveTab] = useState<TabKey>("standings");

  const tabs: { key: TabKey; label: string }[] = [
    { key: "standings", label: t("league.rightColumn.standings") },
    { key: "status", label: t("league.rightColumn.status") },
  ];

  return (
    <div className="glass-panel rounded-2xl overflow-hidden flex flex-col self-start border border-white/5">
      {/* Segmented tab control */}
      <div className="px-3 pt-3 shrink-0">
        <div className="glass-panel rounded-full p-1 inline-flex items-center gap-1 w-full">
          {tabs.map((tab) => {
            const active = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                onClick={() => setActiveTab(tab.key)}
                className={clsx(
                  "flex-1 inline-flex items-center justify-center gap-1.5 h-8 px-2 rounded-full whitespace-nowrap",
                  "font-headline text-[11px] font-black uppercase tracking-[0.12em]",
                  "transition-all",
                  active
                    ? "bg-primary text-on-primary shadow-[0_0_14px_rgba(0,228,121,0.45)]"
                    : "text-on-surface-variant hover:text-on-surface",
                )}
              >
                <AppIcon name={TAB_ICONS[tab.key]} className="text-[14px]" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Tab content sits at natural height: the standings tab is exactly
          sixteen rows, with no leftover empty space when the league has 16
          teams. */}
      <div className="p-3 pt-2">
        {activeTab === "standings" && (
          <StandingsTable
            standings={standings}
            userTeamId={userTeamId}
            locale={locale}
            zones={zones}
          />
        )}

        {activeTab === "status" && (
          <TeamStatusTable
            board={teamStatus}
            userTeamId={userTeamId}
            locale={locale}
          />
        )}
      </div>
    </div>
  );
}
