'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useMemo } from 'react';
import type { ReactNode } from 'react';
import { AppIcon } from '@/components/icons/AppIcon';
import { SpecialtyIcon } from '@/components/player/SpecialtyIcon';
import { PlayerCardBadges } from '@/components/player/PlayerCardBadges';
import { PlayerInjuryIcon } from '@/components/player/PlayerInjuryIcon';
import { Tooltip } from '@/components/ui/Tooltip';
import { splitClubTenure } from '@/lib/club-tenure';
import { formatDate } from '@/lib/format-datetime';
import { getSpecialtyLabel, getSpecialtyTierTextClass } from '@/lib/specialties';
import { displayPlayerName } from '@/lib/player-name';
import type { Player } from '@/lib/api';
import { initialsOf, MetaCell } from './player-profile-primitives';

interface PlayerIdentityProps {
  player: Player;
  locale: string;
  /** Rendered as a link when set; the profile page leaves it unset (you are already there). */
  nameHref?: string;
  /** Jersey tint for the avatar wash. Falls back to the club green. */
  accentColor?: string | null;
  /** Club name supplied by the screen when the payload has no joined team relation. */
  clubName?: string | null;
  /** Position / transfer / youth chips, supplied by the screen that knows which matter. */
  chips?: ReactNode;
  /** Where the club chip should navigate. Omitted = rendered as plain text. */
  clubHref?: string;
  /** Right-aligned action cluster. */
  actions?: ReactNode;
  /** Compact layout for narrow sidebars (e.g. transfer market detail pane): places the meta strip full-width below the header so cells do not clip. */
  compact?: boolean;
  /** Whether to show the mother-club wage discount badge next to the wage. Defaults to true. */
  showWageDiscount?: boolean;
  /** Whether to show joined-at and time-at-club cells. Defaults to true. */
  showClubTenure?: boolean;
}

/**
 * The player header: portrait, name, specialty, chips and the four-cell meta
 * strip. Shared by the squad detail pane and the full profile page so a player
 * cannot look like two different people depending on which screen you opened.
 */
