"use client";

import { AppIcon, type MaterialIconName } from "@/components/icons/AppIcon";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { clsx } from "clsx";
import type { LeagueContext, LeagueNeighbour } from "@/lib/api";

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
  matchdaysPlayed,
  locale,
  context,
}: LeagueHeaderProps) {
  const t = useTranslations();

  // Played/total, not current/total: a progress bar that counts the
  // matchday you are ON shows 1/30 before a single ball is kicked.
  const played = matchdaysPlayed ?? Math.max(0, matchweek - 1);
  const progressPct = Math.min(
    100,
    Math.round((played / Math.max(1, totalMatchweeks)) * 100),
  );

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
          {leagueName}
        </h1>

        {/* Band 2 — the pyramid strip. */}
        <LeagueNav context={context} locale={locale} />

        {/* Band 3 — the season meter. */}
        <div className="mt-4">
          <div className="flex items-baseline justify-between gap-3">
            <span className="font-label text-[10px] font-black uppercase tracking-[0.2em] text-on-surface-variant/60 tabular-nums">
              {t("league.hero.completed", {
                completed: played,
                total: totalMatchweeks,
              })}
            </span>
            <span className="font-headline text-sm font-black tabular-nums text-primary leading-none">
              {progressPct}%
            </span>
          </div>
          <div
            className="mt-2 h-1 w-full overflow-hidden rounded-full bg-white/5"
            role="progressbar"
            aria-valuenow={progressPct}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div
              className="h-full rounded-full bg-primary shadow-[0_0_10px_rgba(0,228,121,0.5)] transition-[width] duration-500"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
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
 * Sideways moves (siblings inside one tier) are paged with a compact ‹ n ›
 * control — and hidden outright when the tier only holds one division, which
 * is the common case. Vertical moves are worded ("第 1 级") because a bare
 * arrow does not say whether it climbs or drops.
 *
 * Disabled steps are dropped rather than greyed: at the top of the pyramid
 * there is nothing above, and a dead "▲ 上级" chip only invites a click.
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

  if (!context) return null;

  const { league, divisionsInTier } = context;
  const canPage = divisionsInTier > 1;
  const positionLabel =
    divisionsInTier > 1
      ? t("league.nav.position", {
          tier: league.tier,
          division: league.tierDivision,
          total: divisionsInTier,
        })
      : `${t("league.nav.tier", { tier: league.tier })} · ${t(
          "league.nav.division",
          { n: league.tierDivision },
        )}`;

  return (
    <nav
      aria-label={t("league.nav.label")}
      className="mt-4 flex flex-wrap items-center gap-2"
    >
      <div className="flex items-center gap-1 rounded-xl bg-white/[0.04] p-1">
        {canPage && (
          <PageArrow
            href={context.prev ? href(context.prev) : null}
            icon="arrow_back"
            hint={t("league.nav.prev")}
            ariaLabel={
              context.prev
                ? t("league.nav.goTo", {
                    tier: context.prev.tier,
                    n: context.prev.tierDivision,
                  })
                : t("league.nav.prevShort")
            }
          />
        )}

        <span className="px-2 font-label text-[10px] font-black uppercase tracking-[0.16em] text-on-surface-variant tabular-nums">
          {positionLabel}
        </span>

        {canPage && (
          <PageArrow
            href={context.next ? href(context.next) : null}
            icon="arrow_forward"
            hint={t("league.nav.next")}
            ariaLabel={
              context.next
                ? t("league.nav.goTo", {
                    tier: context.next.tier,
                    n: context.next.tierDivision,
                  })
                : t("league.nav.nextShort")
            }
          />
        )}
      </div>

      {(context.up || context.down) && (
        <div className="flex items-center gap-1">
          {context.up && (
            <TierStep
              href={href(context.up)}
              icon="expand_less"
              label={t("league.nav.tier", { tier: context.up.tier })}
              hint={t("league.nav.up")}
              ariaLabel={t("league.nav.goTo", {
                tier: context.up.tier,
                n: context.up.tierDivision,
              })}
            />
          )}
          {context.down && (
            <TierStep
              href={href(context.down)}
              icon="expand_more"
              label={t("league.nav.tier", { tier: context.down.tier })}
              hint={t("league.nav.down")}
              ariaLabel={t("league.nav.goTo", {
                tier: context.down.tier,
                n: context.down.tierDivision,
              })}
            />
          )}
        </div>
      )}
    </nav>
  );
}

const STEP_BASE =
  "inline-flex h-7 items-center justify-center rounded-lg font-label text-[10px] font-black uppercase tracking-[0.14em] tabular-nums transition-colors";

/** ‹ › inside the pager. Keeps its footprint when disabled so the row holds. */
function PageArrow({
  href,
  icon,
  hint,
  ariaLabel,
}: {
  href: string | null;
  icon: MaterialIconName;
  hint: string;
  ariaLabel: string;
}) {
  if (!href) {
    return (
      <span
        aria-disabled="true"
        title={hint}
        className={clsx(STEP_BASE, "w-6 text-outline/30 cursor-not-allowed")}
      >
        <AppIcon name={icon} className="text-[16px]" />
      </span>
    );
  }

  return (
    <Link
      href={href}
      title={hint}
      aria-label={ariaLabel}
      className={clsx(
        STEP_BASE,
        "w-6 text-on-surface-variant hover:bg-white/10 hover:text-on-surface",
      )}
    >
      <AppIcon name={icon} className="text-[16px]" />
    </Link>
  );
}

/** ▲ ▼ with the tier number spelled out — an arrow alone is ambiguous. */
function TierStep({
  href,
  icon,
  label,
  hint,
  ariaLabel,
}: {
  href: string;
  icon: MaterialIconName;
  label: string;
  hint: string;
  ariaLabel: string;
}) {
  return (
    <Link
      href={href}
      title={hint}
      aria-label={ariaLabel}
      className={clsx(
        STEP_BASE,
        "gap-1 bg-white/[0.04] px-2 text-on-surface-variant",
        "hover:bg-white/[0.08] hover:text-on-surface",
      )}
    >
      <AppIcon name={icon} className="text-[14px]" />
      <span className="hidden sm:inline">{label}</span>
    </Link>
  );
}
