import { FindOperator } from 'typeorm';
import {
  MatchEntity,
  MatchEventEntity,
  MatchStatus,
  MatchTacticsEntity,
  MatchType,
  TeamAcademyEntity,
  TeamEntity,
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
  notifications: { create: jest.Mock };
}

function buildHarness(
  options: {
    playerAges?: number[];
    existingLogs?: boolean;
    withCompletedMatch?: boolean;
    rating?: number;
    ratingPoints?: number;
    weekSeniorApps?: number;
    ownerUserId?: string | null;
  } = {},
): Harness {
  const teamId = 1;
  const academy = {
    id: 1,
    teamId,
    name: 'Test Academy',
    rating: options.rating ?? 3,
    ratingPoints: options.ratingPoints ?? 150,
    capacity: 16,
    coachStaffId: null,
    slotPlayerIds: [1, 2, 3],
    trainingFocus: 'physical',
    seasonYouthWins: 0,
    weekSeniorApps: options.weekSeniorApps ?? 0,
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
    injuryWeeks: 0,
  }));

  const ownerTeam = {
    id: 1,
    name: 'Test FC',
    userId: options.ownerUserId === undefined ? 'user-1' : options.ownerUserId,
    isBot: false,
  } as unknown as TeamEntity;
  const bot = { id: 2, isBot: true, userId: null } as unknown as TeamEntity;

  const completedMatches = options.withCompletedMatch
    ? [
        {
          id: 101,
          leagueId: null,
          season: 1,
          week: 1,
          isYouth: true,
          youthKind: YouthMatchKind.ACADEMY,
          type: MatchType.FRIENDLY,
          status: MatchStatus.COMPLETED,
          homeTeamId: 1,
          awayTeamId: 2,
          homeScore: 2,
          awayScore: 1,
          homeForfeit: false,
          awayForfeit: false,
          secondHalfInjuryTime: 0,
          hasExtraTime: false,
        },
      ]
    : [];
  const tacticsRows = options.withCompletedMatch
    ? [
        {
          id: '1',
          matchId: 101,
          teamId: 1,
          lineupV2: {
            GK: 1,
            LB: 2,
            CB: 3,
            CM: 4,
            CF: 5,
          },
        },
      ]
    : [];

  const repos = new Map<any, FakeRepo>();
  repos.set(TeamAcademyEntity, new FakeRepo([academy]));
  repos.set(YouthPlayerEntity, new FakeRepo(players));
  repos.set(TeamEntity, new FakeRepo([ownerTeam, bot]));
  repos.set(MatchEntity, new FakeRepo(completedMatches));
  repos.set(MatchTacticsEntity, new FakeRepo(tacticsRows));
  repos.set(MatchEventEntity, new FakeRepo([]));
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

  return { processor, repos, academy, players, notifications };
}

describe('YouthSettlementProcessor', () => {
  it('settles training from a completed Wednesday youth match and trains only the three slots', async () => {
    const harness = buildHarness({ withCompletedMatch: true });
    const result = await (harness.processor as any).settleWeek(
      { getRepository: (target: any) => harness.repos.get(target) },
      1,
      1,
    );

    expect(result.fixtures).toBe(1);
    expect(result.trained).toBe(3);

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

    // Academy win was credited from the completed 2-1 match
    expect(harness.academy.seasonYouthWins).toBe(1);
  });

  it('grants 0 exposure and 0 TP when an academy skipped this week (no completed match)', async () => {
    const harness = buildHarness({ withCompletedMatch: false });
    const result = await (harness.processor as any).settleWeek(
      { getRepository: (target: any) => harness.repos.get(target) },
      1,
      1,
    );

    expect(result.fixtures).toBe(0);
    expect(result.trained).toBe(0);
    const logs = harness.repos.get(YouthTrainingLogEntity)!.rows;
    for (const row of logs) {
      expect(row.exposureMinutes).toBe(0);
      expect(row.tpGranted).toBe(0);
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

  it('sends academyRatingIncreased when weekly points rise without a level change', async () => {
    // Win (+5) + 0 apps - 3 decay = +2 => 150 -> 152 (stays ★3).
    const harness = buildHarness({
      withCompletedMatch: true,
      rating: 3,
      ratingPoints: 150,
    });
    await harness.processor.process({ data: { season: 1, week: 1 } } as any);

    expect(harness.notifications.create).toHaveBeenCalledWith(
      'user-1',
      'ACADEMY_RATING_CHANGED',
      'notification.academyRatingIncreased',
      expect.objectContaining({
        delta: 2,
        signedDelta: 2,
        ratingPoints: 152,
        previousRating: 3,
        rating: 3,
      }),
    );
  });

  it('sends academyRatingUpgraded when weekly points cross into a higher star', async () => {
    // Win (+5) + 3 apps - 3 decay = +5 => 148 (★2) -> 153 (★3).
    const harness = buildHarness({
      withCompletedMatch: true,
      rating: 2,
      ratingPoints: 148,
      weekSeniorApps: 3,
    });
    await harness.processor.process({ data: { season: 1, week: 1 } } as any);

    expect(harness.notifications.create).toHaveBeenCalledWith(
      'user-1',
      'ACADEMY_RATING_CHANGED',
      'notification.academyRatingUpgraded',
      expect.objectContaining({
        delta: 5,
        signedDelta: 5,
        ratingPoints: 153,
        previousRating: 2,
        rating: 3,
      }),
    );
  });

  it('sends academyRatingDowngraded when weekly decay drops the academy a star', async () => {
    // No match (0) + 0 apps - 3 decay = -3 => 150 (★3) -> 147 (★2).
    const harness = buildHarness({
      withCompletedMatch: false,
      rating: 3,
      ratingPoints: 150,
    });
    await harness.processor.process({ data: { season: 1, week: 1 } } as any);

    expect(harness.notifications.create).toHaveBeenCalledWith(
      'user-1',
      'ACADEMY_RATING_CHANGED',
      'notification.academyRatingDowngraded',
      expect.objectContaining({
        delta: 3,
        signedDelta: -3,
        ratingPoints: 147,
        previousRating: 3,
        rating: 2,
      }),
    );
  });

  it('sends academyRatingDecreased without downgrade and skips notice when clamped delta is 0', async () => {
    // 160 (★3) -> 157 (★3)
    const h1 = buildHarness({
      withCompletedMatch: false,
      rating: 3,
      ratingPoints: 160,
    });
    await h1.processor.process({ data: { season: 1, week: 1 } } as any);
    expect(h1.notifications.create).toHaveBeenCalledWith(
      'user-1',
      'ACADEMY_RATING_CHANGED',
      'notification.academyRatingDecreased',
      expect.objectContaining({
        delta: 3,
        signedDelta: -3,
        ratingPoints: 157,
        previousRating: 3,
        rating: 3,
      }),
    );

    // 0 (★1) - 3 clamped to 0 => deltaPoints === 0 => no notification
    const h2 = buildHarness({
      withCompletedMatch: false,
      rating: 1,
      ratingPoints: 0,
    });
    await h2.processor.process({ data: { season: 1, week: 1 } } as any);
    expect(h2.notifications.create).not.toHaveBeenCalled();
  });
});
