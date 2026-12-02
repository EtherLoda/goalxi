import { buildCoachTrainingNote } from "./coach-training-note";

const SKILLS: Record<string, string> = {
  passing: "传球",
  pace: "速度",
  dribbling: "盘带",
  composure: "冷静",
};

describe("buildCoachTrainingNote", () => {
  it("reports leveled-up current level and newly revealed potential in coach voice", () => {
    const text = buildCoachTrainingNote({
      season: 1,
      week: 4,
      displayName: "张三",
      skillName: (k) => SKILLS[k] ?? k,
      locale: "zh",
      entry: {
        playerId: 12,
        playerName: "张三",
        latinName: null,
        position: "CM",
        inSlot: true,
        slotIndex: 0,
        skillKey: "passing",
        exposureMinutes: 90,
        leveledUp: true,
        trainedCurrentLevel: 6,
        trainedPotentialLevel: 8,
        reveals: [{ skill: "passing", side: "potential", level: 8 }],
      },
    });
    expect(text).toContain("张三");
    expect(text).toContain("传球");
    expect(text).toContain("良好");
    expect(text).toContain("优秀");
  });

  it("never mentions fogged current level when only potential was revealed", () => {
    const text = buildCoachTrainingNote({
      season: 1,
      week: 4,
      displayName: "李四",
      skillName: (k) => SKILLS[k] ?? k,
      locale: "zh",
      entry: {
        playerId: 15,
        playerName: "李四",
        latinName: null,
        position: "ST",
        inSlot: true,
        slotIndex: 1,
        skillKey: "pace",
        exposureMinutes: 90,
        leveledUp: false,
        trainedCurrentLevel: null,
        trainedPotentialLevel: 9,
        reveals: [{ skill: "pace", side: "potential", level: 9 }],
      },
    });
    expect(text).toContain("速度");
    expect(text).toContain("强大");
  });

  it("writes a surprise bench observation note for non-slotted reveals", () => {
    const text = buildCoachTrainingNote({
      season: 1,
      week: 4,
      displayName: "王五",
      skillName: (k) => SKILLS[k] ?? k,
      locale: "zh",
      entry: {
        playerId: 22,
        playerName: "王五",
        latinName: null,
        position: "CB",
        inSlot: false,
        slotIndex: null,
        skillKey: null,
        exposureMinutes: 90,
        leveledUp: false,
        trainedCurrentLevel: null,
        trainedPotentialLevel: null,
        reveals: [{ skill: "composure", side: "potential", level: 7 }],
      },
    });
    expect(text).toContain("王五");
    expect(text).toContain("冷静");
    expect(text).toContain("稳健");
  });
});
