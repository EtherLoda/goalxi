import { buildTeamSeasonHistory, buildTeamTrophies } from './team.service';

describe('buildTeamSeasonHistory', () => {
  it('merges live and archived season results, deduplicating by season newest first', () => {
    const history = buildTeamSeasonHistory(
      [
        {
          season: 3,
          leagueId: 1,
          league: { name: 'Premier League', tier: 1 },
          finalPosition: 1,
          points: 72,
          wins: 23,
          draws: 3,
          losses: 4,
          goalsFor: 68,
          goalsAgainst: 22,
          promoted: false,
          relegated: false,
          createdAt: new Date('2026-08-01T10:00:00Z'),
        },
        {
          season: 2,
          leagueId: 2,
          league: { name: 'Division 2A', tier: 2 },
          finalPosition: 2,
          points: 65,
          wins: 20,
          draws: 5,
          losses: 5,
          goalsFor: 55,
          goalsAgainst: 25,
          promoted: true,
          relegated: false,
          createdAt: new Date('2026-05-01T10:00:00Z'),
        },
      ],
      [
        {
          season: 2,
          leagueId: 2,
          league: { name: 'Division 2A (archived)', tier: 2 },
          finalPosition: 2,
          points: 60,
          wins: 18,
          draws: 6,
          losses: 6,
          goalsFor: 50,
          goalsAgainst: 25,
          promoted: true,
          relegated: false,
          archivedAt: new Date('2026-05-02T00:00:00Z'),
        },
        {
          season: 1,
          leagueId: 10,
          league: { name: 'Division 3B', tier: 3 },
          finalPosition: 1,
          points: 78,
          wins: 25,
          draws: 3,
          losses: 2,
          goalsFor: 75,
          goalsAgainst: 18,
          promoted: true,
          relegated: false,
          archivedAt: new Date('2026-02-01T00:00:00Z'),
        },
      ],
    );

    expect(history.map((h) => h.season)).toEqual([3, 2, 1]);
    expect(history[0].recordedAt).toBe('2026-08-01T10:00:00.000Z');
    expect(history[1].leagueName).toBe('Division 2A');
    expect(history[1].points).toBe(65);
    expect(history[2].leagueTier).toBe(3);
    expect(history[2].recordedAt).toBe('2026-02-01T00:00:00.000Z');
  });
});

describe('buildTeamTrophies', () => {
  it('extracts league champions and cup champions/runners-up in display order', () => {
    const history = buildTeamSeasonHistory(
      [
        {
          season: 3,
          leagueId: 1,
          league: { name: 'Premier League', tier: 1 },
          finalPosition: 1,
          points: 72,
          wins: 23,
          draws: 3,
          losses: 4,
          goalsFor: 68,
          goalsAgainst: 22,
          promoted: false,
          relegated: false,
        },
        {
          season: 2,
          leagueId: 2,
          league: { name: 'Division 2A', tier: 2 },
          finalPosition: 3,
          points: 60,
          wins: 18,
          draws: 6,
          losses: 6,
          goalsFor: 50,
          goalsAgainst: 25,
          promoted: false,
          relegated: false,
        },
      ],
      [],
    );

    const trophies = buildTeamTrophies(history, [
      {
        cupId: 11,
        tier: 1,
        finalPosition: 2,
        cup: { season: 3, name: 'National Cup' },
      },
      {
        cupId: 10,
        tier: 2,
        finalPosition: 1,
        cup: { season: 2, name: 'National Cup' },
      },
      {
        cupId: 9,
        tier: 3,
        finalPosition: 4,
        cup: { season: 1, name: 'National Cup' },
      },
    ]);

    expect(trophies).toEqual([
      {
        id: 'league-s3',
        kind: 'league',
        season: 3,
        title: 'Premier League',
        tier: 1,
        placement: 'champion',
      },
      {
        id: 'cup-10',
        kind: 'cup',
        season: 2,
        title: 'National Cup',
        tier: 2,
        placement: 'champion',
      },
      {
        id: 'cup-11',
        kind: 'cup',
        season: 3,
        title: 'National Cup',
        tier: 1,
        placement: 'runner_up',
      },
    ]);
  });
});
