"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { AppIcon } from "@/components/icons/AppIcon";
import { UserAvatar } from "@/components/user/UserAvatar";
import { formatDatetime } from "@/lib/format-datetime";
import type { MailThreadSummary } from "@/lib/api";

interface MailThreadRowProps {
  thread: MailThreadSummary;
  locale: string;
}

export function MailThreadRow({ thread, locale }: MailThreadRowProps) {
  const t = useTranslations("mail");
  const system = thread.kind === "SYSTEM";
  const other = thread.otherParticipant;
  const name = system
    ? t("system.sender")
    : (other?.displayName ?? t("deletedUser"));

  return (
    <Link
      href={`/${locale}/mail/${thread.id}`}
      className="flex items-start gap-3 px-4 py-3.5 transition hover:bg-white/[0.035]"
    >
      {system ? (
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-primary/20 bg-primary/10 text-primary">
          <AppIcon name="campaign" className="text-lg" />
        </span>
      ) : (
        <UserAvatar name={name} avatar={other?.avatar} size={40} />
      )}

      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <span
            className={`truncate font-headline text-sm font-bold ${
              thread.unreadCount > 0 ? "text-on-surface" : "text-on-surface/80"
            }`}
          >
            {name}
          </span>
          {system && (
            <span className="shrink-0 rounded bg-primary/10 px-1.5 py-0.5 font-label text-[9px] font-black uppercase tracking-wider text-primary">
              {t("tabs.system")}
            </span>
          )}
          <span className="ml-auto shrink-0 font-label text-[10px] text-on-surface-variant/70">
            {formatDatetime(thread.lastMessageAt, { locale })}
          </span>
        </div>

        <p
          className={`mt-0.5 truncate text-body ${
            thread.unreadCount > 0
              ? "font-semibold text-on-surface"
              : "text-on-surface-variant"
          }`}
        >
          {thread.subject || t("noSubject")}
        </p>
        <p className="mt-0.5 truncate text-label text-on-surface-variant/70">
          {thread.preview || "—"}
        </p>
      </div>

      {thread.unreadCount > 0 && (
        <span className="mt-1 flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-primary px-1.5 font-label text-[10px] font-black text-on-primary">
          {thread.unreadCount > 99 ? "99+" : thread.unreadCount}
        </span>
      )}
    </Link>
  );
}
