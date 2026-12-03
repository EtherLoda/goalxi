"use client";

import { AppIcon, type MaterialIconName } from "@/components/icons/AppIcon";
import {
  managerCopy,
  moveCopy,
  transferCopy,
} from "@/lib/league-news-copy";
import { relativeTimeFrom } from "@/lib/relative-time";
import type { LeagueNewsItem } from "@/lib/api";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";

/** Items shown before the reader asks for the rest. */
export const RECENT_EVENTS_DEFAULT_MAX = 5;

interface RecentEventsProps {
  news: LeagueNewsItem[];
  /** Max items shown while collapsed. Defaults to RECENT_EVENTS_DEFAULT_MAX. */
  maxItems?: number;
  /** League id, for the "view all" link to the full news page. */
  leagueId?: number | string;
  /** Total items the server has, shown on the "view all" link. */
  total?: number;
  /** Non-blocking loading state while the feed is fetched in parallel. */
  isLoading?: boolean;
}

type ItemType = LeagueNewsItem["type"];

/**
 * One icon, one accent and one label per item type.
 *
 * Written out in full (rather than `text-${tone}`) because Tailwind only ships
 * classes it can see as literals.
 */
const STYLE: Record<
  ItemType,
  {
    icon: MaterialIconName;
    labelKey: string;
    iconClass: string;
    labelClass: string;
    border: string;
  }
> = {
  TRANSFER: {
    icon: "swap_horiz",
    labelKey: "types.transfer",
    iconClass: "bg-secondary/10 text-secondary",
    labelClass: "text-secondary",
    border: "border-l-secondary",
  },
  NEW_MANAGER: {
    icon: "person_add",
    labelKey: "types.managerChange",
    iconClass: "bg-primary/10 text-primary",
    labelClass: "text-primary",
    border: "border-l-primary",
  },
  PROMOTION: {
    icon: "north",
    labelKey: "types.promotion",
    iconClass: "bg-primary/10 text-primary",
    labelClass: "text-primary",
    border: "border-l-primary",
  },
  RELEGATION: {
    icon: "south",
    labelKey: "types.relegation",
    iconClass: "bg-error/10 text-error",
    labelClass: "text-error",
    border: "border-l-error",
  },
};

export default function RecentEvents({
  news,
  maxItems = RECENT_EVENTS_DEFAULT_MAX,
  leagueId,
  total,
  isLoading = false,
}: RecentEventsProps) {
  const t = useTranslations("league.recentEvents");
  const locale = useLocale();
  const now = new Date();
  const hasNews = news.length > 0;
  const canExpand = Boolean(leagueId) && news.length > maxItems;
  const visible = news.slice(0, maxItems);

  return (
    <section className="space-y-2.5">
      <div className="flex items-center justify-between px-1">
        <div className="flex items-center gap-2">
          <span className="font-label text-[10px] font-black uppercase tracking-[0.3em] text-primary">
            {t("title")}
          </span>
          {hasNews && (
            <span className="font-label text-[9px] font-black uppercase tracking-widest text-on-surface-variant/60">
              · {total ?? news.length}
            </span>
          )}
        </div>
        {leagueId && (
          <Link
            href={`/${locale}/league/${leagueId}/news`}
            className="inline-flex items-center gap-0.5 font-label text-[10px] font-black uppercase tracking-[0.2em] text-on-surface-variant/70 transition-colors hover:text-primary"
          >
            {t("more")}
            <AppIcon name="chevron_right" className="text-[14px]" />
          </Link>
        )}
      </div>

      {isLoading && !hasNews ? (
        <div className="glass-panel rounded-2xl p-6 flex items-center justify-center">
          <AppIcon
            name="progress_activity"
            className="text-2xl text-primary animate-spin"
          />
        </div>
      ) : hasNews ? (
        <div className="space-y-1.5">
          {visible.map((item) => (
            <NewsCard key={item.id} item={item} now={now} />
          ))}
          {canExpand && (
            <Link
              href={`/${locale}/league/${leagueId}/news`}
              className="flex w-full items-center justify-center gap-1 rounded-xl bg-white/[0.04] py-1.5 font-label text-[10px] font-black uppercase tracking-[0.2em] text-on-surface-variant transition-colors hover:bg-white/[0.08] hover:text-on-surface"
            >
              {t("viewAll", { count: total ?? news.length })}
              <AppIcon name="arrow_forward" className="text-[14px]" />
            </Link>
          )}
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

/**
 * One news item. Shared by the league page's preview list and the full
 * news page, so both read the same.
 */
export function NewsCard({ item, now }: { item: LeagueNewsItem; now: Date }) {
  const t = useTranslations("league.recentEvents");
  const locale = useLocale();
  const style = STYLE[item.type];
  return (
    <article
      className={`glass-panel rounded-xl border-l-2 px-3 py-2 transition-colors hover:border-white/15 ${style.border}`}
    >
      <div className="mb-1 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <div
            className={`flex h-5 w-5 items-center justify-center rounded-md ${style.iconClass}`}
          >
            <AppIcon name={style.icon} className="text-[13px]" />
          </div>
          <span
            className={`font-headline text-[9px] font-black uppercase tracking-[0.22em] ${style.labelClass}`}
          >
            {t(style.labelKey)}
          </span>
          {item.transferKind && (
            <span className="rounded bg-white/[0.06] px-1.5 py-0 font-label text-[9px] text-on-surface-variant">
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

      <p className="font-body text-xs leading-snug text-on-surface-variant">
        <NewsSentence item={item} locale={locale} t={t} />
      </p>
    </article>
  );
}

/**
 * The sentence, worded and linked per type.
 *
 * Tags rather than string interpolation: every name here has a page (player,
 * club, league, manager), and a name you cannot click in a news feed is a name
 * you have to go and look up by hand.
 */
function NewsSentence({
  item,
  locale,
  t,
}: {
  item: LeagueNewsItem;
  locale: string;
  t: ReturnType<typeof useTranslations>;
}): ReactNode {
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

  if (item.type === "TRANSFER") {
    const copy = transferCopy(item, locale, {
      player: t("transfer.fallbackPlayer"),
      team: t("transfer.fallbackTeam"),
      amount: t("transfer.fallbackAmount"),
    });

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

  if (item.type === "NEW_MANAGER") {
    const copy = managerCopy(item, locale, {
      team: t("manager.fallbackTeam"),
      manager: t("manager.fallbackManager"),
    });

    return t.rich(copy.templateKey, {
      teamName: copy.teamName,
      managerName: copy.managerName,
      team: tag(copy.teamHref),
      manager: tag(copy.managerHref),
    });
  }

  const copy = moveCopy(item, locale, {
    team: t("move.fallbackTeam"),
    league: t("move.fallbackLeague"),
  });

  return t.rich(copy.templateKey, {
    teamName: copy.teamName,
    fromLeagueName: copy.fromLeagueName,
    team: tag(copy.teamHref),
    league: tag(copy.leagueHref),
  });
}
