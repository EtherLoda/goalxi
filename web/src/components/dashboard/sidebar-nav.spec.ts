import {
  buildSidebarNavGroups,
  isSidebarItemActive,
  parseMatchRouteId,
} from "@/components/dashboard/sidebar-nav";

describe("sidebar-nav", () => {
  const baseTeam = {
    leagueId: 1,
    stadiumId: 1,
    userId: "user-1",
  };

  it("shows overview, firstTeam, and youthTeam for own club", () => {
    const groups = buildSidebarNavGroups({
      locale: "zh",
      myTeam: true,
      currentTeamId: 1,
      displayTeam: baseTeam,
      ownUserId: "user-1",
      hasAcademy: true,
      viewedAcademyId: null,
    });

    expect(groups.map((g) => g.titleKey)).toEqual([
      "overview",
      "firstTeam",
      "youthTeam",
    ]);
    expect(groups[0].items.map((i) => i.labelKey)).toEqual([
      "dashboard",
      "managerProfile",
      "stadium",
      "finance",
    ]);
    expect(groups[1].items.map((i) => i.labelKey)).toEqual([
      "overview",
      "squad",
      "matches",
      "league",
      "training",
      "staff",
      "medical",
      "transfers",
    ]);
    expect(groups[2].items.map((i) => i.labelKey)).toEqual([
      "overview",
      "squad",
      "matches",
      "training",
      "staff",
    ]);
  });

  it("shows public overview and firstTeam (squad, matches, league) without finance or dashboard in view mode", () => {
    const groups = buildSidebarNavGroups({
      locale: "zh",
      myTeam: false,
      currentTeamId: 2,
      displayTeam: baseTeam,
      ownUserId: "user-1",
      hasAcademy: true,
      viewedAcademyId: 2,
    });

    expect(groups.map((g) => g.titleKey)).toEqual([
      "overview",
      "firstTeam",
      "youthTeam",
    ]);

    const overviewKeys = groups[0].items.map((i) => i.labelKey);
    expect(overviewKeys).toEqual(["managerProfile", "stadium"]);
    expect(overviewKeys).not.toContain("dashboard");
    expect(overviewKeys).not.toContain("finance");

    expect(groups[1].items.map((i) => i.labelKey)).toEqual([
      "overview",
      "squad",
      "matches",
      "league",
    ]);
    expect(groups[1].items[0].href).toBe("/zh/teams/2");
    expect(groups[1].items[1].href).toBe("/zh/teams/squad?team=2");
    expect(groups[1].items[2].href).toBe("/zh/matches?team=2");
    expect(groups[1].items[3].href).toBe("/zh/league/1?team=2");

    expect(groups[2].items).toEqual([
      {
        labelKey: "overview",
        href: "/zh/academy/public/2",
        icon: "school",
      },
      {
        labelKey: "matches",
        href: "/zh/academy/matches?team=2",
        icon: "calendar_month",
      },
    ]);
  });

  it("omits managerProfile for BOT clubs, league when leagueId is null, and youthTeam when no academy", () => {
    const groups = buildSidebarNavGroups({
      locale: "en",
      myTeam: false,
      currentTeamId: 99,
      displayTeam: {
        leagueId: null,
        stadiumId: null,
        userId: null,
      },
      ownUserId: "user-1",
      hasAcademy: true,
      viewedAcademyId: null,
    });

    expect(groups.map((g) => g.titleKey)).toEqual(["overview", "firstTeam"]);
    expect(groups[0].items.map((i) => i.labelKey)).toEqual([
      "stadium",
    ]);
    expect(groups[0].items[0].href).toBe("/en/club/stadium?team=99");
    expect(groups[1].items.map((i) => i.labelKey)).toEqual([
      "overview",
      "squad",
      "matches",
    ]);
  });

  it("matches /stadium/:id even when stadium item uses /club/stadium fallback", () => {
    const groups = buildSidebarNavGroups({
      locale: "zh",
      myTeam: false,
      currentTeamId: 2,
      displayTeam: { leagueId: 1, stadiumId: null, userId: null },
      hasAcademy: null,
      viewedAcademyId: null,
    });

    const stadiumItem = groups[0].items.find((i) => i.labelKey === "stadium")!;
    expect(isSidebarItemActive("/zh/stadium/stad-99", stadiumItem)).toBe(true);
    expect(isSidebarItemActive("/zh/club/stadium", stadiumItem)).toBe(true);
    expect(isSidebarItemActive("/zh/teams/team-2", stadiumItem)).toBe(false);
  });

  it("highlights academy matches instead of senior matches on youth match routes", () => {
    const groups = buildSidebarNavGroups({
      locale: "zh",
      myTeam: true,
      currentTeamId: 1,
      displayTeam: baseTeam,
      ownUserId: "user-1",
      hasAcademy: true,
      viewedAcademyId: null,
    });

    const seniorMatches = groups[1].items.find((i) => i.labelKey === "matches")!;
    const youthMatches = groups[2].items.find((i) => i.labelKey === "matches")!;

    expect(parseMatchRouteId("/zh/matches/20401/tactics")).toBe(20401);
    expect(parseMatchRouteId("/zh/matches/20401")).toBe(20401);
    expect(parseMatchRouteId("/zh/matches")).toBeNull();

    expect(
      isSidebarItemActive("/zh/matches/20401/tactics", seniorMatches, {
        isYouthMatchRoute: true,
      }),
    ).toBe(false);
    expect(
      isSidebarItemActive("/zh/matches/20401/tactics", youthMatches, {
        isYouthMatchRoute: true,
      }),
    ).toBe(true);

    expect(
      isSidebarItemActive("/zh/matches/20401/tactics", seniorMatches, {
        isYouthMatchRoute: false,
      }),
    ).toBe(true);
    expect(
      isSidebarItemActive("/zh/matches/20401/tactics", youthMatches, {
        isYouthMatchRoute: false,
      }),
    ).toBe(false);
  });
});
