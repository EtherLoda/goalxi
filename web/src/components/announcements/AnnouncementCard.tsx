"use client";

import { AppIcon } from "@/components/icons/AppIcon";
import type { Announcement, AnnouncementTone, AnnouncementType } from "@/lib/api";
import Link from "next/link";
import { useTranslations } from "next-intl";

const TONE_STYLES: Record<
  AnnouncementTone,
  { rail: string; label: string; wash: string }
> = {
  primary: {
    rail: "border-primary",
    label: "text-primary",
    wash: "bg-primary/5",
  },
  tertiary: {
    rail: "border-tertiary",
    label: "text-tertiary",
    wash: "bg-tertiary/5",
  },
  error: {
    rail: "border-error",
    label: "text-error",
    wash: "bg-error/5",
  },
};

/** How each category is labelled in the UI, keyed for i18n. */
const TYPE_LABEL: Record<AnnouncementType, string> = {
  GENERAL: "general",
  FEATURE: "feature",
  EVENT: "event",
  MAINTENANCE: "maintenance",
};

export function AnnouncementCard({
  announcement,
  locale,
  compact = false,
}: {
  announcement: Announcement;
  locale: string;
  /** Dashboard cards drop the summary to a single line. */
  compact?: boolean;
}) {
  const t = useTranslations("announcements");
  const tone = TONE_STYLES[announcement.tone] ?? TONE_STYLES.primary;
  const detailKey = announcement.slug || announcement.id;
  const href = detailKey
    ? `/${locale}/announcements/${encodeURIComponent(detailKey)}`
    : null;

  const body = (
    <div
      className={`relative overflow-hidden rounded-2xl border border-white/5 ${tone.wash} shadow-glass transition ${
        href ? "group-hover:border-primary/30" : ""
      } ${compact ? "p-5" : "p-6"} border-l-4 ${tone.rail}`}
    >
      <div className="mb-2 flex items-center gap-2">
        <span
          className={`font-label text-[9px] font-black uppercase tracking-[0.3em] ${tone.label}`}
        >
          {t(`types.${TYPE_LABEL[announcement.type] ?? "general"}`)}
        </span>
        {announcement.isPinned && (
          <span className="font-label text-[9px] font-black uppercase tracking-widest text-on-surface-variant/60">
            · {t("pinned")}
          </span>
        )}
        {!announcement.isRead && (
          <span
            aria-label={t("unread")}
            className="ml-auto h-1.5 w-1.5 rounded-full bg-primary"
          />
        )}
      </div>

      <h4 className="mb-1 font-headline text-base font-bold text-on-surface">
        {announcement.title}
      </h4>

      {announcement.summary && (
        <p
          className={`text-xs leading-relaxed text-on-surface-variant ${
            compact ? "line-clamp-2" : ""
          }`}
        >
          {announcement.summary}
        </p>
      )}

      <div className="mt-4 flex items-center justify-between">
        <span className="font-label text-[9px] font-black uppercase tracking-widest text-on-surface-variant/50">
          {formatDate(announcement.publishedAt, locale)}
        </span>
        {href && (
          <span className="flex items-center gap-1 font-label text-[9px] font-black uppercase tracking-widest text-primary">
            {t("readMore")}
            <AppIcon name="chevron_right" className="text-xs" />
          </span>
        )}
      </div>
    </div>
  );

  if (!href) return body;

  return (
    <Link href={href} className="group block">
      {body}
    </Link>
  );
}

/** `2026-10-19T12:16:56Z` → `10月19日` (zh) / `Oct 19` (en). */
function formatDate(iso: string | null, locale: string): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString(locale, { month: "short", day: "numeric" });
}
