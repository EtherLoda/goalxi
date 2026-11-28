import {
  AnnouncementEntity,
  AnnouncementReadEntity,
  AnnouncementType,
} from '@goalxi/database';
import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, In, Repository } from 'typeorm';
import {
  AnnouncementLocale,
  UpsertAnnouncementReqDto,
} from './dto/announcement.dto';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface AnnouncementView {
  id: string;
  slug: string | null;
  type: AnnouncementType;
  tone: string;
  isPinned: boolean;
  publishedAt: Date | null;
  title: string;
  summary: string | null;
  content: string;
  /** `en` copy missing → false, so the UI can nudge the author. */
  translated: boolean;
  isRead: boolean;
}

export interface AnnouncementListResult {
  items: AnnouncementView[];
  total: number;
  unreadCount: number;
}

/**
 * Staff announcements: the product's "what changed" channel.
 *
 * Reading rules (shared by every public method):
 * - only `is_active` rows,
 * - `published_at` in the past (null = publish immediately),
 * - not expired,
 * - pinned first, then newest.
 *
 * Localisation is a fallback chain, not a filter: when the English copy
 * is missing we serve the Chinese one and flag `translated: false` so
 * the archive can mark it. A blank card would be worse than a mixed
 * language one.
 */
@Injectable()
export class AnnouncementService {
  private readonly logger = new Logger(AnnouncementService.name);

  constructor(
    @InjectRepository(AnnouncementEntity)
    private readonly announcementRepo: Repository<AnnouncementEntity>,
    @InjectRepository(AnnouncementReadEntity)
    private readonly readRepo: Repository<AnnouncementReadEntity>,
  ) {}

  async list(
    userId: string | null,
    options: {
      page?: number;
      limit?: number;
      type?: AnnouncementType;
      locale?: AnnouncementLocale;
    } = {},
  ): Promise<AnnouncementListResult> {
    const page = options.page ?? 1;
    const limit = options.limit ?? 10;
    const locale: AnnouncementLocale = options.locale ?? 'zh';

    const qb = this.visibleQuery();
    if (options.type) {
      qb.andWhere('a.type = :type', { type: options.type });
    }

    const total = await qb.getCount();

    const rows = await qb
      .orderBy('a.is_pinned', 'DESC')
      .addOrderBy('a.published_at', 'DESC', 'NULLS LAST')
      .addOrderBy('a.priority', 'DESC')
      .addOrderBy('a.createdAt', 'DESC')
      .skip((page - 1) * limit)
      .take(limit)
      .getMany();

    const readIds = await this.readIds(userId, rows.map((r) => r.id));
    const unreadCount = await this.unreadCount(userId);

    return {
      items: rows.map((row) => this.toView(row, locale, readIds.has(row.id))),
      total,
      unreadCount,
    };
  }

  async findBySlug(
    slug: string,
    userId: string | null,
    locale: AnnouncementLocale = 'zh',
  ): Promise<AnnouncementView> {
    const qb = this.visibleQuery();
    if (UUID_RE.test(slug)) {
      qb.andWhere(
        new Brackets((inner) => {
          inner
            .where('a.slug = :slug', { slug })
            .orWhere('a.id = :id', { id: slug });
        }),
      );
    } else {
      qb.andWhere('a.slug = :slug', { slug });
    }
    const row = await qb.getOne();

    if (!row) {
      throw new NotFoundException('Announcement not found');
    }

    const readIds = await this.readIds(userId, [row.id]);
    return this.toView(row, locale, readIds.has(row.id));
  }

  async unreadCount(userId: string | null): Promise<number> {
    if (!userId) {
      return this.visibleQuery().getCount();
    }

    const total = await this.visibleQuery().getCount();
    const read = await this.readRepo
      .createQueryBuilder('r')
      .innerJoin('announcement', 'a', 'a.id = r.announcement_id')
      .where('r.user_id = :userId', { userId })
      .andWhere(this.visibleWhere('a'))
      .getCount();

    return Math.max(0, total - read);
  }

  /** Idempotent: marking an already-read announcement is a no-op. */
  async markRead(userId: string, announcementId: string): Promise<void> {
    const exists = await this.announcementRepo.findOne({
      where: { id: announcementId },
    });
    if (!exists) {
      throw new NotFoundException('Announcement not found');
    }

    await this.readRepo
      .createQueryBuilder()
      .insert()
      .into(AnnouncementReadEntity)
      .values({ userId, announcementId })
      .orIgnore()
      .execute();
  }

  async markAllRead(userId: string): Promise<{ markedRead: number }> {
    const rows = await this.visibleQuery().select('a.id', 'id').getRawMany<{
      id: string;
    }>();
    if (rows.length === 0) {
      return { markedRead: 0 };
    }

    const readRows = await this.readRepo.find({
      where: { userId, announcementId: In(rows.map((r) => r.id)) },
      select: { announcementId: true },
    });
    const already = new Set(readRows.map((r) => r.announcementId));
    const missing = rows.filter((r) => !already.has(r.id));
    if (missing.length === 0) {
      return { markedRead: 0 };
    }

    await this.readRepo
      .createQueryBuilder()
      .insert()
      .into(AnnouncementReadEntity)
      .values(missing.map((r) => ({ userId, announcementId: r.id })))
      .orIgnore()
      .execute();

    return { markedRead: missing.length };
  }

