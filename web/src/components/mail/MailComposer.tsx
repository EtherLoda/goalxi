"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { AppIcon } from "@/components/icons/AppIcon";
import { UserAvatar } from "@/components/user/UserAvatar";
import { api } from "@/lib/api";

interface MailRecipient {
  id: string;
  displayName: string;
  avatar: string | null;
}

interface MailComposerProps {
  recipient: MailRecipient;
  onSent: (threadId: number) => void;
  onCancel?: () => void;
}

export function MailComposer({
  recipient,
  onSent,
  onCancel,
}: MailComposerProps) {
  const t = useTranslations("mail");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canSend =
    subject.trim().length > 0 && body.trim().length > 0 && !sending;

  const send = async () => {
    if (!canSend) return;
    setSending(true);
    setError(null);
    try {
      const result = await api.mail.createThread({
        recipientId: recipient.id,
        subject: subject.trim(),
        body: body.trim(),
      });
      onSent(result.threadId);
    } catch {
      setError(t("error.generic"));
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3 rounded-xl border border-white/5 bg-surface-container-low/50 px-3 py-2.5">
        <UserAvatar
          name={recipient.displayName}
          avatar={recipient.avatar}
          size={36}
        />
        <div className="min-w-0">
          <p className="font-label text-[10px] font-black uppercase tracking-widest text-on-surface-variant">
            {t("compose.to")}
          </p>
          <p className="truncate font-headline text-sm font-bold text-on-surface">
            {recipient.displayName}
          </p>
        </div>
      </div>

      <label className="block">
        <span className="mb-1.5 block font-label text-[10px] font-black uppercase tracking-widest text-on-surface-variant">
          {t("compose.subject")}
        </span>
        <input
          value={subject}
          onChange={(event) => setSubject(event.target.value)}
          maxLength={120}
          placeholder={t("compose.subjectPlaceholder")}
          className="w-full rounded-lg border border-white/10 bg-surface-container-low/70 px-3 py-2.5 text-body text-on-surface outline-none transition placeholder:text-on-surface-variant/40 focus:border-primary/50"
        />
      </label>

      <label className="block">
        <span className="mb-1.5 block font-label text-[10px] font-black uppercase tracking-widest text-on-surface-variant">
          {t("compose.body")}
        </span>
        <textarea
          value={body}
          onChange={(event) => setBody(event.target.value)}
          maxLength={5000}
          rows={9}
          placeholder={t("compose.bodyPlaceholder")}
          className="w-full resize-y rounded-lg border border-white/10 bg-surface-container-low/70 px-3 py-2.5 text-body leading-relaxed text-on-surface outline-none transition placeholder:text-on-surface-variant/40 focus:border-primary/50"
        />
        <span className="mt-1 block font-label text-[10px] text-on-surface-variant/60">
          {t("reference.hint")}
        </span>
      </label>

      {error && (
        <p className="rounded-lg border border-red-400/20 bg-red-500/10 px-3 py-2 text-label text-red-300">
          {error}
        </p>
      )}

      <div className="flex items-center justify-end gap-2">
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            disabled={sending}
            className="rounded-lg border border-white/10 px-4 py-2 font-label text-[11px] font-black uppercase tracking-widest text-on-surface-variant transition hover:text-on-surface disabled:opacity-40"
          >
            {t("compose.cancel")}
          </button>
        )}
        <button
          type="button"
          onClick={send}
          disabled={!canSend}
          className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 font-label text-[11px] font-black uppercase tracking-widest text-on-primary transition hover:bg-primary-dim disabled:cursor-default disabled:opacity-40"
        >
          <AppIcon name="send" className="text-sm" />
          {sending ? t("compose.sending") : t("compose.send")}
        </button>
      </div>
    </div>
  );
}
