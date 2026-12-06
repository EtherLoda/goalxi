import { LeagueEntity, PlayerEntity, TeamEntity } from '@goalxi/database';
import { Repository } from 'typeorm';
import { SearchService } from './search.service';

interface QueryBuilderStub {
  where: jest.Mock;
  andWhere: jest.Mock;
  orderBy: jest.Mock;
  addOrderBy: jest.Mock;
  take: jest.Mock;
  getMany: jest.Mock;
}

function makeQueryBuilder(rows: TeamEntity[]): QueryBuilderStub {
  const qb: QueryBuilderStub = {
    where: jest.fn(),
    andWhere: jest.fn(),
    orderBy: jest.fn(),
    addOrderBy: jest.fn(),
    take: jest.fn(),
    getMany: jest.fn().mockResolvedValue(rows),
  };
  qb.where.mockReturnValue(qb);
  qb.andWhere.mockReturnValue(qb);
  qb.orderBy.mockReturnValue(qb);
  qb.addOrderBy.mockReturnValue(qb);
  qb.take.mockReturnValue(qb);
  return qb;
}

function makeTeam(overrides: Partial<TeamEntity>): TeamEntity {
  return {
    id: 1,
    name: 'Test FC',
    shortCode: 'K7M2P',
    leagueId: 10,
    logoUrl: '',
    ...overrides,
  } as TeamEntity;
}

describe('SearchService.searchTeams', () => {
  const createService = (teamRepo: Partial<Repository<TeamEntity>>) =>
    new SearchService(
      teamRepo as Repository<TeamEntity>,
      {} as Repository<PlayerEntity>,
      {} as Repository<LeagueEntity>,
    );

  it('finds a team by exact 5-char short code case-insensitively and ranks it first', async () => {
    const exactTeam = makeTeam({
      id: 42,
      name: 'Dragon United',
      shortCode: 'K7M2P',
      leagueId: 3,
      logoUrl: '/crest.webp',
    });
    const nameTeam = makeTeam({
      id: 99,
      name: 'K7M2P Academy',
      shortCode: 'W8N4Q',
      leagueId: 4,
    });
    const nameQb = makeQueryBuilder([nameTeam]);

    const findOne = jest.fn().mockResolvedValue(exactTeam);
    const createQueryBuilder = jest.fn().mockReturnValue(nameQb);
    const service = createService({ findOne, createQueryBuilder });

    const res = await service.searchTeams({ q: ' k7m2p ', limit: 10 });

    expect(findOne).toHaveBeenCalledWith({
      where: { shortCode: 'K7M2P' },
    });
    expect(nameQb.where).toHaveBeenCalledWith(
      'LOWER(team.name) LIKE LOWER(:q)',
      { q: '%k7m2p%' },
    );
    expect(nameQb.andWhere).toHaveBeenCalledWith(
      'team.id NOT IN (:...seenIds)',
      { seenIds: [42] },
    );
    expect(nameQb.take).toHaveBeenCalledWith(9);
    expect(res).toEqual([
      {
        id: 42,
        name: 'Dragon United',
        shortCode: 'K7M2P',
        leagueId: 3,
        logoUrl: '/crest.webp',
      },
      {
        id: 99,
        name: 'K7M2P Academy',
        shortCode: 'W8N4Q',
        leagueId: 4,
        logoUrl: '',
      },
    ]);
  });

  it('matches teams by partial short code prefix after name matches', async () => {
    const nameTeam = makeTeam({
      id: 1,
      name: 'K7M FC',
      shortCode: 'ZZZ99',
    });
    const codeTeam = makeTeam({
      id: 2,
      name: 'Phoenix Club',
      shortCode: 'K7M2P',
    });
    const nameQb = makeQueryBuilder([nameTeam]);
    const codeQb = makeQueryBuilder([codeTeam]);

    const findOne = jest.fn();
    const createQueryBuilder = jest
      .fn()
      .mockReturnValueOnce(nameQb)
      .mockReturnValueOnce(codeQb);
    const service = createService({ findOne, createQueryBuilder });

    const res = await service.searchTeams({ q: 'k7m', limit: 5 });

    expect(findOne).not.toHaveBeenCalled();
    expect(codeQb.where).toHaveBeenCalledWith(
      'UPPER(team.shortCode) LIKE :codePrefix',
      { codePrefix: 'K7M%' },
    );
    expect(codeQb.andWhere).toHaveBeenCalledWith(
      'team.id NOT IN (:...seenIds)',
      { seenIds: [1] },
    );
    expect(codeQb.take).toHaveBeenCalledWith(4);
    expect(res.map((t) => t.id)).toEqual([1, 2]);
    expect(res[1].shortCode).toBe('K7M2P');
  });

  it('skips short code prefix query when name matches already fill limit', async () => {
    const nameTeams = [
      makeTeam({ id: 1, name: 'FC Alpha', shortCode: 'A2B3C' }),
      makeTeam({ id: 2, name: 'FC Beta', shortCode: 'D4E5F' }),
    ];
    const nameQb = makeQueryBuilder(nameTeams);

    const findOne = jest.fn();
    const createQueryBuilder = jest.fn().mockReturnValue(nameQb);
    const service = createService({ findOne, createQueryBuilder });

    const res = await service.searchTeams({ q: 'FC', limit: 2 });

    expect(findOne).not.toHaveBeenCalled();
    expect(createQueryBuilder).toHaveBeenCalledTimes(1);
    expect(res.map((t) => t.id)).toEqual([1, 2]);
  });

  it('skips short code lookups for non-code queries like Chinese or long names', async () => {
    const nameTeam = makeTeam({
      id: 7,
      name: '星辰联队 FC',
      shortCode: 'R9T2V',
    });
    const nameQb = makeQueryBuilder([nameTeam]);

    const findOne = jest.fn();
    const createQueryBuilder = jest.fn().mockReturnValue(nameQb);
    const service = createService({ findOne, createQueryBuilder });

    const res = await service.searchTeams({ q: '星辰联队' });

    expect(findOne).not.toHaveBeenCalled();
    expect(createQueryBuilder).toHaveBeenCalledTimes(1);
    expect(res).toHaveLength(1);
    expect(res[0].shortCode).toBe('R9T2V');
  });

  it('applies leagueId filter to both exact short code and query builders', async () => {
    const exactTeam = makeTeam({
      id: 12,
      name: 'Harbor FC',
      shortCode: 'H4B2R',
      leagueId: 8,
    });
    const nameQb = makeQueryBuilder([]);

    const findOne = jest.fn().mockResolvedValue(exactTeam);
    const createQueryBuilder = jest.fn().mockReturnValue(nameQb);
    const service = createService({ findOne, createQueryBuilder });

    const res = await service.searchTeams({
      q: 'H4B2R',
      leagueId: 8,
      limit: 10,
    });

    expect(findOne).toHaveBeenCalledWith({
      where: { shortCode: 'H4B2R', leagueId: 8 },
    });
    expect(nameQb.andWhere).toHaveBeenCalledWith('team.leagueId = :leagueId', {
      leagueId: 8,
    });
    expect(res).toHaveLength(1);
    expect(res[0].id).toBe(12);
  });

  it('returns empty array when trimmed query is shorter than 2 chars', async () => {
    const findOne = jest.fn();
    const createQueryBuilder = jest.fn();
    const service = createService({ findOne, createQueryBuilder });

    const res = await service.searchTeams({ q: ' a ' });

    expect(res).toEqual([]);
    expect(findOne).not.toHaveBeenCalled();
    expect(createQueryBuilder).not.toHaveBeenCalled();
  });
});
