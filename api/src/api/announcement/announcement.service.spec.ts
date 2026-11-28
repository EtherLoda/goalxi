import { AnnouncementEntity, AnnouncementType } from '@goalxi/database';
import { NotFoundException } from '@nestjs/common';
import { Brackets } from 'typeorm';
import { AnnouncementService } from './announcement.service';

describe('AnnouncementService — findBySlug', () => {
  function build(row: Partial<AnnouncementEntity> | null) {
    const whereClauses: Array<{ sql: string; params?: Record<string, unknown> }> = [];
    const qb: Record<string, jest.Mock> = {
      where: jest.fn(() => qb),
      andWhere: jest.fn((arg: unknown, params?: Record<string, unknown>) => {
        if (typeof arg === 'string') {
          whereClauses.push({ sql: arg, params });
        } else if (arg instanceof Brackets) {
          const inner = {
            where: jest.fn((sql: string, p?: Record<string, unknown>) => {
              whereClauses.push({ sql, params: p });
              return inner;
            }),
            orWhere: jest.fn((sql: string, p?: Record<string, unknown>) => {
              whereClauses.push({ sql, params: p });
              return inner;
            }),
          };
          arg.whereFactory(inner as never);
        }
        return qb;
      }),
      getOne: jest.fn(async () => (row ? (row as AnnouncementEntity) : null)),
    };

    const announcementRepo = {
      createQueryBuilder: jest.fn(() => qb),
    };
    const readRepo = {
      find: jest.fn(async () => []),
    };

    return {
      service: new AnnouncementService(
        announcementRepo as never,
        readRepo as never,
      ),
      whereClauses,
    };
  }

  it('looks up by slug only for non-UUID segments', async () => {
    const { service, whereClauses } = build({
      id: '11111111-1111-4111-8111-111111111111',
      slug: 'season-1-kickoff',
      title: '赛季开幕',
      content: '正文',
      type: AnnouncementType.FEATURE,
      tone: 'primary',
      isPinned: false,
      publishedAt: new Date('2026-11-01T00:00:00Z'),
    });

    const view = await service.findBySlug('season-1-kickoff', 'user-1', 'zh');

    expect(view.slug).toBe('season-1-kickoff');
    expect(whereClauses).toEqual([
      { sql: 'a.slug = :slug', params: { slug: 'season-1-kickoff' } },
    ]);
  });

  it('falls back to id lookup when the URL segment is a UUID and slug is null', async () => {
    const id = '11111111-1111-4111-8111-111111111111';
    const { service, whereClauses } = build({
      id,
      slug: null,
      title: 'GoalXI 赛季 1 正式开幕',
      content: '欢迎来到 GoalXI!',
      type: AnnouncementType.FEATURE,
      tone: 'primary',
      isPinned: false,
      publishedAt: new Date('2026-11-01T00:00:00Z'),
    });

    const view = await service.findBySlug(id, 'user-1', 'zh');

    expect(view.id).toBe(id);
    expect(view.slug).toBeNull();
    expect(whereClauses).toEqual([
      { sql: 'a.slug = :slug', params: { slug: id } },
      { sql: 'a.id = :id', params: { id } },
    ]);
  });

  it('throws NotFoundException when no matching announcement is visible', async () => {
    const { service } = build(null);

    await expect(
      service.findBySlug('missing-slug', 'user-1', 'zh'),
    ).rejects.toThrow(NotFoundException);
  });
});
