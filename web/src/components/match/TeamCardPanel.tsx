'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { AppIcon } from '@/components/icons/AppIcon';
import { TeamCrest } from '@/components/match/TeamCrest';
import { api, type TeamSummary } from '@/lib/api';
import { useRailCardOptional } from './rail-card-context';

/**
 * The rail's club card.
 *
 * Opened by clicking a team name — the score header or the team sheet in the
 * commentary. It answers "who is this club" without leaving the match, and
 * the one door out is the club page: clicking the name (or "查看球队") goes to
 * `/teams/:id`, which also puts the app in view mode for that club.
 *
 * Deliberately a summary: crest, league, where they sit, and the three facts a
 * neutral reader asks about (manager, ground, support). The squad table and
 * fixture list stay on the club page.
 */
interface CardState {
  /** Which club the payload belongs to; guards against out-of-order fetches. */
  readonly id: number;
  readonly team: TeamSummary | null;
  readonly failed: boolean;
}

export function TeamCardPanel() {
  const t = useTranslations('matchTeamCard');
  const context = useRailCardOptional();
  const teamId = context?.teamId ?? null;
  const [state, setState] = useState<CardState | null>(null);

  useEffect(() => {
    if (!teamId) return;
    let cancelled = false;
    api.teams
      .getSummary(teamId)
      .then((team) => {
        if (!cancelled) setState({ id: teamId, team, failed: false });
      })
      .catch(() => {
        if (!cancelled) setState({ id: teamId, team: null, failed: true });
      });
    return () => {
      cancelled = true;
    };
  }, [teamId]);

  const settled = state && state.id === teamId ? state : null;
  const team = settled?.team ?? null;

  return (
    <div
      className="glass-panel rounded-2xl p-4 flex flex-col gap-3"
      data-testid="team-card"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-headline font-bold text-kicker uppercase tracking-widest text-primary/80 flex items-center gap-2">
          <AppIcon name="shield" className="text-base" />
          {t('title')}
        </h3>
        <button
          type="button"
          onClick={() => context?.closeTeam()}
          aria-label={t('close')}
          title={t('close')}
          className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-white/10 text-on-surface-variant transition-colors hover:border-white/20 hover:text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
        >
          <AppIcon name="close" className="text-sm" />
        </button>
      </div>

      {!settled && (
        <div className="flex flex-col gap-2" aria-busy="true">
          <div className="h-12 w-12 animate-pulse rounded-xl bg-white/[0.06]" />
          <div className="h-3 w-2/3 animate-pulse rounded bg-white/[0.06]" />
          <div className="h-3 w-1/2 animate-pulse rounded bg-white/[0.06]" />
        </div>
      )}

      {settled?.failed && (
        <p className="text-label text-on-surface-variant/70">{t('missing')}</p>
      )}

      {team && <TeamCardContent team={team} />}
    </div>
  );
}

function TeamCardContent({ team }: { team: TeamSummary }) {
  const t = useTranslations('matchTeamCard');
  const locale = useLocale();
  // The rail has no home/away context — a club card is always a neutral read.
  const href = `/${locale}/teams/${team.id}`;
  const standing = team.standing;

  return (
    <>
      <div className="flex items-start gap-3">
        <TeamCrest name={team.name} logo={team.logoUrl} tone="home" size={48} />
        <div className="min-w-0 flex-1">
          <Link
            href={href}
            className="block truncate font-headline text-title font-bold text-on-surface transition-colors hover:text-primary"
          >
            {team.name}
          </Link>
          <div className="mt-0.5 truncate font-label text-kicker uppercase tracking-[0.14em] text-outline">
            {[team.province, team.league?.name].filter(Boolean).join(' · ') || t('noValue')}
          </div>
        </div>
      </div>

      {standing && (
        <div className="grid grid-cols-3 gap-1.5">
          <StatTile label={t('rank')} value={`#${standing.position}`} />
          <StatTile label={t('points')} value={String(standing.points)} />
          <StatTile
            label={t('record')}
            value={t('recordValue', {
              w: standing.wins,
              d: standing.draws,
              l: standing.losses,
            })}
          />
        </div>
      )}

      <div className="border-t border-white/[0.07]" />

      <dl className="flex flex-col gap-1">
        <CardRow label={t('manager')} value={team.manager?.name ?? t('noValue')} />
        <CardRow
          label={t('stadium')}
          value={
            team.stadium
              ? `${team.stadium.name} · ${team.stadium.capacity.toLocaleString()}`
              : t('noValue')
          }
        />
        <CardRow
          label={t('fans')}
          value={team.fans ? team.fans.totalFans.toLocaleString() : t('noValue')}
        />
      </dl>

      <Link
        href={href}
        className="mt-0.5 inline-flex items-center gap-1 self-start font-label text-label font-semibold text-primary transition-colors hover:text-primary/80"
      >
        {t('viewTeam')}
        <AppIcon name="arrow_forward" className="text-sm" />
      </Link>
    </>
  );
}

function StatTile({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-white/[0.06] bg-white/[0.03] px-2 py-1.5 text-center">
      <div className="truncate font-label text-kicker uppercase tracking-[0.12em] text-muted">
        {label}
      </div>
      <div className="truncate font-headline text-label font-bold tabular-nums text-on-surface">
        {value}
      </div>
    </div>
  );
}

function CardRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-2">
      <dt className="shrink-0 font-label text-kicker uppercase tracking-[0.12em] text-muted">
        {label}
      </dt>
      <dd className="min-w-0 truncate text-right font-label text-label font-semibold text-on-surface">
        {value}
      </dd>
    </div>
  );
}
