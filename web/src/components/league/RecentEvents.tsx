"use client";

import { AppIcon } from "@/components/icons/AppIcon";
import { relativeTimeFrom } from "@/lib/relative-time";
import { transferCopy } from "@/lib/league-news-copy";
import type { LeagueNewsItem } from "@/lib/api";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";

interface RecentEventsProps {
  news: LeagueNewsItem[];
}

export default function RecentEvents({ news }: RecentEventsProps) {
  const t = useTranslations("league.recentEvents");
  const locale = useLocale();
  const now = new Date();
  const hasNews = news.length > 0;

  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between px-1">
        <div className="flex items-center gap-2">
          <span className="font-label text-[10px] font-black uppercase tracking-[0.3em] text-primary">
            {t("title")}
          </span>
          {hasNews && (
            <span className="font-label text-[9px] font-black uppercase tracking-widest text-on-surface-variant/60">
              · {news.length}
            </span>
          )}
        </div>
      </div>

      {hasNews ? (
        <div className="space-y-2.5">
          {news.map((item) => (
            <article
              key={item.id}
              className="glass-panel rounded-2xl border-l-2 border-l-secondary p-4 transition-colors hover:border-white/15"
            >
              <div className="mb-2 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <div className="flex h-6 w-6 items-center justify-center rounded-lg bg-secondary/10 text-secondary">
                    <AppIcon name="swap_horiz" className="text-[14px]" />
                  </div>
                  <span className="font-headline text-[9px] font-black uppercase tracking-[0.25em] text-secondary">
                    {t("types.transfer")}
                  </span>
                  {item.transferKind && (
                    <span className="rounded bg-white/[0.06] px-1.5 py-0.5 font-label text-[9px] text-on-surface-variant">
                      {t(`transfer.kind.${item.transferKind}`)}
                    </span>
                  )}
                </div>
                <time
                  dateTime={item.date}
                  className="shrink-0 whitespace-nowrap font-label text-[9px] text-on-surface-variant/70"
                >
                  {relativeTimeFrom(item.date, now, locale)}
                </time>
              </div>

              <p className="font-body text-xs leading-relaxed text-on-surface-variant">
                {renderTransferSentence({ item, locale, t })}
              </p>
            </article>
          ))}
        </div>
      ) : (
        <div className="glass-panel rounded-2xl p-10 text-center">
          <div className="mb-3 inline-flex h-14 w-14 items-center justify-center rounded-2xl border border-white/10 bg-white/5">
            <AppIcon
              name="inbox"
              className="text-3xl text-on-surface-variant/40"
            />
          </div>
          <p className="mb-1 font-headline text-sm font-bold text-on-surface">
            {t("emptyTitle")}
          </p>
          <p className="mx-auto max-w-[220px] font-body text-[11px] leading-relaxed text-on-surface-variant/70">
            {t("emptyHint")}
          </p>
        </div>
      )}
    </section>
  );
}

function renderTransferSentence({
  item,
  locale,
  t,
}: {
  item: LeagueNewsItem;
  locale: string;
  t: ReturnType<typeof useTranslations>;
}): ReactNode {
  const copy = transferCopy(item, locale, {
    player: t("transfer.fallbackPlayer"),
    team: t("transfer.fallbackTeam"),
    amount: t("transfer.fallbackAmount"),
  });

  // Tags rather than string interpolation: the player and both clubs have
  // pages, and a name you cannot click in a news feed is a name you have to
  // go and look up by hand.
  const linkClass =
    "text-on-surface underline decoration-white/25 underline-offset-2 transition-colors hover:text-primary hover:decoration-primary/50";

  const tag = (href?: string) =>
    function NewsName(chunks: ReactNode) {
      return href ? (
        <Link href={href} className={linkClass}>
          {chunks}
        </Link>
      ) : (
        <span className="text-on-surface">{chunks}</span>
      );
    };

  return t.rich(copy.templateKey, {
    playerName: copy.playerName,
    fromName: copy.fromName,
    toName: copy.toName,
    amount: copy.amount,
    player: tag(copy.playerHref),
    from: tag(copy.fromHref),
    to: tag(copy.toHref),
  });
}
