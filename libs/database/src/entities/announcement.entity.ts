import { AbstractEntity } from './abstract.entity';
import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/**
 * Announcement categories. `GENERAL` is the fallback for anything the
 * archive does not recognise, so an old row never breaks the list.
 */
export enum AnnouncementType {
  GENERAL = 'GENERAL',
  FEATURE = 'FEATURE',
  EVENT = 'EVENT',
  MAINTENANCE = 'MAINTENANCE',
}

/** Accent used by the card and the detail page. */
export type AnnouncementTone = 'primary' | 'tertiary' | 'error';

/**
 * A staff-authored product announcement (new features, events,
 * maintenance windows).
 *
 * `title` / `summary` / `content` hold the Chinese copy; the `*En`
 * columns hold the English one and may be null, in which case the API
 * serves the Chinese text (a readable fallback beats a blank page).
 * `content` is Markdown; the web renders it with react-markdown, so
 * nothing here is HTML.
 */
@Entity('announcement')
export class AnnouncementEntity extends AbstractEntity {
  @PrimaryGeneratedColumn('increment', {
    type: 'int',
    primaryKeyConstraintName: 'PK_announcement_id',
  })
  id!: number;

  /** URL segment: `/announcements/{slug}`. Unique once backfilled. */
  @Index('UQ_announcement_slug', { unique: true })
  @Column({ type: 'varchar', length: 120, nullable: true })
  slug?: string | null;

  @Column({ type: 'varchar', length: 255 })
  title!: string;

  /** One-line teaser for the list card; falls back to the body. */
  @Column({ type: 'varchar', length: 500, nullable: true })
  summary?: string | null;

  @Column({ type: 'text' })
  content!: string;

  @Column({ name: 'title_en', type: 'varchar', length: 255, nullable: true })
  titleEn?: string | null;

  @Column({ name: 'summary_en', type: 'varchar', length: 500, nullable: true })
  summaryEn?: string | null;

  @Column({ name: 'content_en', type: 'text', nullable: true })
  contentEn?: string | null;

  @Column({
    type: 'enum',
    enum: AnnouncementType,
    default: AnnouncementType.GENERAL,
  })
  type!: AnnouncementType;

  @Column({ type: 'varchar', length: 16, default: 'primary' })
  tone!: AnnouncementTone;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive!: boolean;

  /** Pinned entries sort above newer ones in the archive. */
  @Column({ name: 'is_pinned', type: 'boolean', default: false })
  isPinned!: boolean;

  /** Kept for ordering within a type; higher first. */
  @Column({ name: 'priority', type: 'int', default: 0 })
  priority!: number;

  /** When it becomes visible; null means "as soon as it is active". */
  @Column({ name: 'published_at', type: 'timestamptz', nullable: true })
  publishedAt?: Date | null;

  /** When it should disappear again (e.g. after a maintenance window). */
  @Column({ name: 'expires_at', type: 'timestamptz', nullable: true })
  expiresAt?: Date | null;
}
