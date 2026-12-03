'use client';

import { use, useEffect, useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { AppIcon } from '@/components/icons/AppIcon';
import { TeamCrest } from '@/components/match/TeamCrest';
import { GlassPanel } from '@/components/ui/GlassPanel';
import { KickerLabel } from '@/components/ui/KickerLabel';
import { api, type TeamSummary, type VisitList } from '@/lib/api';
import { formatFoundedDate } from '@/lib/format-datetime';
import { getMoraleTierInfo } from '@/lib/morale';
import { useGameStore } from '@/stores/gameStore';
import { VisitTracker } from '@/components/visits/VisitTracker';
import { VisitorsPanel } from '@/components/visits/VisitorsPanel';

interface PageProps {
  params: Promise<{ locale: string; id: string }>;
}

/**
 * Public club page — read-only by design (plan §4.1).
 *
 * It answers "who is this club and how are they doing", and nothing
 * else: no squad table, no fixture list, no actions. Those already live
 * on the dashboard and the league page, and duplicating them here is how
 * this page turned into a second dashboard the last time it was built.
 */
export default function TeamPublicPage({ params }: PageProps) {
  const resolved = use(params);
  const locale = resolved.locale;
  const teamId = resolved.id;
  const t = useTranslations('team_profile');

  // A club page always describes exactly one club. If that club is not the
  // signed-in manager's, the app has to be in view mode for it — otherwise
  // the sidebar keeps advertising *my* club: 球场 would open my ground (with
  // my 重命名 / 球场工程 controls) while the page behind it is someone else's,
  // and 球队档案 / 经理档案 would point back at me too.
  //
  // `/dashboard?team=` and `/matches?team=` already establish view mode this
  // way; the club page was the one entry point that didn't, so a manager who
  // landed here directly (bookmark, visit log, a friend's link) kept their
  // own club in the nav.
  const myTeamId = useGameStore((s) => s.teamId);
  const setViewTeam = useGameStore((s) => s.setViewTeam);

  useEffect(() => {
    // `myTeamId` is empty until AuthContext hydrates; guessing before then
    // would flag every page as "someone else's".
    const numericTeamId = teamId ? Number(teamId) : null;
    if (!numericTeamId || !Number.isFinite(numericTeamId) || !myTeamId) return;
    const next = numericTeamId === myTeamId ? null : numericTeamId;
    if (useGameStore.getState().viewTeamId !== next) setViewTeam(next);
  }, [teamId, myTeamId, setViewTeam]);

  const [result, setResult] = useState<{
    id: string;
    data?: TeamSummary;
    visits?: VisitList | null;
    academy?: { id: number; name: string } | null;
    failed?: boolean;
  } | null>(null);
  const tAcademy = useTranslations('youth.academy.public');

  useEffect(() => {
    if (!teamId) return;

    let cancelled = false;

    Promise.all([
      api.teams.getSummary(teamId),
      // Visitors are decoration: a Redis outage must not blank the page.
      api.visits.list(`team`, teamId).catch(() => null),
      // Decoration too: a club without an academy (or a failing call) just
      // hides the row.
      api.academy
        .publicViewByTeam(teamId)
        .then((res) => (res.academy ? { id: res.academy.id, name: res.academy.name } : null))
        .catch(() => null),
    ])
      .then(([data, visits, academy]) => {
        if (!cancelled) setResult({ id: teamId, data, visits, academy });
      })
      .catch(() => {
        if (!cancelled) setResult({ id: teamId, failed: true });
      });

    return () => {
      cancelled = true;
    };
  }, [teamId]);

  const settled = result && result.id === teamId ? result : null;

  if (settled?.failed) {
    return (
      <div className="mx-auto w-full max-w-[720px] p-4 md:p-6">
        <GlassPanel>
          <div className="flex flex-col items-center gap-3 px-6 py-14 text-center">
            <AppIcon name="shield" className="text-4xl text-outline" />
            <p className="font-headline text-title font-black text-on-surface">
              {t('notFound')}
            </p>
            <p className="max-w-[36ch] text-label text-on-surface-variant">
              {t('notFoundHint')}
            </p>
          </div>
        </GlassPanel>
      </div>
    );
  }

  if (!settled?.data) {
    return (
      <div className="mx-auto w-full max-w-[720px] p-4 md:p-6">
        <GlassPanel>
          <div className="flex animate-pulse items-center gap-5 px-5 py-5">
            <div className="h-20 w-20 rounded-2xl bg-white/[0.05]" />
            <div className="flex-1 space-y-3">
              <div className="h-6 w-44 rounded bg-white/[0.05]" />
              <div className="h-4 w-60 rounded bg-white/[0.04]" />
            </div>
          </div>
        </GlassPanel>
      </div>
    );
  }

  const team = settled.data;
  const visits = settled.visits ?? null;

  return (
    <div className="mx-auto flex w-full max-w-[720px] flex-col gap-gutter p-4 md:p-6">
      <GlassPanel>
        <div className="flex flex-col gap-5 px-5 py-5 sm:flex-row sm:items-start">
          <TeamCrest name={team.name} logo={team.logoUrl} tone="home" size={80} />

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-headline text-2xl font-black tracking-tight text-on-surface">
                {team.name}
              </h1>
              <span className="rounded-md border border-white/[0.08] bg-white/[0.03] px-1.5 py-0.5 font-label text-kicker font-bold tabular-nums text-outline">
                {team.shortCode}
              </span>
            </div>

            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-label text-on-surface-variant">
              {team.league ? (
                <Link
                  href={`/${locale}/league/${team.league.id}`}
                  className="font-bold text-primary hover:underline"
                >
                  {team.league.name}
                </Link>
              ) : (
                <span>{t('noLeague')}</span>
              )}
              {team.province ? <span>· {team.province}</span> : null}
              {(() => {
                const founded = formatFoundedDate(
                  team.managerSince,
                  team.foundedYear,
                  { locale },
                );
                return founded ? (
                  <span>
                    · {t('founded')} {founded}
                  </span>
                ) : null;
              })()}
            </div>
          </div>

        </div>
      </GlassPanel>

      <GlassPanel>
        <div className="px-5 py-4">
          <KickerLabel>{t('profile')}</KickerLabel>

          <dl className="mt-3 grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
            <div>
              <dt className="text-kicker text-on-surface-variant">
                {t('manager')}
              </dt>
              <dd className="mt-0.5 text-label font-bold text-on-surface">
                {team.manager ? (
                  <Link
                    href={`/${locale}/managers/${team.manager.id}`}
                    className="text-primary hover:underline"
                  >
                    {team.manager.name ?? t('unknownManager')}
                  </Link>
                ) : (
                  <span className="font-normal text-on-surface-variant">
                    {t('noManager')}
                  </span>
                )}
              </dd>
            </div>

            <div>
              <dt className="text-kicker text-on-surface-variant">
                {t('stadium')}
              </dt>
              <dd className="mt-0.5 text-label font-bold text-on-surface">
                {team.stadium ? (
                  <>
                    <Link
                      // Stadium pages are addressed by the ground, not the
                      // club; this entry point resolves and redirects.
                      href={`/${locale}/club/stadium?team=${team.id}`}
                      className="text-primary hover:underline"
                    >
                      {team.stadium.name}
                    </Link>
                    <span className="ml-1.5 font-normal tabular-nums text-on-surface-variant">
                      {team.stadium.capacity.toLocaleString('en-US')}
                    </span>
                  </>
                ) : (
                  <span className="font-normal text-on-surface-variant">
                    —
                  </span>
                )}
              </dd>
            </div>

            <div>
              <dt className="text-kicker text-on-surface-variant">
                {t('fans')}
              </dt>
              <dd className="mt-0.5 text-label font-bold tabular-nums text-on-surface">
                {team.fans ? (
                  team.fans.totalFans.toLocaleString('en-US')
                ) : (
                  <span className="font-normal text-on-surface-variant">
                    —
                  </span>
                )}
              </dd>
            </div>

            {team.moraleLevel != null && (() => {
              const morale = getMoraleTierInfo(team.moraleLevel);
              const lang = locale === 'zh' ? 'zh' : 'en';
              return (
                <div>
                  <dt className="text-kicker text-on-surface-variant">
                    {t('morale')}
                  </dt>
                  <dd className="mt-0.5 flex items-center gap-2 text-label font-bold">
                    <span className={morale.textClass}>{morale.label[lang]}</span>
                    <span className={`inline-flex items-center rounded-full border px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${morale.chipClass}`}>
                      {morale.level} / 10
                    </span>
                  </dd>
                </div>
              );
            })()}

            <div>
              <dt className="text-kicker text-on-surface-variant">
                {tAcademy('clubLink')}
              </dt>
              <dd className="mt-0.5 text-label font-bold text-on-surface">
                {settled.academy ? (
                  <Link
                    href={`/${locale}/academy/public/${settled.academy.id}`}
                    className="text-primary hover:underline"
                  >
                    {settled.academy.name}
                  </Link>
                ) : (
                  <span className="font-normal text-on-surface-variant">
                    {tAcademy('noAcademy')}
                  </span>
                )}
              </dd>
            </div>

          </dl>
        </div>
      </GlassPanel>

      <GlassPanel>
        <VisitorsPanel visits={visits} />
      </GlassPanel>

      <VisitTracker subjectType="team" subjectId={teamId} />
    </div>
  );
}
