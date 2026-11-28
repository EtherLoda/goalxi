import { isViewingOwnTeam } from "@/lib/team-view";
import { useGameStore } from "@/stores/gameStore";

describe("team-view and gameStore viewTeamId normalization", () => {
  beforeEach(() => {
    useGameStore.getState().clear();
  });

  describe("isViewingOwnTeam", () => {
    it("returns true when viewTeamId is null", () => {
      expect(
        isViewingOwnTeam({ viewTeamId: null, ownTeamId: "team-1" }),
      ).toBe(true);
    });

    it("returns true when viewTeamId matches ownTeamId", () => {
      expect(
        isViewingOwnTeam({ viewTeamId: "team-1", ownTeamId: "team-1" }),
      ).toBe(true);
    });

    it("returns false when viewing another club", () => {
      expect(
        isViewingOwnTeam({ viewTeamId: "team-2", ownTeamId: "team-1" }),
      ).toBe(false);
    });

    it("returns true while auth is still hydrating and ownTeamId is unknown", () => {
      expect(
        isViewingOwnTeam({
          viewTeamId: "team-2",
          ownTeamId: null,
          authLoading: true,
        }),
      ).toBe(true);
    });

    it("returns false for an anonymous visitor after auth finishes", () => {
      expect(
        isViewingOwnTeam({
          viewTeamId: "team-2",
          ownTeamId: null,
          authLoading: false,
        }),
      ).toBe(false);
    });

    it("gives urlTeamId precedence over a stale viewTeamId", () => {
      expect(
        isViewingOwnTeam({
          viewTeamId: "team-2",
          ownTeamId: "team-1",
          urlTeamId: "team-1",
        }),
      ).toBe(true);
      expect(
        isViewingOwnTeam({
          viewTeamId: null,
          ownTeamId: "team-1",
          urlTeamId: "team-2",
        }),
      ).toBe(false);
    });
  });

  describe("useGameStore normalization", () => {
    it("normalizes setViewTeam(ownTeamId) to null", () => {
      useGameStore.getState().setTeam({
        teamId: "own-1",
        teamName: "Own FC",
        leagueId: "l-1",
        leagueName: "Div 1",
      });

      useGameStore.getState().setViewTeam("other-2");
      expect(useGameStore.getState().viewTeamId).toBe("other-2");

      useGameStore.getState().setViewTeam("own-1");
      expect(useGameStore.getState().viewTeamId).toBeNull();
    });

    it("clears viewTeamId if setTeam hydrates with the matching id", () => {
      useGameStore.getState().setViewTeam("own-1");
      expect(useGameStore.getState().viewTeamId).toBe("own-1");

      useGameStore.getState().setTeam({
        teamId: "own-1",
        teamName: "Own FC",
        leagueId: "l-1",
        leagueName: "Div 1",
      });

      expect(useGameStore.getState().viewTeamId).toBeNull();
    });
  });
});
