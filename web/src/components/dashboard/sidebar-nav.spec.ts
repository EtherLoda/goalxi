import {
  buildSidebarNavGroups,
  isSidebarItemActive,
} from "@/components/dashboard/sidebar-nav";

describe("sidebar-nav", () => {
  const baseTeam = {
    leagueId: "league-1",
    stadiumId: "stadium-1",
    userId: "user-1",
  };

  it("shows overview, firstTeam, and youthTeam for own club", () => {
    const groups = buildSidebarNavGroups({
      locale: "zh",
      myTeam: true,
      currentTeamId: "team-1",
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
      "clubProfile",
      "managerProfile",
      "stadium",
      "finance",
    ]);
    expect(groups[1].items.map((i) => i.labelKey)).toEqual([
      "squad",
      "matches",
      "league",
      "cup",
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
      currentTeamId: "team-2",
      displayTeam: baseTeam,
      ownUserId: "user-1",
      hasAcademy: true,
      viewedAcademyId: "acad-2",
    });

    expect(groups.map((g) => g.titleKey)).toEqual([
      "overview",
      "firstTeam",
      "youthTeam",
    ]);

    const overviewKeys = groups[0].items.map((i) => i.labelKey);
    expect(overviewKeys).toEqual(["clubProfile", "managerProfile", "stadium"]);
    expect(overviewKeys).not.toContain("dashboard");
    expect(overviewKeys).not.toContain("finance");

    expect(groups[1].items.map((i) => i.labelKey)).toEqual([
      "squad",
      "matches",
      "league",
    ]);
    expect(groups[1].items[0].href).toBe("/zh/teams/squad?team=team-2");
    expect(groups[1].items[1].href).toBe("/zh/matches?team=team-2");
    expect(groups[1].items[2].href).toBe("/zh/league/league-1?team=team-2");

    expect(groups[2].items).toEqual([
      {
        labelKey: "overview",
        href: "/zh/academy/public/acad-2",
        icon: "school",
      },
    ]);
  });

  it("omits managerProfile for BOT clubs, league when leagueId is null, and youthTeam when no academy", () => {
    const groups = buildSidebarNavGroups({
      locale: "en",
      myTeam: false,
      currentTeamId: "bot-1",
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
      "clubProfile",
      "stadium",
    ]);
    expect(groups[0].items[1].href).toBe("/en/club/stadium?team=bot-1");
    expect(groups[1].items.map((i) => i.labelKey)).toEqual([
      "squad",
      "matches",
    ]);
  });

  it("matches /stadium/:id even when stadium item uses /club/stadium fallback", () => {
    const groups = buildSidebarNavGroups({
      locale: "zh",
      myTeam: false,
      currentTeamId: "team-2",
      displayTeam: { leagueId: "l1", stadiumId: null, userId: null },
      hasAcademy: null,
      viewedAcademyId: null,
    });

    const stadiumItem = groups[0].items.find((i) => i.labelKey === "stadium")!;
    expect(isSidebarItemActive("/zh/stadium/stad-99", stadiumItem)).toBe(true);
    expect(isSidebarItemActive("/zh/club/stadium", stadiumItem)).toBe(true);
    expect(isSidebarItemActive("/zh/teams/team-2", stadiumItem)).toBe(false);
  });
});
