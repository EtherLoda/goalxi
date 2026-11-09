"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { AppIcon } from "@/components/icons/AppIcon";
import { MailThreadRow } from "@/components/mail/MailThreadRow";
import { api, type MailThreadFilter, type MailThreadSummary } from "@/lib/api";

const PAGE_SIZE = 20;

type Tab = "all" | "direct" | "system";

const TABS: Tab[] = ["all", "direct", "system"];

export default function MailPage() {
  const t = useTranslations("mail");
  const params = useParams();
  const locale = (params?.locale as string) ?? "en";

  const [tab, setTab] = useState<Tab>("all");
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [items, setItems] = useState<MailThreadSummary[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [markingAll, setMarkingAll] = useState(false);
  const [error, setError] = useState(false);
  const [reloadToken, setReloadToken] = useState(0);

  const filter: MailThreadFilter = unreadOnly ? "unread" : tab;

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(false);
    api.mail
      .listThreads({ page: 1, limit: PAGE_SIZE, filter })
      .then((res) => {
        if (cancelled) return;
        setItems(res.items);
        setPage(res.meta.page);
        setTotalPages(res.meta.totalPages);
        setTotal(res.meta.total);
        setUnread(res.meta.unreadCount);
      })
      .catch(() => {
        if (!cancelled) setError(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [filter, reloadToken]);

  const loadMore = useCallback(async () => {
    if (loadingMore || page >= totalPages) return;
    setLoadingMore(true);
    try {
      const res = await api.mail.listThreads({
        page: page + 1,
        limit: PAGE_SIZE,
        filter,
      });
      setItems((prev) => [...prev, ...res.items]);
      setPage(res.meta.page);
      setTotalPages(res.meta.totalPages);
      setTotal(res.meta.total);
      setUnread(res.meta.unreadCount);
    } catch {
      setError(true);
    } finally {
      setLoadingMore(false);
    }
  }, [filter, loadingMore, page, totalPages]);

  const markAllRead = async () => {
    if (unread === 0 || markingAll) return;
    setMarkingAll(true);
    const previous = items;
    setItems((prev) => prev.map((item) => ({ ...item, unreadCount: 0 })));
    setUnread(0);
    window.dispatchEvent(new CustomEvent("goalxi:mail-read"));
    try {
      await api.mail.markAllRead();
    } catch {
      setItems(previous);
      setReloadToken((value) => value + 1);
    } finally {
      setMarkingAll(false);
    }
  };

  const emptyKey = unreadOnly
    ? "unread"
    : tab === "direct"
      ? "direct"
      : tab === "system"
        ? "system"
        : "all";

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-8">
      <div className="mb-5 flex items-end justify-between gap-3">
        <div>
          <h1 className="font-headline text-2xl font-black tracking-tight text-on-surface">
            {t("title")}
          </h1>
          <p className="mt-1 font-label text-[11px] uppercase tracking-widest text-on-surface-variant">
            {t("subtitle")}
          </p>
        </div>
        <button
          type="button"
          onClick={markAllRead}
          disabled={unread === 0 || markingAll}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-white/10 px-3 py-2 font-label text-[10px] font-black uppercase tracking-widest text-on-surface-variant transition hover:border-primary/30 hover:text-primary disabled:cursor-default disabled:opacity-40"
        >
          <AppIcon name="done_all" className="text-sm" />
          {t("markAllRead")}
        </button>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="flex rounded-lg border border-white/10 bg-surface-container-low/50 p-0.5">
          {TABS.map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => {
                setTab(value);
                setUnreadOnly(false);
              }}
              className={`rounded-md px-3 py-1.5 font-label text-[10px] font-black uppercase tracking-widest transition ${
                tab === value && !unreadOnly
                  ? "bg-primary/15 text-primary"
                  : "text-on-surface-variant hover:text-on-surface"
              }`}
            >
              {t(`tabs.${value}`)}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => setUnreadOnly((value) => !value)}
          aria-pressed={unreadOnly}
          className={`rounded-lg border px-3 py-1.5 font-label text-[10px] font-black uppercase tracking-widest transition ${
            unreadOnly
              ? "border-primary/40 bg-primary/10 text-primary"
              : "border-white/10 text-on-surface-variant hover:text-on-surface"
          }`}
        >
          {t("unreadOnly")}
          {unread > 0 ? ` · ${unread}` : ""}
        </button>
        <span className="ml-auto font-label text-[10px] uppercase tracking-widest text-on-surface-variant/60">
          {t("messageCount", { count: total })}
        </span>
      </div>

      <div className="overflow-hidden rounded-2xl border border-white/5 bg-surface-container-low/75 shadow-glass">
        {loading ? (
          <div className="space-y-2 p-4">
            {[0, 1, 2].map((row) => (
              <div key={row} className="flex animate-pulse gap-3 py-2">
                <div className="h-10 w-10 rounded-full bg-white/[0.06]" />
                <div className="flex-1 space-y-2 py-1">
                  <div className="h-3 w-40 rounded bg-white/[0.06]" />
                  <div className="h-3 w-64 rounded bg-white/[0.04]" />
                </div>
              </div>
            ))}
          </div>
        ) : error ? (
          <div className="flex flex-col items-center gap-3 px-6 py-14 text-center">
            <AppIcon name="wifi_off" className="text-4xl text-outline" />
            <p className="text-label text-on-surface-variant">
              {t("error.generic")}
            </p>
            <button
              type="button"
              onClick={() => setReloadToken((value) => value + 1)}
              className="rounded-lg border border-white/10 px-3 py-2 font-label text-[10px] font-black uppercase tracking-widest text-on-surface-variant transition hover:text-primary"
            >
              {t("error.retry")}
            </button>
          </div>
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-6 py-14 text-center">
            <AppIcon name="mail" className="text-4xl text-outline" />
            <p className="text-label text-on-surface-variant">
              {t(`empty.${emptyKey}`)}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-white/5">
            {items.map((thread) => (
              <MailThreadRow
                key={thread.id}
                thread={thread}
                locale={locale}
              />
            ))}
          </div>
        )}
      </div>

      {!loading && !error && page < totalPages && (
        <button
          type="button"
          onClick={loadMore}
          disabled={loadingMore}
          className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl border border-white/5 bg-surface-container-low/50 px-4 py-3 font-label text-[10px] font-black uppercase tracking-widest text-on-surface-variant transition hover:border-primary/30 hover:text-primary disabled:opacity-50"
        >
          {loadingMore ? t("loading") : t("loadMore")}
        </button>
      )}
    </div>
  );
}
