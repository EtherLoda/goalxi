"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { AppIcon } from "@/components/icons/AppIcon";
import { MailReferenceText } from "@/components/mail/MailReferenceText";
import { UserAvatar } from "@/components/user/UserAvatar";
import { useAuth } from "@/contexts/AuthContext";
import { api, type MailThreadDetailResponse } from "@/lib/api";
import { formatDatetime } from "@/lib/format-datetime";

type Action = "block" | "unblock" | "delete" | null;

export default function MailThreadPage() {
  const t = useTranslations("mail");
  const params = useParams();
  const router = useRouter();
  const locale = (params?.locale as string) ?? "en";
  const threadId =
    typeof params?.threadId === "string" ? params.threadId : null;
  const { user } = useAuth();

  const [detail, setDetail] = useState<MailThreadDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [reply, setReply] = useState("");
  const [sending, setSending] = useState(false);
  const [action, setAction] = useState<Action>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!threadId) return;
    let cancelled = false;
    setLoading(true);
    setError(false);
    api.mail
      .getThread(threadId)
      .then((res) => {
        if (cancelled) return;
        setDetail(res);
        if (res.thread.unreadCount > 0) {
          void api.mail
            .markRead(threadId)
            .then(() => {
              if (cancelled) return;
              setDetail((prev) =>
                prev
                  ? {
                      ...prev,
                      thread: { ...prev.thread, unreadCount: 0 },
                    }
                  : prev,
              );
              window.dispatchEvent(new CustomEvent("goalxi:mail-read"));
            })
            .catch(() => undefined);
        }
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
  }, [threadId, reloadToken]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [detail?.messages.length]);

  const loadOlder = useCallback(async () => {
    if (!threadId || !detail?.nextBefore) return;
    setAction(null);
    try {
      const res = await api.mail.getThread(threadId, {
        before: detail.nextBefore,
      });
      setDetail((prev) =>
        prev
          ? {
              ...prev,
              messages: [...res.messages, ...prev.messages],
              hasMore: res.hasMore,
              nextBefore: res.nextBefore,
            }
          : prev,
      );
    } catch {
      setNotice(t("error.generic"));
    }
  }, [detail?.nextBefore, t, threadId]);

  const sendReply = async () => {
    if (!threadId || !detail || sending) return;
    const body = reply.trim();
    if (!body) return;
    setSending(true);
    setNotice(null);
    try {
      const res = await api.mail.sendMessage(threadId, body);
      setDetail((prev) =>
        prev
          ? {
              ...prev,
              messages: [...prev.messages, res.message],
              thread: res.thread,
            }
          : prev,
      );
      setReply("");
    } catch {
      setNotice(t("error.generic"));
    } finally {
      setSending(false);
    }
  };

  const block = async () => {
    const other = detail?.thread.otherParticipant;
    if (!threadId || !other || action) return;
    if (!window.confirm(t("block.confirm"))) return;
    setAction("block");
    setNotice(null);
    try {
      await api.mail.blockUser(other.id);
      setNotice(t("block.done"));
      setReloadToken((value) => value + 1);
    } catch {
      setNotice(t("error.generic"));
    } finally {
      setAction(null);
    }
  };

  const unblock = async () => {
    const other = detail?.thread.otherParticipant;
    if (!threadId || !other || action) return;
    setAction("unblock");
    setNotice(null);
    try {
      await api.mail.unblockUser(other.id);
      setNotice(t("unblock.done"));
      setReloadToken((value) => value + 1);
    } catch {
      setNotice(t("error.generic"));
    } finally {
      setAction(null);
    }
  };

  const remove = async () => {
    if (!threadId || action) return;
    if (!window.confirm(t("deleteConfirm"))) return;
    setAction("delete");
    try {
      await api.mail.deleteThread(threadId);
      router.push(`/${locale}/mail`);
    } catch {
      setNotice(t("error.generic"));
      setAction(null);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 py-10">
        <p className="animate-pulse text-center font-label text-[11px] uppercase tracking-widest text-on-surface-variant">
          {t("loading")}
        </p>
      </div>
    );
  }

  if (error || !detail) {
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-col items-center gap-3 px-4 py-16 text-center">
        <AppIcon name="mail" className="text-4xl text-outline" />
        <p className="text-label text-on-surface-variant">{t("error.generic")}</p>
        <Link
          href={`/${locale}/mail`}
          className="rounded-lg border border-white/10 px-3 py-2 font-label text-[10px] font-black uppercase tracking-widest text-on-surface-variant transition hover:text-primary"
        >
          {t("thread.back")}
        </Link>
      </div>
    );
  }

  const { thread, messages } = detail;
  const other = thread.otherParticipant;
  const system = thread.kind === "SYSTEM";
  const title = system
    ? t("system.sender")
    : (other?.displayName ?? t("deletedUser"));

  return (
    <div className="mx-auto flex min-h-[calc(100vh-4rem)] w-full max-w-3xl flex-col px-4 py-6">
      <div className="mb-4 flex items-start gap-3">
        <Link
          href={`/${locale}/mail`}
          aria-label={t("thread.back")}
          className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/5 bg-surface-container-low/60 text-on-surface-variant transition hover:text-primary"
        >
          <AppIcon name="arrow_back" className="text-sm" />
        </Link>

        <div className="min-w-0 flex-1">
          <h1 className="truncate font-headline text-xl font-black text-on-surface">
            {thread.subject || t("noSubject")}
          </h1>
          <p className="mt-0.5 truncate font-label text-[10px] uppercase tracking-widest text-on-surface-variant">
            {title}
            {system ? ` · ${t("tabs.system")}` : ""}
          </p>
        </div>

        {!system && other && (
          <button
            type="button"
            onClick={thread.canReply ? block : unblock}
            disabled={action !== null}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-white/10 px-2.5 py-2 font-label text-[10px] font-black uppercase tracking-widest text-on-surface-variant transition hover:border-red-400/40 hover:text-red-300 disabled:opacity-40"
          >
            <AppIcon
              name={thread.canReply ? "block" : "check_circle"}
              className="text-sm"
            />
            {thread.canReply ? t("block.label") : t("unblock.label")}
          </button>
        )}

        <button
          type="button"
          onClick={remove}
          disabled={action !== null}
          aria-label={t("delete")}
          title={t("delete")}
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/10 text-on-surface-variant transition hover:border-red-400/40 hover:text-red-300 disabled:opacity-40"
        >
          <AppIcon name="delete" className="text-sm" />
        </button>
      </div>

      {system && thread.severity !== "info" && (
        <div
          className={`mb-3 flex items-start gap-2.5 rounded-xl border px-3.5 py-3 ${
            thread.severity === "critical"
              ? "border-red-400/25 bg-red-500/[0.08] text-red-200"
              : "border-amber-400/25 bg-amber-500/[0.08] text-amber-200"
          }`}
        >
          <AppIcon name="error" className="mt-0.5 shrink-0 text-sm" />
          <p className="text-label leading-relaxed">
            {t(
              thread.severity === "critical"
                ? "severity.criticalHint"
                : "severity.warningHint",
            )}
          </p>
        </div>
      )}

      {notice && (
        <p className="mb-3 rounded-lg border border-white/10 bg-surface-container-low/60 px-3 py-2 text-label text-on-surface-variant">
          {notice}
        </p>
      )}

      <div className="flex-1 space-y-4 rounded-2xl border border-white/5 bg-surface-container-low/60 p-4">
        {detail.hasMore && (
          <button
            type="button"
            onClick={loadOlder}
            className="mx-auto block rounded-lg border border-white/10 px-3 py-1.5 font-label text-[10px] font-black uppercase tracking-widest text-on-surface-variant transition hover:text-primary"
          >
            {t("loadOlder")}
          </button>
        )}

        {messages.length === 0 && (
          <p className="py-10 text-center text-label text-on-surface-variant">
            {t("empty.all")}
          </p>
        )}

        {messages.map((message) => {
          const mine = message.senderId === user?.id;
          const fromSystem = message.senderRole === "SYSTEM";

          if (fromSystem) {
            return (
              <div
                key={message.id}
                className={`rounded-xl border px-4 py-3 ${
                  thread.severity === "critical"
                    ? "border-red-400/25 bg-red-500/[0.06]"
                    : thread.severity === "warning"
                      ? "border-amber-400/25 bg-amber-500/[0.06]"
                      : "border-primary/15 bg-primary/[0.06]"
                }`}
              >
                <div className="mb-1 flex items-center gap-2">
                  <AppIcon
                    name="campaign"
                    className={`text-sm ${
                      thread.severity === "critical"
                        ? "text-red-300"
                        : thread.severity === "warning"
                          ? "text-amber-300"
                          : "text-primary"
                    }`}
                  />
                  <span
                    className={`font-label text-[10px] font-black uppercase tracking-widest ${
                      thread.severity === "critical"
                        ? "text-red-300"
                        : thread.severity === "warning"
                          ? "text-amber-300"
                          : "text-primary"
                    }`}
                  >
                    {t("system.sender")}
                  </span>
                  <span className="ml-auto font-label text-[9px] text-on-surface-variant/60">
                    {formatDatetime(message.createdAt, { locale })}
                  </span>
                </div>
                <p className="text-body leading-relaxed text-on-surface">
                  <MailReferenceText
                    body={message.body}
                    references={message.references}
                  />
                </p>
              </div>
            );
          }

          return (
            <div
              key={message.id}
              className={`flex gap-2.5 ${mine ? "flex-row-reverse" : ""}`}
            >
              <UserAvatar
                name={message.sender?.displayName ?? t("deletedUser")}
                avatar={message.sender?.avatar}
                size={32}
                className="mt-0.5"
              />
              <div className={`max-w-[82%] ${mine ? "text-right" : ""}`}>
                <div
                  className={`mb-1 flex items-center gap-2 ${
                    mine ? "justify-end" : ""
                  }`}
                >
                  <span className="font-label text-[10px] font-bold text-on-surface-variant">
                    {mine
                      ? t("thread.you")
                      : (message.sender?.displayName ?? t("deletedUser"))}
                  </span>
                  <span className="font-label text-[9px] text-on-surface-variant/60">
                    {formatDatetime(message.createdAt, { locale })}
                  </span>
                </div>
                <div
                  className={`rounded-2xl border px-3.5 py-2.5 text-left text-body leading-relaxed ${
                    mine
                      ? "border-primary/20 bg-primary/10 text-on-surface"
                      : "border-white/5 bg-surface-container text-on-surface"
                  }`}
                >
                  <MailReferenceText
                    body={message.body}
                    references={message.references}
                  />
                </div>
              </div>
            </div>
          );
        })}
        <div ref={endRef} />
      </div>

      {thread.canReply ? (
        <div className="mt-3 rounded-2xl border border-white/5 bg-surface-container-low/75 p-3">
          <textarea
            value={reply}
            onChange={(event) => setReply(event.target.value)}
            maxLength={5000}
            rows={3}
            placeholder={t("reply.placeholder")}
            className="w-full resize-y rounded-lg border border-white/10 bg-surface-container-low/70 px-3 py-2 text-body text-on-surface outline-none transition placeholder:text-on-surface-variant/40 focus:border-primary/50"
          />
          <div className="mt-2 flex items-center justify-between gap-2">
            <span className="font-label text-[10px] text-on-surface-variant/60">
              {t("reference.hint")}
            </span>
            <button
              type="button"
              onClick={sendReply}
              disabled={sending || reply.trim().length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 font-label text-[10px] font-black uppercase tracking-widest text-on-primary transition hover:bg-primary-dim disabled:cursor-default disabled:opacity-40"
            >
              <AppIcon name="send" className="text-sm" />
              {sending ? t("reply.sending") : t("reply.send")}
            </button>
          </div>
        </div>
      ) : (
        <p className="mt-3 rounded-xl border border-white/5 bg-surface-container-low/50 px-3 py-2.5 text-center text-label text-on-surface-variant">
          {system ? t("system.noReply") : t("blocked")}
        </p>
      )}
    </div>
  );
}