export function PlayerIdentity({
  player,
  locale,
  nameHref,
  accentColor,
  chips,
  actions,
  clubHref,
  clubName,
  compact = false,
  showWageDiscount = true,
  showClubTenure = true,
}: PlayerIdentityProps) {
  const t = useTranslations();
  const lang: 'en' | 'zh' = locale === 'en' ? 'en' : 'zh';
  const accent = accentColor ?? '#00e479';
  const shownName = displayPlayerName(player, locale);
  const initials = useMemo(
    () => initialsOf(player.name, player.latinName),
    [player.name, player.latinName],
  );
  // PWI is derived server-side, so any payload that forgets to compute it
  // arrives with 0/undefined. Print an em dash instead of a confident zero:
  // a real PWI can never be 0 (it is a power curve over skills >= 1).
  const overall = player.overall || player.pwi || 0;
  const clubLabel = clubName ?? player.teamName ?? t('player_profile.freeAgent');
  const tenure =
    player.teamId != null && player.daysAtClub != null
      ? splitClubTenure(player.daysAtClub)
      : null;
  const joinedDateLabel =
    player.teamId != null && player.joinedAt
      ? formatDate(player.joinedAt, { locale, timeZone: 'UTC' })
      : null;
  const showClubTenureRow = showClubTenure && Boolean(joinedDateLabel || tenure);

  const nameClass =
    'font-headline text-2xl font-black leading-none tracking-tight text-on-surface';

  const headerInfo = (
    <div className="flex min-w-0 flex-1 flex-col gap-tight">
      <div className="flex flex-wrap items-center gap-tight">
        {nameHref ? (
          <Link
            href={nameHref}
            className={`${nameClass} transition-colors duration-quick hover:text-primary`}
          >
            {shownName}
          </Link>
        ) : (
          <h1 className={nameClass}>{shownName}</h1>
        )}
        {player.shirtNumber != null ? (
          <span className="font-headline text-2xl font-black leading-none tabular-nums text-on-surface-variant">
            #{player.shirtNumber}
          </span>
        ) : null}
        <PlayerInjuryIcon player={player} />
        <PlayerCardBadges player={player} tooltipSide="bottom" size={18} />
        {/* The id is the only stable way for a player to say "this one" in a
            support request or to a friend; the name is not unique. */}
        <span
          aria-label={`${t('player_profile.playerId')} ${player.id}`}
          className="rounded-md border border-white/[0.08] bg-white/[0.03] px-1.5 py-0.5 font-label text-kicker font-bold tabular-nums tracking-[0.04em] text-outline"
        >
          #{player.id}
        </span>
        {player.coreSpecialty ? (
          <span
            className={`inline-flex items-center gap-micro font-label text-label font-bold ${getSpecialtyTierTextClass(player.coreSpecialtyTier)}`}
          >
            <SpecialtyIcon code={player.coreSpecialty} tier={player.coreSpecialtyTier} size="md" />
            {getSpecialtyLabel(player.coreSpecialty, lang)}
          </span>
        ) : null}
      </div>

      {/* The club is part of who the player is, not decoration: it sits in
          the chip row so "which team does he play for" is answerable without
          opening the squad list. */}
      <div className="flex flex-wrap items-center gap-tight">
        <span className="inline-flex items-center gap-micro rounded-full border border-white/[0.08] bg-white/[0.04] px-tight py-micro font-label text-kicker">
          <span className="uppercase tracking-[0.08em] text-outline">
            {t('player_profile.club')}
          </span>
          {clubHref ? (
            <Link
              href={clubHref}
              className="font-bold text-on-surface transition-colors duration-quick hover:text-primary"
            >
              {clubLabel}
            </Link>
          ) : (
            <span className="font-bold text-on-surface">{clubLabel}</span>
          )}
        </span>
        {player.isMotherClub ? (
          <Tooltip
            label={
              showWageDiscount
                ? t('player_profile.motherClubWageDiscount')
                : t('player_profile.motherClub')
            }
          >
            <span className="inline-flex items-center justify-center text-rose-500">
              <AppIcon
                name="favorite"
                fill
                stroke="none"
                size={15}
                label={t('player_profile.motherClub')}
              />
            </span>
          </Tooltip>
        ) : null}
        {chips}
      </div>
    </div>
  );

  const metaStrip = (
    <div
      className={
        compact
          ? 'grid grid-cols-3 gap-x-tight gap-y-tight border-t border-outline-variant/25 pt-tight'
          : 'mt-tight grid grid-cols-3 gap-x-gutter gap-y-tight'
      }
    >
      <MetaCell label={t('squad.age')}>
        {t('common.ageFormat', { y: player.age, d: player.ageDays })}
      </MetaCell>
      <MetaCell label={t('squad.wage')}>
        <span className="inline-flex items-center gap-1.5 text-secondary">
          <span>
            {t('common.currencySymbol')}
            {(player.currentWage || 0).toLocaleString()}
          </span>
          {showWageDiscount && player.isMotherClub ? (
            <Tooltip label={t('player_profile.motherClubWageDiscount')}>
              <span className="rounded bg-primary/15 px-1 py-0.5 font-label text-[10px] font-bold leading-none text-primary">
                -10%
              </span>
            </Tooltip>
          ) : null}
        </span>
      </MetaCell>
      <MetaCell label={t('squad.overall')}>
        <span className="text-primary">
          {overall > 0 ? overall.toLocaleString() : '—'}
        </span>
      </MetaCell>
      {showClubTenureRow ? (
        <>
          <MetaCell label={t('player_profile.joinedAt')}>
            <span className="tabular-nums text-on-surface">
              {joinedDateLabel ?? '—'}
            </span>
          </MetaCell>
          <MetaCell label={t('player_profile.timeAtClub')}>
            {tenure ? (
              tenure.seasons > 0 ? (
                <Tooltip
                  label={t('player_profile.tenureTotalDays', {
                    days: tenure.totalDays,
                  })}
                >
                  <span className="tabular-nums text-on-surface">
                    {t('player_profile.tenureSeasonsDays', {
                      s: tenure.seasons,
                      d: tenure.days,
                    })}
                  </span>
                </Tooltip>
              ) : (
                <span className="tabular-nums text-on-surface">
                  {t('player_profile.tenureDays', { d: tenure.days })}
                </span>
              )
            ) : (
              '—'
            )}
          </MetaCell>
        </>
      ) : null}
    </div>
  );

  if (compact) {
    return (
      <div className="flex flex-col gap-tight p-panel">
        <div className="flex items-start gap-tight">
          <div
            className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border border-white/[0.08] font-headline text-xl font-black text-on-surface"
            style={{ background: `linear-gradient(135deg, ${accent}26, ${accent}0a)` }}
            aria-hidden="true"
          >
            {initials}
          </div>
          {headerInfo}
          {actions ? <div className="flex shrink-0 items-center gap-tight">{actions}</div> : null}
        </div>
        {metaStrip}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-gutter p-panel sm:flex-row sm:items-start">
      <div
        className="flex h-24 w-24 shrink-0 items-center justify-center rounded-2xl border border-white/[0.08] font-headline text-3xl font-black text-on-surface"
        style={{ background: `linear-gradient(135deg, ${accent}26, ${accent}0a)` }}
        aria-hidden="true"
      >
        {initials}
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-tight">
        {headerInfo}
        {metaStrip}
      </div>

      {actions ? <div className="flex shrink-0 items-center gap-tight">{actions}</div> : null}
    </div>
  );
}