  async create(dto: UpsertAnnouncementReqDto): Promise<AnnouncementEntity> {
    const slug = await this.resolveSlug(dto.slug, dto.zh.title);
    const entity = this.announcementRepo.create({
      slug,
      title: dto.zh.title,
      summary: dto.zh.summary ?? null,
      content: dto.zh.content,
      titleEn: dto.en?.title ?? null,
      summaryEn: dto.en?.summary ?? null,
      contentEn: dto.en?.content ?? null,
      type: dto.type,
      tone: dto.tone ?? 'primary',
      isPinned: dto.isPinned ?? false,
      isActive: dto.isActive ?? true,
      priority: dto.priority ?? 0,
      publishedAt: dto.publishedAt ? new Date(dto.publishedAt) : new Date(),
      expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : null,
    });

    const saved = await this.announcementRepo.save(entity);
    this.logger.log(`announcement created: ${saved.slug}`);
    return saved;
  }

  async update(
    id: string,
    dto: UpsertAnnouncementReqDto,
  ): Promise<AnnouncementEntity> {
    const existing = await this.announcementRepo.findOne({ where: { id } });
    if (!existing) {
      throw new NotFoundException('Announcement not found');
    }

    if (dto.slug && dto.slug !== existing.slug) {
      existing.slug = await this.resolveSlug(dto.slug, dto.zh.title, id);
    }

    existing.title = dto.zh.title;
    existing.summary = dto.zh.summary ?? null;
    existing.content = dto.zh.content;
    existing.titleEn = dto.en?.title ?? null;
    existing.summaryEn = dto.en?.summary ?? null;
    existing.contentEn = dto.en?.content ?? null;
    existing.type = dto.type;
    existing.tone = dto.tone ?? existing.tone;
    existing.isPinned = dto.isPinned ?? existing.isPinned;
    existing.isActive = dto.isActive ?? existing.isActive;
    existing.priority = dto.priority ?? existing.priority;
    if (dto.publishedAt) {
      existing.publishedAt = new Date(dto.publishedAt);
    }
    existing.expiresAt = dto.expiresAt ? new Date(dto.expiresAt) : null;

    return this.announcementRepo.save(existing);
  }

  async remove(id: string): Promise<void> {
    const result = await this.announcementRepo.delete({ id });
    if (!result.affected) {
      throw new NotFoundException('Announcement not found');
    }
  }

  // ---------------------------------------------------------------- helpers

  private visibleQuery() {
    return this.announcementRepo
      .createQueryBuilder('a')
      .where(this.visibleWhere('a'));
  }

  /**
   * The one place that decides what "visible" means. `published_at` and
   * `expires_at` are optional columns, so both comparisons allow null.
   */
  private visibleWhere(alias: string): Brackets {
    return new Brackets((qb) => {
      qb.where(`${alias}.is_active = true`)
        .andWhere(
          new Brackets((inner) => {
            inner
              .where(`${alias}.published_at IS NULL`)
              .orWhere(`${alias}.published_at <= NOW()`);
          }),
        )
        .andWhere(
          new Brackets((inner) => {
            inner
              .where(`${alias}.expires_at IS NULL`)
              .orWhere(`${alias}.expires_at > NOW()`);
          }),
        );
    });
  }

  private async readIds(
    userId: string | null,
    announcementIds: string[],
  ): Promise<Set<string>> {
    if (!userId || announcementIds.length === 0) {
      return new Set();
    }

    const rows = await this.readRepo.find({
      where: { userId, announcementId: In(announcementIds) },
      select: { announcementId: true },
    });
    return new Set(rows.map((r) => r.announcementId));
  }

  private toView(
    row: AnnouncementEntity,
    locale: AnnouncementLocale,
    isRead: boolean,
  ): AnnouncementView {
    const useEn = locale === 'en' && Boolean(row.titleEn);
    const content = (useEn && row.contentEn) || row.content;

    return {
      id: row.id,
      slug: row.slug ?? null,
      type: row.type,
      tone: row.tone ?? 'primary',
      isPinned: Boolean(row.isPinned),
      publishedAt: row.publishedAt ?? row.createdAt ?? null,
      title: (useEn && row.titleEn) || row.title,
      summary:
        (useEn && row.summaryEn) ||
        row.summary ||
        this.firstParagraph(content),
      content,
      // `translated` describes the *served* copy: a zh reader always gets
      // the authored text, so only an `en` request can fall back.
      translated: locale !== 'en' || useEn,
      isRead,
    };
  }

  private firstParagraph(markdown: string): string {
    const block =
      markdown
        .split(/\n{2,}/)
        .map((part) => part.trim())
        .find((part) => part.length > 0 && !part.startsWith('```')) ?? '';

    const plain = block
      // Drop block markers (heading, quote, list bullet) but keep the
      // text after them — and keep hyphens inside dates like 2026-10-20.
      .replace(/^\s*(#{1,6}|>|[-*+])\s+/gm, '')
      .replace(/[*_`]/g, '')
      .replace(/\s+/g, ' ')
      .trim();

    return plain.length > 180 ? `${plain.slice(0, 177)}…` : plain;
  }

  private async resolveSlug(
    requested: string | undefined,
    title: string,
    ignoreId?: string,
  ): Promise<string> {
    const base = requested?.trim() || this.slugify(title);
    if (!base) {
      throw new BadRequestException('A slug is required');
    }

    let candidate = base;
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const clash = await this.announcementRepo.findOne({
        where: { slug: candidate },
      });
      if (!clash || clash.id === ignoreId) {
        return candidate;
      }
      candidate = `${base}-${attempt + 2}`;
    }

    throw new BadRequestException('Could not derive a unique slug');
  }

  /**
   * Chinese titles cannot be transliterated without a dictionary, so the
   * fallback keeps CJK out of the URL and leaves a timestamped segment
   * instead: readable enough, and the author can pass `slug` explicitly.
   */
  private slugify(title: string): string {
    const ascii = title
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, '')
      .trim()
      .replace(/\s+/g, '-');
    if (ascii) {
      return ascii.slice(0, 100);
    }
    return `announcement-${Date.now().toString(36)}`;
  }
}
