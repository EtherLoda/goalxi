"use client";

import clsx from "clsx";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { Suspense, useCallback, useEffect, useState } from "react";
import { AppIcon } from "@/components/icons/AppIcon";
import { TeamCrest } from "@/components/match/TeamCrest";
import { GlassPanel } from "@/components/ui/GlassPanel";
import { UserAvatar } from "@/components/user/UserAvatar";
import { useAuth } from "@/contexts/AuthContext";
import {
  api,
  type FriendItem,
  type FriendRequestItem,
} from "@/lib/api";
import { clubHref } from "@/lib/team-view";
import { useGameStore } from "@/stores/gameStore";

type FriendsTab = "friends" | "requests";

function formatShortDate(iso: string, locale: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat(locale === "zh" ? "zh-CN" : "en-GB", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function FriendsPageContent() {
  const t = useTranslations("friends");
  const tCommon = useTranslations("common");
  const tAuth = useTranslations("auth");
  const locale = useLocale();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, isLoading: authLoading } = useAuth();
  const setViewTeam = useGameStore((s) => s.setViewTeam);

  const activeTab: FriendsTab =
    searchParams.get("tab") === "requests" ? "requests" : "friends";
  const setActiveTab = (tab: FriendsTab) => {
    const href =
      tab === "requests"
        ? `/${locale}/friends?tab=requests`
        : `/${locale}/friends`;
    router.replace(href, { scroll: false });
  };
  const [friends, setFriends] = useState<FriendItem[]>([]);
  const [incoming, setIncoming] = useState<FriendRequestItem[]>([]);
  const [outgoing, setOutgoing] = useState<FriendRequestItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | number | null>(null);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [friendRows, reqRows] = await Promise.all([
        api.friends.list(),
        api.friends.requests(),
      ]);
      setFriends(friendRows);
      setIncoming(reqRows.incoming);
      setOutgoing(reqRows.outgoing);
    } catch {
      setNotice({ kind: "error", text: t("loadFailed") });
    } finally {
      setIsLoading(false);
    }
  }, [t]);

  useEffect(() => {
    if (authLoading || !user) return;
    void loadAll();
  }, [authLoading, user, loadAll]);

  useEffect(() => {
    if (!notice) return;
    const id = window.setTimeout(() => setNotice(null), 3200);
    return () => window.clearTimeout(id);
  }, [notice]);

  const notifyChanged = () => {
    window.dispatchEvent(new CustomEvent("goalxi:friends-changed"));
  };

  const handleViewClub = (teamId: number) => {
    setViewTeam(teamId);
    router.push(clubHref(locale, teamId));
  };

  const handleAccept = async (requestId: number) => {
    setBusyId(requestId);
    try {
      await api.friends.acceptRequest(requestId);
      await loadAll();
      notifyChanged();
      setNotice({ kind: "ok", text: t("acceptedToast") });
    } catch {
      setNotice({ kind: "error", text: t("actionFailed") });
    } finally {
      setBusyId(null);
    }
  };

  const handleDecline = async (requestId: number) => {
    setBusyId(requestId);
    try {
      await api.friends.declineRequest(requestId);
      await loadAll();
      notifyChanged();
      setNotice({ kind: "ok", text: t("declinedToast") });
    } catch {
      setNotice({ kind: "error", text: t("actionFailed") });
    } finally {
      setBusyId(null);
    }
  };

  const handleCancel = async (requestId: number) => {
    setBusyId(requestId);
    try {
      await api.friends.cancelRequest(requestId);
      await loadAll();
      notifyChanged();
      setNotice({ kind: "ok", text: t("cancelledToast") });
    } catch {
      setNotice({ kind: "error", text: t("actionFailed") });
    } finally {
      setBusyId(null);
    }
  };

  const handleRemove = async (userId: string) => {
    setBusyId(userId);
    try {
      await api.friends.remove(userId);
      setConfirmRemoveId(null);
      await loadAll();
      notifyChanged();
      setNotice({ kind: "ok", text: t("removedToast") });
    } catch {
      setNotice({ kind: "error", text: t("actionFailed") });
    } finally {
      setBusyId(null);
    }
  };

  if (authLoading) {
    return (
      <div className="mx-auto max-w-4xl p-6 md:p-8">
        <div className="h-10 w-44 animate-pulse rounded-lg bg-surface-container" />
        <div className="mt-6 space-y-3">
          <div className="h-24 animate-pulse rounded-2xl bg-surface-container-low" />
          <div className="h-24 animate-pulse rounded-2xl bg-surface-container-low" />
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <div className="font-headline text-sm font-bold uppercase tracking-widest text-error">
          {tAuth("loginRequired")}
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-6 md:p-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="mb-2 flex items-center gap-2 font-label text-[10px] font-black uppercase tracking-[0.28em] text-primary/75">
            <AppIcon name="group" className="text-base" />
            <span>{t("title")}</span>
          </div>
          <h1 className="font-headline text-3xl font-black tracking-tight text-on-surface md:text-4xl">
            {t("title")}
          </h1>
          <p className="mt-1.5 text-sm text-on-surface-variant">{t("subtitle")}</p>
        </div>

        <div className="inline-flex items-center gap-1 rounded-full glass-panel p-1">
          <button
            type="button"
            onClick={() => setActiveTab("friends")}
            className={clsx(
              "inline-flex h-9 items-center gap-2 rounded-full px-4 font-headline text-xs font-black transition-all",
              activeTab === "friends"
                ? "bg-primary text-on-primary"
                : "text-on-surface-variant hover:text-on-surface",
            )}
          >
            <span>{t("friendsTab")}</span>
            <span className="rounded-full bg-black/15 px-1.5 py-0.5 text-[10px] tabular-nums">
              {friends.length}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("requests")}
            className={clsx(
              "inline-flex h-9 items-center gap-2 rounded-full px-4 font-headline text-xs font-black transition-all",
              activeTab === "requests"
                ? "bg-primary text-on-primary"
                : "text-on-surface-variant hover:text-on-surface",
            )}
          >
            <span>{t("requestsTab")}</span>
            {incoming.length > 0 && (
              <span
                className={clsx(
                  "rounded-full px-1.5 py-0.5 text-[10px] font-black tabular-nums",
                  activeTab === "requests"
                    ? "bg-black/20 text-on-primary"
                    : "bg-primary text-on-primary",
                )}
              >
                {incoming.length}
              </span>
            )}
          </button>
        </div>
      </header>

      {isLoading ? (
        <div className="space-y-3">
          <div className="h-24 animate-pulse rounded-2xl bg-surface-container-low" />
          <div className="h-24 animate-pulse rounded-2xl bg-surface-container-low" />
        </div>
      ) : activeTab === "friends" ? (
        friends.length === 0 ? (
          <GlassPanel>
            <div className="flex flex-col items-center gap-2 px-6 py-14 text-center">
              <AppIcon name="group" className="text-4xl text-outline/50" />
              <p className="font-headline text-base font-bold text-on-surface">
                {t("noFriends")}
              </p>
              <p className="max-w-md text-xs text-on-surface-variant">
                {t("noFriendsHint")}
              </p>
            </div>
          </GlassPanel>
        ) : (
          <div className="space-y-3">
            {friends.map((friend) => (
              <GlassPanel key={friend.friendshipId} size="sm">
                <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex min-w-0 items-center gap-3.5">
                    <Link href={`/${locale}/managers/${friend.manager.id}`}>
                      <UserAvatar
                        name={friend.manager.displayName}
                        avatar={friend.manager.avatar}
                        size={48}
                      />
                    </Link>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          href={`/${locale}/managers/${friend.manager.id}`}
                          className="truncate font-headline text-base font-black text-on-surface hover:text-primary hover:underline"
                        >
                          {friend.manager.displayName}
                        </Link>
                        <span className="font-label text-xs text-outline">
                          @{friend.manager.username}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-on-surface-variant">
                        {friend.team ? (
                          <button
                            type="button"
                            onClick={() => handleViewClub(friend.team!.id)}
                            className="inline-flex items-center gap-1.5 font-semibold text-primary hover:underline"
                          >
                            <TeamCrest
                              name={friend.team.name}
                              logo={friend.team.logoUrl}
                              tone="home"
                              size={18}
                            />
                            <span>{friend.team.name}</span>
                            {friend.team.leagueName ? (
                              <span className="text-on-surface-variant/70 font-normal">
                                · {friend.team.leagueName}
                              </span>
                            ) : null}
                          </button>
                        ) : (
                          <span className="text-on-surface-variant/70">
                            {t("noClub")}
                          </span>
                        )}
                        <span className="text-outline/50">·</span>
                        <span className="text-[11px] text-outline">
                          {t("since", {
                            date: formatShortDate(friend.since, locale),
                          })}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {friend.team && (
                      <button
                        type="button"
                        onClick={() => handleViewClub(friend.team!.id)}
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-primary/30 bg-primary/10 px-3 font-label text-xs font-bold text-primary transition hover:bg-primary/20"
                      >
                        <AppIcon name="shield" className="text-[15px]" />
                        {t("viewClub")}
                      </button>
                    )}
                    <Link
                      href={`/${locale}/mail/new?to=${friend.manager.id}`}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-outline-variant/30 px-3 font-label text-xs font-bold text-on-surface transition hover:border-primary/40 hover:text-primary"
                    >
                      <AppIcon name="mail" className="text-[15px]" />
                      {t("sendMail")}
                    </Link>

                    {confirmRemoveId === friend.manager.id ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={busyId === friend.manager.id}
                          onClick={() => void handleRemove(friend.manager.id)}
                          className="inline-flex h-9 items-center rounded-lg bg-error px-3 font-label text-xs font-bold text-white transition hover:bg-error/90 disabled:opacity-40"
                        >
                          {tCommon("confirm")}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmRemoveId(null)}
                          className="inline-flex h-9 items-center rounded-lg border border-outline-variant/30 px-2.5 font-label text-xs font-bold text-on-surface-variant"
                        >
                          {tCommon("cancel")}
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmRemoveId(friend.manager.id)}
                        aria-label={t("removeFriend")}
                        title={t("removeFriend")}
                        className="flex h-9 w-9 items-center justify-center rounded-lg border border-outline-variant/30 text-on-surface-variant transition hover:border-error/40 hover:text-error"
                      >
                        <AppIcon name="person_remove" className="text-[16px]" />
                      </button>
                    )}
                  </div>
                </div>
              </GlassPanel>
            ))}
          </div>
        )
      ) : (
        <div className="space-y-6">
          <section className="space-y-3">
            <h2 className="font-headline text-xs font-black uppercase tracking-[0.2em] text-primary">
              {t("incoming")} ({incoming.length})
            </h2>
            {incoming.length === 0 ? (
              <GlassPanel>
                <p className="p-6 text-center text-sm text-on-surface-variant">
                  {t("noIncoming")}
                </p>
              </GlassPanel>
            ) : (
              incoming.map((req) => (
                <GlassPanel key={req.id} size="sm">
                  <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex min-w-0 items-start gap-3.5">
                      <Link href={`/${locale}/managers/${req.manager.id}`}>
                        <UserAvatar
                          name={req.manager.displayName}
                          avatar={req.manager.avatar}
                          size={44}
                        />
                      </Link>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            href={`/${locale}/managers/${req.manager.id}`}
                            className="font-headline text-base font-black text-on-surface hover:text-primary hover:underline"
                          >
                            {req.manager.displayName}
                          </Link>
                          {req.team ? (
                            <button
                              type="button"
                              onClick={() => handleViewClub(req.team!.id)}
                              className="text-xs font-semibold text-primary hover:underline"
                            >
                              {req.team.name}
                            </button>
                          ) : null}
                        </div>
                        {req.note && (
                          <p className="mt-1.5 rounded-lg border border-white/5 bg-white/[0.03] px-3 py-1.5 text-xs text-on-surface-variant">
                            “{req.note}”
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={busyId === req.id}
                        onClick={() => void handleAccept(req.id)}
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-4 font-label text-xs font-bold text-on-primary transition hover:bg-primary/90 disabled:opacity-40"
                      >
                        <AppIcon name="check_circle" className="text-[15px]" />
                        {t("accept")}
                      </button>
                      <button
                        type="button"
                        disabled={busyId === req.id}
                        onClick={() => void handleDecline(req.id)}
                        className="inline-flex h-9 items-center rounded-lg border border-outline-variant/30 px-3 font-label text-xs font-bold text-on-surface-variant transition hover:border-error/40 hover:text-error disabled:opacity-40"
                      >
                        {t("decline")}
                      </button>
                    </div>
                  </div>
                </GlassPanel>
              ))
            )}
          </section>

          <section className="space-y-3">
            <h2 className="font-headline text-xs font-black uppercase tracking-[0.2em] text-on-surface-variant">
              {t("outgoing")} ({outgoing.length})
            </h2>
            {outgoing.length === 0 ? (
              <GlassPanel>
                <p className="p-6 text-center text-sm text-on-surface-variant">
                  {t("noOutgoing")}
                </p>
              </GlassPanel>
            ) : (
              outgoing.map((req) => (
                <GlassPanel key={req.id} size="sm">
                  <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex min-w-0 items-start gap-3.5">
                      <Link href={`/${locale}/managers/${req.manager.id}`}>
                        <UserAvatar
                          name={req.manager.displayName}
                          avatar={req.manager.avatar}
                          size={44}
                        />
                      </Link>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            href={`/${locale}/managers/${req.manager.id}`}
                            className="font-headline text-base font-black text-on-surface hover:text-primary hover:underline"
                          >
                            {req.manager.displayName}
                          </Link>
                          {req.team ? (
                            <button
                              type="button"
                              onClick={() => handleViewClub(req.team!.id)}
                              className="text-xs font-semibold text-primary hover:underline"
                            >
                              {req.team.name}
                            </button>
                          ) : null}
                        </div>
                        {req.note && (
                          <p className="mt-1.5 rounded-lg border border-white/5 bg-white/[0.03] px-3 py-1.5 text-xs text-on-surface-variant">
                            “{req.note}”
                          </p>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={busyId === req.id}
                      onClick={() => void handleCancel(req.id)}
                      className="inline-flex h-9 shrink-0 items-center rounded-lg border border-outline-variant/30 px-3 font-label text-xs font-bold text-on-surface-variant transition hover:border-error/40 hover:text-error disabled:opacity-40"
                    >
                      {t("cancelRequest")}
                    </button>
                  </div>
                </GlassPanel>
              ))
            )}
          </section>
        </div>
      )}

      {notice && (
        <div
          className={`fixed bottom-6 right-6 z-50 rounded-xl border px-4 py-3 text-sm shadow-xl ${
            notice.kind === "ok"
              ? "border-primary/30 bg-surface-container-high text-on-surface"
              : "border-error/40 bg-surface-container-high text-error"
          }`}
        >
          {notice.text}
        </div>
      )}
    </div>
  );
}

export default function FriendsPage() {
  return (
    <Suspense fallback={null}>
      <FriendsPageContent />
    </Suspense>
  );
}
