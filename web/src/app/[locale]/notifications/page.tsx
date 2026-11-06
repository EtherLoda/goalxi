"use client";

import { AppIcon } from "@/components/icons/AppIcon";
import { NotificationRow } from "@/components/notifications/NotificationRow";
import { api, type Notification } from "@/lib/api";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

const PAGE_SIZE = 20;

/**
 * Full notification feed. The dashboard panel shows the newest five and links
 * here, so "16 days ago" rows stay reachable without walling up the dashboard.
 */
export default function NotificationsPage() {
  const tn = useTranslations("notification");
  const params = useParams();
  const locale = (params?.locale as string) ?? "en";

  const [items, setItems] = useState<Notification[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [unread, setUnread] = useState(0);
  const [markingAll, setMarkingAll] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);

  const load = useCallback(async (nextPage: number) => {
    const res = await api.notifications.getNotifications(nextPage, PAGE_SIZE);
    setItems((prev) =>
      nextPage === 1 ? res.items : [...prev, ...res.items],
    );
    setPage(res.meta.page);
    setTotalPages(res.meta.totalPages);
    setTotal(res.meta.total);
    setUnread(res.meta.unreadCount);
  }, []);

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
    if (unread === 0 || markingAll) return;
    setMarkingAll(true);
    const now = Date.now();
    // Optimistic: dim every row at once, then tell the header badge.
    setItems((prev) =>
      prev.map((n) => (n.readAt ? n : { ...n, readAt: now })),
    );
    setUnread(0);
    window.dispatchEvent(new CustomEvent("goalxi:notification-read"));
    try {
      await api.notifications.markAllRead();
    } catch {
      await load(1).catch(() => undefined);
    } finally {
      setMarkingAll(false);
    }
  };

  const handleRowRead = (id: string) => {
    setItems((prev) =>
      prev.map((n) => (n.id === id && !n.readAt ? { ...n, readAt: Date.now() } : n)),
    );
    setUnread((prev) => Math.max(0, prev - 1));
  };

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-8">
      <div className="mb-6 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Link
            href={`/${locale}/dashboard`}
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/5 bg-surface-container-low/60 text-on-surface-variant transition hover:text-primary"
            aria-label={tn("back")}
          >
            <AppIcon name="arrow_back" className="text-sm" />
          </Link>
          <div>
            <h1 className="font-headline text-xl font-black text-on-surface">
              {tn("title")}
            </h1>
            <p className="font-label text-[11px] uppercase tracking-widest text-on-surface-variant">
              {tn("updatesCount", { count: total })}
              {unread > 0 && ` · ${tn("unreadCount", { count: unread })}`}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={markAllRead}
          disabled={unread === 0 || markingAll}
          className="flex items-center gap-2 rounded-lg border border-white/5 bg-surface-container-low/60 px-3 py-2 font-label text-[11px] font-black uppercase tracking-widest text-on-surface-variant transition hover:border-primary/30 hover:text-primary disabled:cursor-default disabled:opacity-40"
        >
          <AppIcon name="done_all" className="text-sm" />
          {tn("markAllRead")}
        </button>
      </div>

      <div className="overflow-hidden rounded-2xl border border-white/5 bg-surface-container-low/75 shadow-glass divide-y divide-white/5">
        {loading ? (
          <div className="p-10 text-center">
            <p className="animate-pulse font-label text-xs uppercase tracking-widest text-on-surface-variant">
              {tn("loading")}
            </p>
          </div>
        ) : items.length === 0 ? (
          <div className="p-10 text-center">
            <AppIcon
              name="check_circle"
              className="mb-2 block text-4xl text-on-surface-variant/30"
            />
            <p className="font-body text-sm text-on-surface-variant">
              {tn("empty")}
            </p>
          </div>
        ) : (
          items.map((notification) => (
            <NotificationRow
              key={notification.id}
              notification={notification}
              onRead={handleRowRead}
            />
          ))
        )}
      </div>

      {!loading && page < totalPages && (
        <button
          type="button"
          onClick={loadMore}
          disabled={loadingMore}
          className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl border border-white/5 bg-surface-container-low/50 px-4 py-3 font-label text-[11px] font-black uppercase tracking-widest text-on-surface-variant transition hover:border-primary/30 hover:text-primary disabled:opacity-50"
        >
          {loadingMore ? tn("loading") : tn("loadMore")}
        </button>
      )}
    </div>
  );
}
