import { FindOperator, In } from 'typeorm';
import {
  MatchEntity,
  MatchStatus,
  MatchType,
  TeamAcademyEntity,
  TeamEntity,
  YouthFixtureRequestEntity,
  YouthMatchKind,
  YouthPlayerEntity,
  YouthTrainingLogEntity,
} from '@goalxi/database';
import { YouthSettlementProcessor } from './youth.processor';

/** PlayerSkills is grouped by category, not flat (see training-calculator). */
function skillsAt(level: number): any {
  return {
    physical: { pace: level, strength: level },
    technical: {
      finishing: level, passing: level, dribbling: level, defending: level,
    },
    goalkeeper: { reflexes: level, handling: level, aerial: level },
    mental: { positioning: level, composure: level },
    setPieces: { freeKicks: level, penalties: level },
  };
}

function matchesWhere(row: any, where: any): boolean {
  if (!where) return true;
  return Object.entries(where).every(([key, expected]) => {
    const actual = row[key];
    if (expected instanceof FindOperator) {
      const values: any[] = expected.value;
      return Array.isArray(values) ? values.includes(actual) : values === actual;
    }
    return actual === expected;
  });
}

class FakeRepo {
  rows: any[] = [];
  private seq = 0;
  constructor(rows: any[] = []) {
    this.rows = rows;
  }
  create(input: any) {
    return { ...input };
  }
  async save(input: any) {
    const list = Array.isArray(input) ? input : [input];
    for (const row of list) {
      if (row.id === undefined) row.id = 'row-' + ++this.seq;
      const index = this.rows.findIndex((candidate) => candidate.id === row.id);
      if (index >= 0) this.rows[index] = row;
      else this.rows.push(row);
    }
    return input;
  }
  async find(options: any = {}) {
    const where = options.where;
    const filtered = this.rows.filter((row) =>
      Array.isArray(where)
        ? where.some((clause: any) => matchesWhere(row, clause))
        : matchesWhere(row, where),
    );
    return options.take ? filtered.slice(0, options.take) : filtered;
  }
  async findOne(options: any = {}) {
    const rows = await this.find(options);
    return rows[0] ?? null;
  }
  async count(options: any = {}) {
    const rows = await this.find(options);
    return rows.length;
  }
  async delete(criteria: any) {
    const values = criteria?.id instanceof FindOperator ? criteria.id.value : [];
    const list = Array.isArray(values) ? values : [values];
    this.rows = this.rows.filter((row) => !list.includes(row.id));
    return { affected: 1 };
  }
}

interface Harness {
  processor: YouthSettlementProcessor;
  repos: Map<any, FakeRepo>;
  academy: TeamAcademyEntity;
  players: any[];
}

function buildHarness(options: { playerAges?: number[]; existingLogs?: boolean } = {}): Harness {
  const teamId = 1;
  const academy = {
    id: 1,
    teamId,
    rating: 3,
    capacity: 16,
    coachStaffId: null,
    slotPlayerIds: [1, 2, 3],
    trainingFocus: 'physical',
  } as unknown as TeamAcademyEntity;

  const ages = options.playerAges ?? [16, 16, 16, 15, 16];
  const players = ages.map((age, index) => ({
    id: index + 1,
    academyId: 1,
    age,
    position: index === 0 ? 'GK' : 'CM',
    isGoalkeeper: index === 0,
    potentialAbility: 70,
    currentSkills: skillsAt(8),
    potentialSkills: skillsAt(18),
    experience: 12,
    youthFog: { skills: {}, fullMatches: 0 },
  }));

  const bot = { id: 2, isBot: true } as unknown as TeamEntity;

  const repos = new Map<any, FakeRepo>();
  repos.set(TeamAcademyEntity, new FakeRepo([academy]));
  repos.set(YouthPlayerEntity, new FakeRepo(players));
  repos.set(TeamEntity, new FakeRepo([bot]));
  repos.set(MatchEntity, new FakeRepo([]));
  repos.set(YouthFixtureRequestEntity, new FakeRepo([]));
  repos.set(
    YouthTrainingLogEntity,
    new FakeRepo(
      options.existingLogs
        ? [{ id: '1', teamId, season: 1, week: 1, playerId: 9, tpGranted: 5 }]
        : [],
    ),
  );
  repos.set('staff', new FakeRepo([{ id: 1, level: 3 }]));

  const manager = {
    getRepository: (target: any) => repos.get(target),
  };
  const dataSource = {
    transaction: async (callback: any) => callback(manager),
  };
  const logger = { info: () => undefined, warn: () => undefined, error: () => undefined };
  const notifications = { create: jest.fn().mockResolvedValue(undefined) };
  const processor = new YouthSettlementProcessor(logger as any, dataSource as any, notifications as any);

  return { processor, repos, academy, players };
}

