"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { AppIcon } from "@/components/icons/AppIcon";
import { GlassPanel } from "@/components/ui/GlassPanel";
import { UserAvatar } from "@/components/user/UserAvatar";
import { useAuth } from "@/contexts/AuthContext";
import { api, type FriendStatusResponse, type ManagerPublic } from "@/lib/api";

/**
 * Public manager profile (`/managers/[id]`).
 *
 * Scope is deliberately narrow — identity only: name, handle, join
 * date, support badge, bio. No club, no record, no money. A visitor
 * list entry is a link to "who is this", not a scouting report, and
 * the club page is where a club is described.
 *
 * The bio is edited on `/settings/user` (the existing `UserProfileForm`
 * already writes nickname / avatar / bio through `PATCH /users/me`),
 * so this page never posts anything — it is read-only for everyone,
 * including its owner.
 */
function formatJoined(iso: string, locale: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat(locale === "zh" ? "zh-CN" : "en-GB", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

export default function ManagerProfilePage() {
  const params = useParams();
  const locale = useLocale();
  const t = useTranslations("managers.profile");
  const tf = useTranslations("friends");
  const tCommon = useTranslations("common");
  const { user } = useAuth();

  const managerId = typeof params?.id === "string" ? params.id : null;

  const [result, setResult] = useState<{
    id: string;
    data?: ManagerPublic;
    failed?: boolean;
  } | null>(null);
  const [friendState, setFriendState] = useState<{
    id: string;
    data: FriendStatusResponse;
  } | null>(null);
  const [friendBusy, setFriendBusy] = useState(false);
  const [requestModalOpen, setRequestModalOpen] = useState(false);
  const [requestNote, setRequestNote] = useState("");
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [friendNotice, setFriendNotice] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);

  useEffect(() => {
    if (!managerId) return;

    let cancelled = false;

    api.managers
      .getById(managerId)
      .then((data) => {
        if (!cancelled) setResult({ id: managerId, data });
      })
      .catch(() => {
        // 404 (unknown or soft-deleted account) and a transport failure
        // are different stories, but the client cannot tell them apart
        // and neither is actionable — both get the neutral wording.
        if (!cancelled) setResult({ id: managerId, failed: true });
      });

    return () => {
      cancelled = true;
    };
  }, [managerId]);

  // Derived, never stored: the effect only writes an async result, so
  // there is no setState-in-effect and no flash of the previous manager
  // when the route id changes.
  const settled = result && result.id === managerId ? result : null;
  const loadedManager = settled?.data ?? null;
  const isSelf = Boolean(user?.id && loadedManager && user.id === loadedManager.id);

  useEffect(() => {
    if (!user?.id || !loadedManager || isSelf || loadedManager.isBot) return;
    let cancelled = false;
    api.friends
      .getStatus(loadedManager.id)
      .then((status) => {
        if (!cancelled) setFriendState({ id: loadedManager.id, data: status });
      })
      .catch(() => null);
    return () => {
      cancelled = true;
    };
  }, [user?.id, loadedManager, isSelf]);

  useEffect(() => {
    if (!friendNotice) return;
    const id = window.setTimeout(() => setFriendNotice(null), 3200);
    return () => window.clearTimeout(id);
  }, [friendNotice]);

  const friendStatus =
    friendState && loadedManager && friendState.id === loadedManager.id
      ? friendState.data
      : null;

  const notifyFriendsChanged = () => {
    window.dispatchEvent(new CustomEvent("goalxi:friends-changed"));
  };

  const handleSendRequest = async (e: React.FormEvent) => {
    if (!loadedManager) return;
    e.preventDefault();
    setFriendBusy(true);
    try {
      const next = await api.friends.sendRequest(loadedManager.id, requestNote.trim());
      setFriendState({ id: loadedManager.id, data: next });
      setRequestModalOpen(false);
      setRequestNote("");
      notifyFriendsChanged();
      setFriendNotice({
        kind: "ok",
        text: next.status === "friends" ? tf("acceptedToast") : tf("requestSentToast"),
      });
    } catch {
      setFriendNotice({ kind: "error", text: tf("actionFailed") });
    } finally {
      setFriendBusy(false);
    }
  };

  const handleAccept = async () => {
    if (!loadedManager || !friendStatus?.requestId) return;
    setFriendBusy(true);
    try {
      const next = await api.friends.acceptRequest(friendStatus.requestId);
      setFriendState({ id: loadedManager.id, data: next });
      notifyFriendsChanged();
      setFriendNotice({ kind: "ok", text: tf("acceptedToast") });
    } catch {
      setFriendNotice({ kind: "error", text: tf("actionFailed") });
    } finally {
      setFriendBusy(false);
    }
  };

  const handleDecline = async () => {
    if (!loadedManager || !friendStatus?.requestId) return;
    setFriendBusy(true);
    try {
      await api.friends.declineRequest(friendStatus.requestId);
      setFriendState({ id: loadedManager.id, data: { status: "none" } });
      notifyFriendsChanged();
      setFriendNotice({ kind: "ok", text: tf("declinedToast") });
    } catch {
      setFriendNotice({ kind: "error", text: tf("actionFailed") });
    } finally {
      setFriendBusy(false);
    }
  };

  const handleCancel = async () => {
    if (!loadedManager || !friendStatus?.requestId) return;
    setFriendBusy(true);
    try {
      await api.friends.cancelRequest(friendStatus.requestId);
      setFriendState({ id: loadedManager.id, data: { status: "none" } });
      notifyFriendsChanged();
      setFriendNotice({ kind: "ok", text: tf("cancelledToast") });
    } catch {
      setFriendNotice({ kind: "error", text: tf("actionFailed") });
    } finally {
      setFriendBusy(false);
    }
  };

  const handleRemove = async () => {
    if (!loadedManager) return;
    setFriendBusy(true);
    try {
      await api.friends.remove(loadedManager.id);
      setFriendState({ id: loadedManager.id, data: { status: "none" } });
      setConfirmRemove(false);
      notifyFriendsChanged();
      setFriendNotice({ kind: "ok", text: tf("removedToast") });
    } catch {
      setFriendNotice({ kind: "error", text: tf("actionFailed") });
    } finally {
      setFriendBusy(false);
    }
  };

  if (!managerId || settled?.failed) {
    return (
      <div className="mx-auto w-full max-w-[720px] p-4 md:p-6">
        <GlassPanel>
          <div className="flex flex-col items-center gap-3 px-6 py-14 text-center">
            <AppIcon name="person" className="text-4xl text-outline" />
            <p className="font-headline text-title font-black text-on-surface">
              {t("notFound")}
            </p>
            <p className="max-w-[36ch] text-label text-on-surface-variant">
              {t("notFoundHint")}
            </p>
          </div>
        </GlassPanel>
      </div>
    );
  }

  if (!settled?.data) {
    return (
      <div className="mx-auto w-full max-w-[720px] p-4 md:p-6">
        <GlassPanel>
          <div className="flex animate-pulse items-center gap-5">
            <div className="h-24 w-24 rounded-2xl bg-white/[0.05]" />
            <div className="flex-1 space-y-3">
              <div className="h-6 w-40 rounded bg-white/[0.05]" />
              <div className="h-4 w-56 rounded bg-white/[0.04]" />
            </div>
          </div>
        </GlassPanel>
      </div>
    );
  }

  const manager = settled.data;

  const joined = formatJoined(manager.joinedAt, locale);

  return (
    <div className="mx-auto w-full max-w-[720px] p-4 md:p-6">
      <GlassPanel>
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
          <UserAvatar name={manager.displayName} avatar={manager.avatar} size={96} />

          <div className="min-w-0 flex-1">
            <h1 className="truncate font-headline text-2xl font-black tracking-tight text-on-surface">
              {manager.displayName}
            </h1>

            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-label text-on-surface-variant">
              <span className="font-label tabular-nums">@{manager.username}</span>
              <span className="text-outline" aria-hidden>
                ·
              </span>
              <span>
                {t("joined", { date: joined })}
              </span>
            </div>

            {manager.supporterLevel > 0 && (
              <span className="mt-3 inline-flex items-center gap-1.5 rounded-md bg-signal-gold/15 px-2 py-1 font-label text-kicker font-bold uppercase tracking-wide text-signal-gold">
                <AppIcon name="star" className="text-[13px]" />
                {t("supporter", { level: manager.supporterLevel })}
              </span>
            )}
          </div>

          {isSelf ? (
            <Link
              href={`/${locale}/settings/user`}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-outline-variant/40 px-tight font-label text-label font-bold text-on-surface-variant transition hover:border-primary/40 hover:text-primary"
            >
              <AppIcon name="edit" className="text-[15px]" />
              {t("edit")}
            </Link>
          ) : manager.isBot ? null : (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {user && friendStatus?.status === "none" && (
                <button
                  type="button"
                  disabled={friendBusy}
                  onClick={() => setRequestModalOpen(true)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-primary/40 bg-primary/10 px-3 font-label text-label font-bold text-primary transition hover:bg-primary/20 disabled:opacity-40"
                >
                  <AppIcon name="person_add" className="text-[15px]" />
                  {tf("addFriend")}
                </button>
              )}
              {user && friendStatus?.status === "outgoing_pending" && (
                <button
                  type="button"
                  disabled={friendBusy}
                  onClick={() => void handleCancel()}
                  title={tf("cancelRequest")}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-outline-variant/40 px-3 font-label text-label font-bold text-on-surface-variant transition hover:border-error/40 hover:text-error disabled:opacity-40"
                >
                  <AppIcon name="schedule" className="text-[15px]" />
                  {tf("cancelRequest")}
                </button>
              )}
              {user && friendStatus?.status === "incoming_pending" && (
                <>
                  <button
                    type="button"
                    disabled={friendBusy}
                    onClick={() => void handleAccept()}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3 font-label text-label font-bold text-on-primary transition hover:bg-primary/90 disabled:opacity-40"
                  >
                    <AppIcon name="check_circle" className="text-[15px]" />
                    {tf("accept")}
                  </button>
                  <button
                    type="button"
                    disabled={friendBusy}
                    onClick={() => void handleDecline()}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-outline-variant/40 px-3 font-label text-label font-bold text-on-surface-variant transition hover:border-error/40 hover:text-error disabled:opacity-40"
                  >
                    {tf("decline")}
                  </button>
                </>
              )}
              {user && friendStatus?.status === "friends" && (
                confirmRemove ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={friendBusy}
                      onClick={() => void handleRemove()}
                      className="inline-flex h-9 items-center rounded-lg bg-error px-3 font-label text-label font-bold text-white transition hover:bg-error/90 disabled:opacity-40"
                    >
                      {tCommon("confirm")}
                    </button>
                    <button
                      type="button"
                      disabled={friendBusy}
                      onClick={() => setConfirmRemove(false)}
                      className="inline-flex h-9 items-center rounded-lg border border-outline-variant/40 px-2.5 font-label text-label font-bold text-on-surface-variant hover:text-on-surface"
                    >
                      {tCommon("cancel")}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmRemove(true)}
                    title={tf("removeFriend")}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-primary/30 bg-primary/10 px-3 font-label text-label font-bold text-primary transition hover:border-error/40 hover:bg-error/10 hover:text-error"
                  >
                    <AppIcon name="handshake" className="text-[15px]" />
                    {tf("friendsBadge")}
                  </button>
                )
              )}
              <Link
                href={`/${locale}/mail/new?to=${manager.id}`}
                aria-label={t("sendMail")}
                title={t("sendMail")}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-outline-variant/40 text-on-surface-variant transition hover:border-primary/40 hover:text-primary"
              >
                <AppIcon name="mail" className="text-[16px]" />
              </Link>
            </div>
          )}
        </div>

        <div className="mt-5 border-t border-outline-variant/30 pt-5">
          <p className="font-label text-kicker font-bold uppercase tracking-[0.2em] text-primary/70">
            {t("bio")}
          </p>
          {manager.bio ? (
            <p className="mt-2 whitespace-pre-wrap text-body leading-relaxed text-on-surface">
              {manager.bio}
            </p>
          ) : (
            <p className="mt-2 text-label text-on-surface-variant">{t("noBio")}</p>
          )}
        </div>
      </GlassPanel>

      {requestModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          onClick={() => !friendBusy && setRequestModalOpen(false)}
        >
          <form
            onSubmit={handleSendRequest}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-outline-variant/25 bg-surface-container-low p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="font-headline text-lg font-black text-on-surface">
                  {tf("modalTitle")}
                </h2>
                <p className="mt-0.5 text-xs text-on-surface-variant">
                  {tf("modalSubtitle", { name: manager.displayName })}
                </p>
              </div>
              <button
                type="button"
                disabled={friendBusy}
                onClick={() => setRequestModalOpen(false)}
                aria-label={tCommon("close")}
                className="flex h-8 w-8 items-center justify-center rounded-full text-on-surface-variant hover:bg-white/5 hover:text-on-surface"
              >
                <AppIcon name="close" className="text-base" />
              </button>
            </div>

            <div className="mt-4">
              <div className="mb-1.5 flex items-center justify-between">
                <label className="font-label text-[11px] font-bold uppercase tracking-wider text-on-surface-variant">
                  {tf("noteLabel")}
                </label>
                <span className="font-label text-[10px] tabular-nums text-outline">
                  {requestNote.length}/80
                </span>
              </div>
              <textarea
                value={requestNote}
                onChange={(e) => setRequestNote(e.target.value.slice(0, 80))}
                maxLength={80}
                rows={3}
                placeholder={tf("notePlaceholder")}
                className="w-full rounded-xl border border-outline-variant/25 bg-surface-container px-3 py-2.5 text-sm text-on-surface placeholder:text-on-surface-variant/45 focus:border-primary/60 focus:outline-none"
              />
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={friendBusy}
                onClick={() => setRequestModalOpen(false)}
                className="rounded-lg border border-outline-variant/30 px-4 py-2 font-label text-xs font-bold text-on-surface-variant hover:text-on-surface"
              >
                {tCommon("cancel")}
              </button>
              <button
                type="submit"
                disabled={friendBusy}
                className="rounded-lg bg-primary px-4 py-2 font-label text-xs font-bold text-on-primary transition hover:bg-primary/90 disabled:opacity-40"
              >
                {friendBusy ? tf("sending") : tf("sendCta")}
              </button>
            </div>
          </form>
        </div>
      )}

      {friendNotice && (
        <div
          className={`fixed bottom-6 right-6 z-50 rounded-xl border px-4 py-3 text-sm shadow-xl ${
            friendNotice.kind === "ok"
              ? "border-primary/30 bg-surface-container-high text-on-surface"
              : "border-error/40 bg-surface-container-high text-error"
          }`}
        >
          {friendNotice.text}
        </div>
      )}
    </div>
  );
}
