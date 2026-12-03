'use client';

import { useMemo } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import type { MatchEvent, Player } from '@/lib/api';
import { AppIcon } from '@/components/icons/AppIcon';
import { SpecialtyIcon } from '@/components/player/SpecialtyIcon';
import type { SpecialtyVisualTone } from '@/lib/specialty-scenarios';
import { buildSpecialtyImpact } from './specialty-impact';

export interface SpecialtyImpactPanelProps {
  events: MatchEvent[];
  rosterById: Map<string, { name: string }>;
  homeRoster: Player[];
  awayRoster: Player[];
  homeTeamName: string;
  awayTeamName: string;
  homeTeamId?: number | string | null;
  awayTeamId?: number | string | null;
  selectedEventId?: string | null;
  onSelectEvent?: (eventId: string, minute: number) => void;
}

const HOME_COLOR = 'var(--color-primary)';
const AWAY_COLOR = 'var(--color-secondary)';
const HOME_STRIPE = '#00e479';
const AWAY_STRIPE = '#ffdb9d';

const BADGE_CLASSES: Record<SpecialtyVisualTone, string> = {
  signature: 'border-emerald-400/35 bg-emerald-500/10 text-emerald-200',
  override: 'border-emerald-400/45 bg-emerald-500/15 text-emerald-100',
  combo: 'border-violet-400/40 bg-violet-500/15 text-violet-200',
  counter: 'border-sky-400/40 bg-sky-500/15 text-sky-200',
  negative: 'border-amber-400/40 bg-amber-500/15 text-amber-200',
};

export function SpecialtyImpactPanel({
  events,
  rosterById,
  homeRoster,
  awayRoster,
  homeTeamName,
  awayTeamName,
  homeTeamId,
  awayTeamId,
  selectedEventId,
  onSelectEvent,
}: SpecialtyImpactPanelProps) {
  const t = useTranslations('matches.bento.specialtyImpact');
  const locale: 'zh' | 'en' = useLocale() === 'en' ? 'en' : 'zh';

  const homePlayerIds = useMemo(
    () => new Set(homeRoster.map((p) => p.id)),
    [homeRoster],
  );
  const awayPlayerIds = useMemo(
    () => new Set(awayRoster.map((p) => p.id)),
    [awayRoster],
  );

  const summary = useMemo(
    () =>
      buildSpecialtyImpact(events, {
        rosterById,
        homePlayerIds,
        awayPlayerIds,
        homeTeamId,
        awayTeamId,
        locale,
      }),
    [events, rosterById, homePlayerIds, awayPlayerIds, homeTeamId, awayTeamId, locale],
  );

  const statRows = [
    { key: 'proactive', label: t('stats.proactive'), home: summary.home.proactive, away: summary.away.proactive },
    { key: 'decisive', label: t('stats.decisive'), home: summary.home.decisive, away: summary.away.decisive },
    { key: 'counter', label: t('stats.counter'), home: summary.home.counter, away: summary.away.counter },
    { key: 'negative', label: t('stats.negative'), home: summary.home.negative, away: summary.away.negative },
  ] as const;

  return (
    <div className="glass-panel rounded-2xl p-4 shrink-0">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="font-headline font-bold text-kicker uppercase tracking-widest text-primary/80 flex items-center gap-2">
          <AppIcon name="auto_awesome" className="text-base" />
          {t('title')}
        </h3>
        {summary.highlights.length > 0 && (
          <span className="rounded-full bg-white/[0.06] px-2 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-on-surface-variant">
            {summary.highlights.length}
          </span>
        )}
      </div>

      {/* Team strip */}
      <div className="flex items-center justify-between mb-2 text-kicker font-headline">
        <div className="flex items-center gap-1.5 min-w-0">
          <span
            className="w-2.5 h-2.5 rounded-full shrink-0 ring-2 ring-white/10"
            style={{ backgroundColor: HOME_COLOR }}
          />
          <span
            className="font-bold uppercase tracking-wider truncate"
            style={{ color: HOME_COLOR }}
          >
            {homeTeamName}
          </span>
        </div>
        <div className="flex items-center gap-1.5 min-w-0 justify-end">
          <span
            className="font-bold uppercase tracking-wider truncate"
            style={{ color: AWAY_COLOR }}
          >
            {awayTeamName}
          </span>
          <span
            className="w-2.5 h-2.5 rounded-full shrink-0 ring-2 ring-white/10"
            style={{ backgroundColor: AWAY_COLOR }}
          />
        </div>
      </div>

      {/* Home vs Away 4-category breakdown */}
      <dl className="space-y-1 border-b border-white/[0.07] pb-2.5">
        {statRows.map((row) => (
          <div
            key={row.key}
            className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 text-label"
          >
            <dd className="font-mono font-semibold tabular-nums text-left text-on-surface">
              {row.home}
            </dd>
            <dt className="text-kicker text-on-surface-variant/80 text-center">
              {row.label}
            </dt>
            <dd className="font-mono font-semibold tabular-nums text-right text-on-surface">
              {row.away}
            </dd>
          </div>
        ))}
      </dl>

      {/* Chronological clickable highlight list */}
      {summary.highlights.length === 0 ? (
        <p className="mt-2.5 text-kicker text-on-surface-variant/60">
          {t('empty')}
        </p>
      ) : (
        <div className="mt-2.5">
          <p className="mb-1.5 text-[10px] font-headline uppercase tracking-widest text-on-surface-variant/60">
            {t('highlights')}
          </p>
          <ul className="max-h-[240px] space-y-1 overflow-y-auto pr-0.5">
            {summary.highlights.map((h, i) => {
              const isSelected = Boolean(h.eventId) && h.eventId === selectedEventId;
              const stripe = h.side === 'home' ? HOME_STRIPE : AWAY_STRIPE;
              return (
                <li key={`${h.minute}-${h.code}-${h.playerId}-${i}`}>
                  <button
                    type="button"
                    disabled={!h.eventId || !onSelectEvent}
                    onClick={
                      h.eventId && onSelectEvent
                        ? () => onSelectEvent(h.eventId as string, h.minute)
                        : undefined
                    }
                    className={`flex w-full items-center gap-1.5 rounded-md py-1 pl-1 pr-1.5 text-left transition-colors disabled:cursor-default ${
                      isSelected
                        ? 'bg-primary/10 ring-1 ring-inset ring-primary/40'
                        : h.eventId && onSelectEvent
                          ? 'hover:bg-white/[0.04]'
                          : ''
                    }`}
                  >
                    <span className="w-7 shrink-0 text-right font-mono text-[11px] tabular-nums text-muted">
                      {h.minute}&apos;
                    </span>
                    <span
                      aria-hidden
                      className="w-[2px] shrink-0 self-stretch rounded-full"
                      style={{ backgroundColor: stripe }}
                    />
                    <SpecialtyIcon
                      code={h.code}
                      tier={h.tier}
                      size="xs"
                      showTooltip={false}
                    />
                    {h.kind === 'combo' && h.partnerCode && (
                      <SpecialtyIcon
                        code={h.partnerCode}
                        tier={h.partnerTier}
                        size="xs"
                        showTooltip={false}
                      />
                    )}
                    <span className="min-w-0 flex-1 truncate text-label text-on-surface">
                      {h.playerName}
                    </span>
                    <span
                      className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] leading-none font-medium ${BADGE_CLASSES[h.tone]}`}
                    >
                      {h.badgeText}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
