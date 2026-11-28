import type { MaterialIconName } from "@/components/icons/AppIcon";

export interface SidebarNavItem {
  labelKey: string;
  href: string;
  icon: MaterialIconName;
  matchPrefixes?: readonly string[];
}

export interface SidebarNavGroup {
  titleKey: string;
  items: readonly SidebarNavItem[];
}

export interface BuildSidebarNavOptions {
  locale: string;
  myTeam: boolean;
  currentTeamId: string | null | undefined;
  displayTeam:
    | {
        leagueId?: string | null;
        stadiumId?: string | null;
        userId?: string | null;
      }
    | null
    | undefined;
  ownUserId?: string | null;
  hasAcademy: boolean | null;
  viewedAcademyId: string | null;
}

export function buildSidebarNavGroups({
  locale,
  myTeam,
  currentTeamId,
  displayTeam,
  ownUserId,
  hasAcademy,
  viewedAcademyId,
}: BuildSidebarNavOptions): SidebarNavGroup[] {
  const teamIdParam = currentTeamId ?? "";
  const stadiumHref = displayTeam?.stadiumId
    ? `/${locale}/stadium/${displayTeam.stadiumId}`
    : `/${locale}/club/stadium?team=${teamIdParam}`;

  const stadiumPrefixes = [
    `/${locale}/club/stadium`,
    `/${locale}/stadium`,
  ] as const;

  const viewedManagerId = myTeam ? ownUserId : displayTeam?.userId;
  const managerHref = viewedManagerId
    ? `/${locale}/managers/${viewedManagerId}`
    : myTeam
      ? `/${locale}/dashboard`
      : null;

  const clubProfileHref = currentTeamId
    ? `/${locale}/teams/${currentTeamId}`
    : `/${locale}/dashboard`;

  const leagueItem: SidebarNavItem | null = displayTeam?.leagueId
    ? {
        labelKey: "league",
        href: `/${locale}/league/${displayTeam.leagueId}?team=${teamIdParam}`,
        icon: "emoji_events",
      }
    : myTeam
      ? {
          labelKey: "league",
          href: "#",
          icon: "emoji_events",
        }
      : null;

  if (!myTeam) {
    const overviewItems: SidebarNavItem[] = [
      { labelKey: "clubProfile", href: clubProfileHref, icon: "shield" },
      ...(managerHref
        ? ([{ labelKey: "managerProfile", href: managerHref, icon: "person" }] satisfies SidebarNavItem[])
        : []),
      {
        labelKey: "stadium",
        href: stadiumHref,
        icon: "stadium",
        matchPrefixes: stadiumPrefixes,
      },
    ];

    const firstTeamItems: SidebarNavItem[] = [
      { labelKey: "squad", href: `/${locale}/teams/squad?team=${teamIdParam}`, icon: "groups" },
      { labelKey: "matches", href: `/${locale}/matches?team=${teamIdParam}`, icon: "calendar_month" },
      ...(leagueItem ? [leagueItem] : []),
    ];

    const groups: SidebarNavGroup[] = [
      { titleKey: "overview", items: overviewItems },
      { titleKey: "firstTeam", items: firstTeamItems },
    ];

    if (viewedAcademyId) {
      groups.push({
        titleKey: "youthTeam",
        items: [
          {
            labelKey: "overview",
            href: `/${locale}/academy/public/${viewedAcademyId}`,
            icon: "school",
          },
        ],
      });
    }

    return groups;
  }

  const overviewItems: SidebarNavItem[] = [
    { labelKey: "dashboard", href: `/${locale}/dashboard?team=${teamIdParam}`, icon: "home" },
    { labelKey: "clubProfile", href: clubProfileHref, icon: "shield" },
    ...(managerHref
      ? ([{ labelKey: "managerProfile", href: managerHref, icon: "person" }] satisfies SidebarNavItem[])
      : []),
    {
      labelKey: "stadium",
      href: stadiumHref,
      icon: "stadium",
      matchPrefixes: stadiumPrefixes,
    },
    { labelKey: "finance", href: `/${locale}/club/finance?team=${teamIdParam}`, icon: "account_balance_wallet" },
  ];

  const firstTeamItems: SidebarNavItem[] = [
    { labelKey: "squad", href: `/${locale}/teams/squad?team=${teamIdParam}`, icon: "groups" },
    { labelKey: "matches", href: `/${locale}/matches?team=${teamIdParam}`, icon: "calendar_month" },
    ...(leagueItem ? [leagueItem] : []),
    { labelKey: "cup", href: `/${locale}/cup`, icon: "workspace_premium" },
    { labelKey: "training", href: `/${locale}/training?team=${teamIdParam}`, icon: "fitness_center" },
    { labelKey: "staff", href: `/${locale}/staff?team=${teamIdParam}`, icon: "groups" },
    { labelKey: "medical", href: `/${locale}/club/medical?team=${teamIdParam}`, icon: "medical_services" },
    { labelKey: "transfers", href: `/${locale}/transfers?team=${teamIdParam}`, icon: "swap_horiz" },
  ];

  const youthItems: SidebarNavItem[] = [
    { labelKey: "overview", href: `/${locale}/academy/overview?team=${teamIdParam}`, icon: "home" },
    ...(hasAcademy === false
      ? []
      : ([
          { labelKey: "squad", href: `/${locale}/academy/squad?team=${teamIdParam}`, icon: "groups" },
          { labelKey: "matches", href: `/${locale}/academy/matches?team=${teamIdParam}`, icon: "calendar_month" },
          { labelKey: "training", href: `/${locale}/academy/training?team=${teamIdParam}`, icon: "fitness_center" },
          { labelKey: "staff", href: `/${locale}/academy/staff?team=${teamIdParam}`, icon: "person" },
        ] satisfies SidebarNavItem[])),
  ];

  return [
    { titleKey: "overview", items: overviewItems },
    { titleKey: "firstTeam", items: firstTeamItems },
    { titleKey: "youthTeam", items: youthItems },
  ];
}

export function isSidebarItemActive(pathname: string, item: SidebarNavItem): boolean {
  const itemPath = item.href.split("?")[0];
  if (itemPath !== "#" && (pathname === itemPath || pathname.startsWith(itemPath + "/"))) {
    return true;
  }
  if (!item.matchPrefixes) return false;
  return item.matchPrefixes.some(
    (prefix) => pathname === prefix || pathname.startsWith(prefix + "/"),
  );
}
