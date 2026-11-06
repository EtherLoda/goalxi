"use client";

import { AnnouncementMarkdown } from "@/components/announcements/AnnouncementMarkdown";
import { AppIcon } from "@/components/icons/AppIcon";
import { api, type Announcement } from "@/lib/api";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";

/**
 * One announcement. Opening it marks it read for this account — the unread
 * dot is a "you haven't seen this yet" hint, not a mailbox to manage.
 */
export default function AnnouncementDetailPage() {
  const t = useTranslations("announcements");
  const params = useParams();
  const locale = (params?.locale as string) ?? "en";
  const slug = params?.slug as string;

  // Keyed on the slug so navigating between two announcements shows the
  // skeleton again without a setState() call inside the effect body.
  const [loaded, setLoaded] = useState<{
    slug: string;
    item: Announcement | null;
    failed: boolean;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    api.announcements
      .getBySlug(slug, locale)
      .then((res) => {
        if (cancelled) return;
        setLoaded({ slug, item: res, failed: false });
        if (!res.isRead) {
          api.announcements.markRead(res.id).catch(() => undefined);
        }
      })
      .catch(() => {
        if (!cancelled) setLoaded({ slug, item: null, failed: true });
      });
    return () => {
      cancelled = true;
    };
  }, [slug, locale]);

  const loading = loaded?.slug !== slug;
  const item = loading ? null : loaded.item;
  const failed = !loading && loaded.failed;

  if (loading) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-8">
        <div className="h-64 animate-pulse rounded-2xl bg-surface-container-low/60" />
      </div>
    );
  }

  if (failed || !item) {
    return (
      <div className="mx-auto max-w-3xl space-y-4 px-4 py-16 text-center">
        <AppIcon
          name="newsmode"
          className="mx-auto block text-4xl text-on-surface-variant/30"
        />
        <p className="font-body text-sm text-on-surface-variant">
          {t("notFound")}
        </p>
        <Link
          href={`/${locale}/announcements`}
          className="inline-flex items-center gap-1.5 rounded-xl border border-white/5 px-4 py-2 font-label text-[10px] font-black uppercase tracking-widest text-primary"
        >
          <AppIcon name="arrow_back" className="text-sm" />
          {t("back")}
        </Link>
      </div>
    );
  }

  const typeLabel = item.type.toLowerCase();

  return (
    <article className="mx-auto max-w-3xl px-4 py-8">
      <Link
        href={`/${locale}/announcements`}
        className="mb-6 inline-flex items-center gap-1.5 font-label text-[10px] font-black uppercase tracking-widest text-on-surface-variant transition hover:text-primary"
      >
        <AppIcon name="arrow_back" className="text-sm" />
        {t("back")}
      </Link>

      <div className="rounded-2xl border border-white/5 bg-surface-container-low/75 p-6 shadow-glass sm:p-8">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <span className="font-label text-[9px] font-black uppercase tracking-[0.3em] text-primary">
            {t(`types.${typeLabel}`)}
          </span>
          {item.isPinned && (
            <span className="font-label text-[9px] font-black uppercase tracking-widest text-on-surface-variant/60">
              · {t("pinned")}
            </span>
          )}
          <span className="ml-auto font-label text-[10px] font-black uppercase tracking-widest text-on-surface-variant/50">
            {item.publishedAt
              ? new Date(item.publishedAt).toLocaleDateString(locale, {
                  year: "numeric",
                  month: "long",
                  day: "numeric",
                })
              : ""}
          </span>
        </div>

        <h1 className="font-headline text-2xl font-black leading-tight text-on-surface sm:text-3xl">
          {item.title}
        </h1>

        {!item.translated && (
          <p className="mt-3 rounded-lg border border-white/5 bg-white/[0.02] px-3 py-2 font-label text-[10px] uppercase tracking-widest text-on-surface-variant/70">
            {t("notTranslated")}
          </p>
        )}

        <div className="mt-6 border-t border-white/5 pt-6">
          <AnnouncementMarkdown content={item.content} />
        </div>
      </div>
    </article>
  );
}
