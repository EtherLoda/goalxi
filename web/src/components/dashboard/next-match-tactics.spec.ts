import { getNextMatchTacticsState } from "@/components/dashboard/next-match-tactics";

describe("getNextMatchTacticsState", () => {
  const nowMs = Date.parse("2026-12-06T12:00:00.000Z");
  const farFutureKickoff = "2026-12-07T12:00:00.000Z";
  const withinLockWindowKickoff = "2026-12-06T12:20:00.000Z";

  const baseMatch = {
    homeTeamId: 10,
    awayTeamId: 20,
    status: "scheduled" as const,
    scheduledAt: farFutureKickoff,
    tacticsLocked: false,
    homeTacticsSet: false,
    awayTacticsSet: false,
  };

  it("returns pending when our club has not submitted tactics", () => {
    expect(getNextMatchTacticsState(baseMatch, 10, nowMs)).toBe("pending");
    expect(getNextMatchTacticsState(baseMatch, 20, nowMs)).toBe("pending");
  });

  it("returns submitted when our home club has submitted tactics", () => {
    expect(
      getNextMatchTacticsState({ ...baseMatch, homeTacticsSet: true }, 10, nowMs),
    ).toBe("submitted");
    // Opponent submitting must not mark away club as submitted
    expect(
      getNextMatchTacticsState({ ...baseMatch, homeTacticsSet: true }, 20, nowMs),
    ).toBe("pending");
  });

  it("returns submitted when our away club has submitted tactics", () => {
    expect(
      getNextMatchTacticsState({ ...baseMatch, awayTacticsSet: true }, 20, nowMs),
    ).toBe("submitted");
    // Opponent submitting must not mark home club as submitted
    expect(
      getNextMatchTacticsState({ ...baseMatch, awayTacticsSet: true }, 10, nowMs),
    ).toBe("pending");
  });

  it("returns locked when tacticsLocked flag is true regardless of submission", () => {
    expect(
      getNextMatchTacticsState(
        { ...baseMatch, tacticsLocked: true, homeTacticsSet: true },
        10,
        nowMs,
      ),
    ).toBe("locked");
  });

  it("returns locked when within the 30-minute pre-match lock window", () => {
    expect(
      getNextMatchTacticsState(
        { ...baseMatch, scheduledAt: withinLockWindowKickoff, homeTacticsSet: true },
        10,
        nowMs,
      ),
    ).toBe("locked");
  });
});
