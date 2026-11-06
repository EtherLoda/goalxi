"use client";

import { AnnouncementCard } from "@/components/announcements/AnnouncementCard";
import { AppIcon } from "@/components/icons/AppIcon";
import { api, type Announcement } from "@/lib/api";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

const PAGE_SIZE = 10;

/**
 * Staff announcement archive. The dashboard shows the three newest cards and
 * links here; this page keeps the full history readable after those rotate
 * out, with a per-account unread count.
 */
export default function AnnouncementsPage() {
  const t = useTranslations("announcements");
  const params = useParams();
  const locale = (params?.locale as string) ?? "en";

  const [items, setItems] = useState<Announcement[]>([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [markingAll, setMarkingAll] = useState(false);

  const load = useCallback(
    async (nextPage: number) => {
      const res = await api.announcements.list(locale, nextPage, PAGE_SIZE);
      setItems((prev) =>
        nextPage === 1 ? res.items : [...prev, ...res.items],
      );
      setPage(nextPage);
      setTotal(res.total);
      setUnread(res.unreadCount);
    },
    [locale],
  );

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    load(1)
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [load]);

  const loadMore = async () => {
    setLoadingMore(true);
    try {
      await load(page + 1);
    } finally {
      setLoadingMore(false);
    }
  };

  const markAllRead = async () => {
    if (unread === 0) return;
    setMarkingAll(true);
    setUnread(0);
    setItems((prev) => prev.map((a) => ({ ...a, isRead: true })));
    try {
      await api.announcements.markAllRead();
    } catch {
      await load(1).catch(() => undefined);
    } finally {
      setMarkingAll(false);
    }
  };

  const hasMore = items.length < total;

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-8">
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Link
              href={`/${locale}/dashboard`}
              aria-label={t("back")}
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/5 text-on-surface-variant transition hover:border-primary/30 hover:text-primary"
            >
              <AppIcon name="arrow_back" className="text-base" />
            </Link>
            <h1 className="font-headline text-2xl font-black text-on-surface">
              {t("title")}
            </h1>
          </div>
          <p className="mt-2 pl-11 font-label text-[10px] font-black uppercase tracking-widest text-on-surface-variant">
            {t("totalCount", { count: total })}
            {unread > 0 ? ` · ${t("unreadCount", { count: unread })}` : ""}
          </p>
        </div>

        <button
          type="button"
          onClick={markAllRead}
          disabled={unread === 0 || markingAll}
          className="flex items-center gap-1.5 rounded-xl border border-white/5 px-3 py-2 font-label text-[10px] font-black uppercase tracking-widest text-on-surface-variant transition enabled:hover:border-primary/30 enabled:hover:text-primary disabled:opacity-40"
        >
          <AppIcon name="done_all" className="text-sm" />
          {t("markAllRead")}
        </button>
      </div>

      {loading ? (
        <div className="space-y-3">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="h-32 animate-pulse rounded-2xl bg-surface-container-low/60"
            />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-white/5 bg-surface-container-low/75 p-10 text-center">
          <AppIcon
            name="newsmode"
            className="mb-2 block text-4xl text-on-surface-variant/30"
          />
          <p className="font-body text-sm text-on-surface-variant">
            {t("empty")}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((item) => (
            <AnnouncementCard
              key={item.id}
              announcement={item}
              locale={locale}
            />
          ))}
        </div>
      )}

      {hasMore && (
        <button
          type="button"
          onClick={loadMore}
          disabled={loadingMore}
          className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-white/5 py-3 font-label text-[11px] font-black uppercase tracking-widest text-on-surface-variant transition enabled:hover:border-primary/30 enabled:hover:text-primary disabled:opacity-40"
        >
          {loadingMore ? t("loading") : t("loadMore")}
          <AppIcon name="expand_more" className="text-base" />
        </button>
      )}
    </div>
  );
}