describe('YouthSettlementProcessor', () => {
  it('plays one sparring fixture and trains only the three slots', async () => {
    const harness = buildHarness();
    const result = await (harness.processor as any).settleWeek(
      { getRepository: (target: any) => harness.repos.get(target) },
      1,
      1,
    );

    expect(result.fixtures).toBe(1);
    expect(result.trained).toBe(3);

    const matches = harness.repos.get(MatchEntity)!.rows;
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({
      leagueId: null,
      isYouth: true,
      youthKind: YouthMatchKind.SPARRING,
      type: MatchType.FRIENDLY,
      status: MatchStatus.COMPLETED,
      homeTeamId: 1,
      awayTeamId: 2,
    });

    const logs = harness.repos.get(YouthTrainingLogEntity)!.rows;
    expect(logs).toHaveLength(harness.players.length);

    const slotted = logs.filter((row) => row.slotIndex !== null);
    expect(slotted).toHaveLength(3);
    for (const row of slotted) {
      expect(row.tpGranted).toBeGreaterThan(0);
      expect(row.skillKey).toBeTruthy();
      expect(row.breakdown.cap).toBeGreaterThan(0);
      expect(row.exposureMinutes).toBe(90);
      expect(row.breakdown.revealed).toEqual([row.skillKey]);
      expect(row.breakdown.revealedDetails).toHaveLength(1);
      expect(row.breakdown.revealedDetails[0].skill).toBe(row.skillKey);
      expect(['current', 'potential']).toContain(row.breakdown.revealedDetails[0].side);
    }

    const benched = logs.filter((row) => row.slotIndex === null);
    expect(benched).toHaveLength(2);
    for (const row of benched) {
      expect(row.tpGranted).toBe(0);
      expect(row.breakdown.reason).toBe('not-in-slot');
    }
    const benchedWithReveal = benched.filter((row) => (row.breakdown.revealed?.length ?? 0) > 0);
    expect(benchedWithReveal).toHaveLength(1);
    expect(benchedWithReveal[0].breakdown.revealed).toHaveLength(1);
    expect(benchedWithReveal[0].breakdown.revealedDetails).toHaveLength(1);
    expect(['current', 'potential']).toContain(benchedWithReveal[0].breakdown.revealedDetails[0].side);

    // All 5 players started the 90-minute youth match and earned +0.1 XP each,
    // and full-match mental fog tracking is no longer incremented.
    const savedPlayers = harness.repos.get(YouthPlayerEntity)!.rows;
    for (const p of savedPlayers) {
      expect(p.experience).toBeCloseTo(12.1, 3);
      expect(p.youthFog.fullMatches ?? 0).toBe(0);
    }
  });

  it('purges a 19-year-old and clears his training slot', async () => {
    const harness = buildHarness({ playerAges: [19, 17, 16, 15, 16] });
    const result = await (harness.processor as any).settleWeek(
      { getRepository: (target: any) => harness.repos.get(target) },
      1,
      1,
    );

    expect(result.purged).toBe(1);
    const remaining = harness.repos.get(YouthPlayerEntity)!.rows;
    expect(remaining).toHaveLength(harness.players.length - 1);
    expect(remaining.some((row) => row.id === 1)).toBe(false);

    const academy = harness.repos.get(TeamAcademyEntity)!.rows[0];
    expect(academy.slotPlayerIds).toEqual([2, 3]);
  });

  it('is idempotent for a week that already has log rows', async () => {
    const harness = buildHarness({ existingLogs: true });
    const result = await (harness.processor as any).settleWeek(
      { getRepository: (target: any) => harness.repos.get(target) },
      1,
      1,
    );

    expect(result.fixtures).toBe(0);
    expect(harness.repos.get(MatchEntity)!.rows).toHaveLength(0);
  });
});
