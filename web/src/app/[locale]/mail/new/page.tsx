"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { AppIcon } from "@/components/icons/AppIcon";
import { MailComposer } from "@/components/mail/MailComposer";
import { UserAvatar } from "@/components/user/UserAvatar";
import {
  api,
  type MailPermissionResponse,
  type ManagerPublic,
} from "@/lib/api";

function MailNewPageInner() {
  const t = useTranslations("mail");
  const params = useParams();
  const router = useRouter();
  const search = useSearchParams();
  const locale = (params?.locale as string) ?? "en";
  const recipientId = search.get("to");

  type LoadState = {
    id: string;
    manager: ManagerPublic | null;
    permission: MailPermissionResponse | null;
    failed: boolean;
  };
  const [state, setState] = useState<LoadState | null>(null);

  useEffect(() => {
    if (!recipientId) return;
    let cancelled = false;
    Promise.all([
      api.managers.getById(recipientId),
      api.mail.getPermission(recipientId),
    ])
      .then(([profile, access]) => {
        if (cancelled) return;
        setState({
          id: recipientId,
          manager: profile,
          permission: access,
          failed: false,
        });
      })
      .catch(() => {
        if (!cancelled) {
          setState({
            id: recipientId,
            manager: null,
            permission: null,
            failed: true,
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [recipientId]);

  const current = recipientId && state?.id === recipientId ? state : null;
  const manager = current?.manager ?? null;
  const permission = current?.permission ?? null;
  const loading = Boolean(recipientId) && !current;
  const failed = Boolean(recipientId) && (current?.failed ?? false);

  const reason = permission?.reason;
  const blockedReason =
    reason === "self"
      ? t("compose.self")
      : reason === "recipient_not_found"
        ? t("compose.recipientMissing")
        : reason === "recipient_is_bot"
          ? t("compose.bot")
          : reason === "blocked"
          ? t("compose.blocked")
          : permission && !permission.canSend
            ? t("compose.notAllowed")
            : null;

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-8">
      <div className="mb-5 flex items-center gap-3">
        <button
          type="button"
          onClick={() => router.back()}
          aria-label={t("back")}
          className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/5 bg-surface-container-low/60 text-on-surface-variant transition hover:text-primary"
        >
          <AppIcon name="arrow_back" className="text-sm" />
        </button>
        <div>
          <h1 className="font-headline text-xl font-black text-on-surface">
            {t("compose.title")}
          </h1>
          <p className="font-label text-[10px] uppercase tracking-widest text-on-surface-variant">
            {t("subtitle")}
          </p>
        </div>
      </div>

      <div className="rounded-2xl border border-white/5 bg-surface-container-low/75 p-4 shadow-glass">
        {loading ? (
          <p className="py-10 text-center font-label text-[11px] uppercase tracking-widest text-on-surface-variant">
            {t("loading")}
          </p>
        ) : !recipientId ? (
          <div className="flex flex-col items-center gap-3 py-10 text-center">
            <AppIcon name="mail" className="text-4xl text-outline" />
            <p className="max-w-[42ch] text-label text-on-surface-variant">
              {t("compose.noRecipient")}
            </p>
            <Link
              href={`/${locale}/mail`}
              className="rounded-lg border border-white/10 px-3 py-2 font-label text-[10px] font-black uppercase tracking-widest text-on-surface-variant transition hover:text-primary"
            >
              {t("thread.back")}
            </Link>
          </div>
        ) : failed || !manager ? (
          <div className="flex flex-col items-center gap-3 py-10 text-center">
            <AppIcon name="person" className="text-4xl text-outline" />
            <p className="text-label text-on-surface-variant">
              {t("compose.recipientMissing")}
            </p>
            <Link
              href={`/${locale}/mail`}
              className="rounded-lg border border-white/10 px-3 py-2 font-label text-[10px] font-black uppercase tracking-widest text-on-surface-variant transition hover:text-primary"
            >
              {t("thread.back")}
            </Link>
          </div>
        ) : blockedReason ? (
          <div className="flex flex-col items-center gap-3 py-10 text-center">
            <UserAvatar
              name={manager.displayName}
              avatar={manager.avatar}
              size={56}
            />
            <p className="font-headline text-sm font-bold text-on-surface">
              {manager.displayName}
            </p>
            <p className="max-w-[42ch] text-label text-on-surface-variant">
              {blockedReason}
            </p>
            <Link
              href={`/${locale}/managers/${manager.id}`}
              className="rounded-lg border border-white/10 px-3 py-2 font-label text-[10px] font-black uppercase tracking-widest text-on-surface-variant transition hover:text-primary"
            >
              {t("back")}
            </Link>
          </div>
        ) : (
          <MailComposer
            recipient={{
              id: manager.id,
              displayName: manager.displayName,
              avatar: manager.avatar,
            }}
            onSent={(threadId) => {
              router.replace(`/${locale}/mail/${threadId}`);
            }}
            onCancel={() => router.back()}
          />
        )}
      </div>
    </div>
  );
}

export default function MailNewPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto w-full max-w-2xl px-4 py-10 text-center font-label text-[11px] uppercase tracking-widest text-on-surface-variant">
          Loading…
        </div>
      }
    >
      <MailNewPageInner />
    </Suspense>
  );
}
