"use client";

import Link from "next/link";
import { usePathname, useParams, useSearchParams } from "next/navigation";
import { clsx } from "clsx";
import { useAuth } from "@/contexts/AuthContext";
import { useTranslations } from "next-intl";
import { useEffect, useMemo, useState } from "react";
import { api, type Team } from "@/lib/api";
import { isViewingOwnTeam } from "@/lib/team-view";
import { useGameStore } from "@/stores/gameStore";
import { AppIcon } from "@/components/icons/AppIcon";
import { ACADEMY_CHANGED_EVENT } from "@/components/academy/AcademyUi";
import {
  buildSidebarNavGroups,
  isSidebarItemActive,
  parseMatchRouteId,
} from "@/components/dashboard/sidebar-nav";

type Locale = "en" | "zh";

export default function Sidebar() {
  const t = useTranslations("dashboard.nav");
  const pathname = usePathname();
  const params = useParams();
  const searchParams = useSearchParams();
  const { user, team, logout, isLoading: authLoading } = useAuth();
  const { viewTeamId, teamId: storeTeamId } = useGameStore();

  const locale = (params.locale as Locale) || "en";
  const ownTeamId = team?.id || storeTeamId || null;
  const myTeam = isViewingOwnTeam({ viewTeamId, ownTeamId, authLoading });
  const currentTeamId = myTeam ? ownTeamId : viewTeamId;

  // Only the fetched club is state; whether we are viewing someone else is
  // derived. Keeping the two apart means the effect never has to reset state
  // (which React flags as a cascading render) and a stale club can never be
  // shown for one frame after leaving view mode.
  const [fetchedViewTeam, setFetchedViewTeam] = useState<Team | null>(null);
  const [fetchedViewAcademy, setFetchedViewAcademy] = useState<{
    teamId: number;
    academyId: number | null;
  } | null>(null);
  const viewingOther = !myTeam && Boolean(viewTeamId);

  useEffect(() => {
    if (!viewTeamId || !viewingOther) return;
    let cancelled = false;
    Promise.all([
      api.teams.getById(viewTeamId).catch(() => null),
      api.academy.publicViewByTeam(viewTeamId).catch(() => null),
    ]).then(([t, academyRes]) => {
      if (cancelled) return;
      setFetchedViewTeam(t);
      setFetchedViewAcademy({
        teamId: viewTeamId,
        academyId: academyRes?.academy?.id ?? null,
      });
    });
    return () => {
      cancelled = true;
    };
  }, [viewTeamId, viewingOther]);

  // Whether my club has founded an academy. Unknown (null) until fetched;
  // only `false` collapses the group, so a slow call never hides pages that
  // exist. Re-checked when the overview founds or closes one.
  const [hasAcademy, setHasAcademy] = useState<boolean | null>(null);
  useEffect(() => {
    if (!team?.id) return;
    let cancelled = false;
    const check = () =>
      api.academy
        .overview()
        .then((ov) => {
          if (!cancelled) setHasAcademy(Boolean(ov.academy));
        })
        .catch(() => {
          if (!cancelled) setHasAcademy(null);
        });
    void check();
    window.addEventListener(ACADEMY_CHANGED_EVENT, check);
    return () => {
      cancelled = true;
      window.removeEventListener(ACADEMY_CHANGED_EVENT, check);
    };
  }, [team?.id]);

  const viewedTeam =
    viewingOther && fetchedViewTeam?.id === viewTeamId ? fetchedViewTeam : null;
  const viewedAcademyId =
    viewingOther && fetchedViewAcademy?.teamId === viewTeamId
      ? fetchedViewAcademy.academyId
      : null;
  const displayTeam = myTeam ? team : viewedTeam;

  const settingsHref = `/${locale}/settings`;
  const manualHref = `/${locale}/manual`;
  const isSettingsActive =
    pathname === settingsHref || pathname.startsWith(settingsHref + "/");
  const isManualActive =
    pathname === manualHref || pathname.startsWith(manualHref + "/");

  const matchRouteId = useMemo(() => parseMatchRouteId(pathname), [pathname]);
  const youthQueryFlag = searchParams.get("youth") === "1";
  const [fetchedMatchKind, setFetchedMatchKind] = useState<{
    matchId: number;
    isYouth: boolean;
  } | null>(null);

  useEffect(() => {
    if (!matchRouteId || youthQueryFlag) return;
    let cancelled = false;
    api.matches
      .getById(matchRouteId)
      .then((m) => {
        if (!cancelled) {
          setFetchedMatchKind({ matchId: matchRouteId, isYouth: Boolean(m.isYouth) });
        }
      })
      .catch(() => null);
    return () => {
      cancelled = true;
    };
  }, [matchRouteId, youthQueryFlag]);

  const isYouthMatchRoute =
    matchRouteId !== null &&
    (youthQueryFlag ||
      (fetchedMatchKind?.matchId === matchRouteId && fetchedMatchKind.isYouth));

  const navGroups = buildSidebarNavGroups({
    locale,
    myTeam,
    currentTeamId,
    displayTeam,
    ownUserId: user?.id,
    hasAcademy,
    viewedAcademyId,
  });

  return (
    <aside className="fixed left-0 top-0 h-screen w-64 bg-surface-container-low border-r border-white/5 flex flex-col z-40">
      {/* Logo */}
      <div className="h-16 flex items-center px-6 border-b border-white/5">
        <Link
          href={
            myTeam
              ? `/${locale}/dashboard${currentTeamId ? `?team=${currentTeamId}` : ""}`
              : currentTeamId
                ? `/${locale}/teams/${currentTeamId}`
                : `/${locale}/dashboard`
          }
          className="flex items-center gap-2"
        >
          <span className="font-headline font-black text-sm uppercase tracking-[0.15em] text-primary">
            GoalXi
          </span>
          <span className="font-label text-[10px] font-bold text-primary/50 bg-primary/10 px-1.5 py-0.5 rounded uppercase tracking-wider">
            MGR
          </span>
        </Link>
      </div>

      {/* Team Indicator */}
      <div className="px-3 py-3 border-b border-white/5 flex justify-center">
        <span className="font-headline font-black text-sm uppercase tracking-[0.2em] text-on-surface/70 truncate">
          {displayTeam?.name || t("clubProfile")}
        </span>
      </div>

      {/* Nav */}
      <nav className="flex-1 overflow-y-auto py-6 px-3 space-y-6">
        {navGroups.map((group) => (
          <div key={group.titleKey}>
            <h4 className="font-label text-[10px] font-black uppercase tracking-[0.2em] text-on-surface-variant/50 mb-3 px-3">
              {t(group.titleKey)}
            </h4>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const isActive = isSidebarItemActive(pathname, item, {
                  isYouthMatchRoute,
                });
                return (
                  <Link
                    key={item.labelKey}
                    href={item.href}
                    className={clsx(
                      "flex items-center gap-3 px-3 py-2.5 rounded-lg font-headline text-xs font-medium transition-all",
                      isActive
                        ? "bg-primary text-on-primary"
                        : "text-on-surface-variant hover:text-on-surface hover:bg-white/5",
                    )}
                  >
                    <AppIcon
                      name={item.icon}
                      fill={isActive}
                      className={clsx(
                        "text-lg",
                        isActive ? "" : "text-on-surface-variant/60",
                      )}
                    />
                    {t(item.labelKey)}
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Bottom */}
      <div className="p-4 border-t border-white/5 space-y-3">
        <div className="flex gap-3">
          <Link
            href={settingsHref}
            aria-label={t("settings")}
            title={t("settings")}
            aria-current={isSettingsActive ? "page" : undefined}
            className={clsx(
              "flex-1 flex items-center justify-center py-2 rounded-lg transition-all",
              isSettingsActive
                ? "bg-primary text-on-primary"
                : "text-on-surface-variant hover:text-primary hover:bg-white/5",
            )}
          >
            <AppIcon name="settings" className="text-lg" />
          </Link>
          <Link
            href={manualHref}
            aria-label={t("manual")}
            title={t("manual")}
            aria-current={isManualActive ? "page" : undefined}
            className={clsx(
              "flex-1 flex items-center justify-center py-2 rounded-lg transition-all",
              isManualActive
                ? "bg-primary text-on-primary"
                : "text-on-surface-variant hover:text-primary hover:bg-white/5",
            )}
          >
            <AppIcon name="menu_book" className="text-lg" />
          </Link>
        </div>
        {/* User */}
        <div className="flex items-center gap-3 px-2">
          <div className="w-8 h-8 rounded-full bg-primary/20 border border-primary/30 flex items-center justify-center">
            <span className="font-headline font-black text-xs text-primary">
              {user?.nickname?.charAt(0) || "U"}
            </span>
          </div>
          <div className="flex-1 min-w-0">
            <div className="font-headline text-xs font-bold text-on-surface truncate">
              {user?.nickname || t("managerProfile")}
            </div>
            <div className="font-body text-[10px] text-on-surface-variant truncate">
              {/* Your club, not the one you are browsing. */}
              {team?.name || t("noTeam")}
            </div>
          </div>
          <button
            onClick={logout}
            aria-label={t("logout")}
            title={t("logout")}
            className="text-on-surface-variant hover:text-error transition-colors"
          >
            <AppIcon name="logout" className="text-base" />
          </button>
        </div>
      </div>
    </aside>
  );
}
