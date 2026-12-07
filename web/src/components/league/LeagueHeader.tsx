"use client";

import { useTranslations } from "next-intl";
import Link from "next/link";
import { clsx } from "clsx";
import { api, type LeagueContext, type LeagueNeighbour } from "@/lib/api";
import { LEAGUE_CACHE_TTL, prefetchCached } from "@/lib/client-cache";

interface LeagueHeaderProps {
  leagueName: string;
  season: number;
  /**
   * Current MATCHDAY (1-based) within the season, not the matchweek.
   * A matchweek holds three matchdays, so "第 1 / 10 轮" was counting weeks
   * into a slot labelled as rounds.
   */
  matchweek: number;
  /** Total matchdays in the season. */
  totalMatchweeks: number;
  /** Matchdays already finished, for the progress bar. */
  matchdaysPlayed?: number;
  /** Locale for menu hrefs. */
  locale: string;
  /**
   * Pyramid position + neighbours. Absent while loading, in which case the
   * navigation strip stays out of the layout rather than rendering a row of
   * dead arrows.
   */
  context?: LeagueContext | null;
}

/**
 * League hero header shown above the main league content.
 *
 * Three bands, in the order a reader needs them: what this league is (meta
 * line + name), where it sits in the pyramid, and how far the season has run.
 * The previous version split the same facts across a left block and a
 * right-aligned block that ended up floating in the middle of the card.
 */
export default function LeagueHeader({
  leagueName,
  season,
  matchweek,
  totalMatchweeks,
  locale,
  context,
}: LeagueHeaderProps) {
  const t = useTranslations();
  const tier = context?.league.tier;
  const tierTitle =
    tier && tier >= 1 && tier <= 4
      ? t(`league.tierTitles.${tier}` as "league.tierTitles.1")
      : null;
  const displayTitle = tierTitle ? `${leagueName} · ${tierTitle}` : leagueName;

  return (
    <header className="relative overflow-hidden glass-panel rounded-2xl px-6 py-5">
      <div className="relative z-10">
        {/* Band 1 — identity. One muted meta line, then the name. */}
        <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-label text-[10px] font-black uppercase tracking-[0.24em] text-on-surface-variant/70">
          <span className="text-primary">{t("league.hero.kicker")}</span>
          <Dot />
          <span className="tabular-nums">{t("league.hero.season", { season })}</span>
          <Dot />
          <span className="tabular-nums">
            {t("league.hero.round", { round: matchweek, total: totalMatchweeks })}
          </span>
        </p>

        <h1 className="mt-1.5 font-headline text-2xl md:text-3xl font-black tracking-tight text-on-surface leading-none">
          {displayTitle}
        </h1>

        {/* Band 2 — the pyramid strip. */}
        <LeagueNav context={context} locale={locale} />
      </div>
    </header>
  );
}

function Dot() {
  return (
    <span aria-hidden className="text-on-surface-variant/30">
      ·
    </span>
  );
}

/**
 * The pyramid strip.
 *
 * Always renders all four solid grey directional triangles (up, down, left, right)
 * in a single compact row with no button text. Unavailable directions (e.g. left
 * and down on IV.1, or up/left/right on I.1) remain visible in place as disabled,
 * non-clickable triangles.
 */
function LeagueNav({
  context,
  locale,
}: {
  context?: LeagueContext | null;
  locale: string;
}) {
  const t = useTranslations();

  const href = (target: LeagueNeighbour) => `/${locale}/league/${target.id}`;
  const prefetchNeighbour = (target: LeagueNeighbour | null | undefined) => {
    if (!target) return;
    prefetchCached(
      `league:overview:${target.id}`,
      () => api.leagues.getOverview(target.id),
      LEAGUE_CACHE_TTL.overview,
    );
  };

  if (!context) return null;

  const directions: Array<{
    key: TriangleDirection;
    target: LeagueNeighbour | null | undefined;
    hint: string;
    fallbackAria: string;
  }> = [
    {
      key: "up",
      target: context.up,
      hint: t("league.nav.up"),
      fallbackAria: t("league.nav.up"),
    },
    {
      key: "down",
      target: context.down,
      hint: t("league.nav.down"),
      fallbackAria: t("league.nav.down"),
    },
    {
      key: "left",
      target: context.prev,
      hint: t("league.nav.prev"),
      fallbackAria: t("league.nav.prevShort"),
    },
    {
      key: "right",
      target: context.next,
      hint: t("league.nav.next"),
      fallbackAria: t("league.nav.nextShort"),
    },
  ];

  return (
    <nav
      aria-label={t("league.nav.label")}
      className="mt-4 flex flex-wrap items-center gap-2"
    >
      <div className="inline-flex items-center gap-0.5 rounded-xl bg-white/[0.04] p-1">
        {directions.map(({ key, target, hint, fallbackAria }) => (
          <DirectionTriangleButton
            key={key}
            direction={key}
            href={target ? href(target) : null}
            onPrefetch={() => prefetchNeighbour(target)}
            hint={
              target
                ? `${hint} (${t("league.nav.goTo", {
                    tier: target.tier,
                    n: target.tierDivision,
                  })})`
                : hint
            }
            ariaLabel={
              target
                ? t("league.nav.goTo", {
                    tier: target.tier,
                    n: target.tierDivision,
                  })
                : fallbackAria
            }
          />
        ))}
      </div>
    </nav>
  );
}

type TriangleDirection = "up" | "down" | "left" | "right";

const TRIANGLE_POINTS: Record<TriangleDirection, string> = {
  up: "5,1.5 9.2,8.5 0.8,8.5",
  down: "0.8,1.5 9.2,1.5 5,8.5",
  left: "8.5,0.8 8.5,9.2 1.5,5",
  right: "1.5,0.8 1.5,9.2 8.5,5",
};

const STEP_BASE =
  "inline-flex h-6 w-6 items-center justify-center rounded-lg transition-colors";

function SolidTriangle({ direction }: { direction: TriangleDirection }) {
  return (
    <svg
      viewBox="0 0 10 10"
      className="h-2.5 w-2.5"
      fill="currentColor"
      aria-hidden="true"
    >
      <polygon points={TRIANGLE_POINTS[direction]} />
    </svg>
  );
}

function DirectionTriangleButton({
  direction,
  href,
  hint,
  ariaLabel,
  onPrefetch,
}: {
  direction: TriangleDirection;
  href: string | null;
  hint: string;
  ariaLabel: string;
  onPrefetch?: () => void;
}) {
  if (!href) {
    return (
      <button
        type="button"
        disabled
        aria-label={ariaLabel}
        title={hint}
        className={clsx(STEP_BASE, "cursor-not-allowed text-outline/25")}
      >
        <SolidTriangle direction={direction} />
      </button>
    );
  }

  return (
    <Link
      href={href}
      title={hint}
      aria-label={ariaLabel}
      onMouseEnter={onPrefetch}
      onFocus={onPrefetch}
      className={clsx(
        STEP_BASE,
        "text-on-surface-variant/75 hover:bg-white/10 hover:text-on-surface",
      )}
    >
      <SolidTriangle direction={direction} />
    </Link>
  );
}
