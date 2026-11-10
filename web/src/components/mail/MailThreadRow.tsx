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
  const severity = thread.severity;
  const name = system
    ? t("system.sender")
    : (other?.displayName ?? t("deletedUser"));

  const severityRow =
    severity === "critical"
      ? "border-l-red-400 bg-red-500/[0.045]"
      : severity === "warning"
        ? "border-l-amber-400 bg-amber-500/[0.045]"
        : "border-l-transparent";

  const severityIcon =
    severity === "critical"
      ? "border-red-400/30 bg-red-500/10 text-red-300"
      : severity === "warning"
        ? "border-amber-400/30 bg-amber-500/10 text-amber-300"
        : "border-primary/20 bg-primary/10 text-primary";

  return (
    <Link
      href={`/${locale}/mail/${thread.id}`}
      className={`flex items-start gap-3 border-l-4 px-4 py-3.5 transition hover:bg-white/[0.035] ${severityRow}`}
    >
      {system ? (
        <span
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full border ${severityIcon}`}
        >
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
          {system && severity !== "info" && (
            <span
              className={`shrink-0 rounded px-1.5 py-0.5 font-label text-[9px] font-black uppercase tracking-wider ${
                severity === "critical"
                  ? "bg-red-500/15 text-red-300"
                  : "bg-amber-500/15 text-amber-300"
              }`}
            >
              {t(
                severity === "critical"
                  ? "severity.critical"
                  : "severity.warning",
              )}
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
