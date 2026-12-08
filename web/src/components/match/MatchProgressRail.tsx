'use client';

/**
 * MatchProgressRail — Hattrick-inspired match progress bar.
 *
 *   [«] [0][5][10][15][20][25][30][35][40] ┃ [45][50][55][60][65][70][75][80][85][90] [»]
 *           ▲   ▲           ▲                                ▲
 *          [⚽] […]         [⚽]                              [🟨]
 *          ═══ ═══         ═══                              ═══
 *              [✚][⇄]
 *              ══ ══
 *
 * Interaction is strictly decoupled:
 * - Clicking a time cell (or `«` / `»`) ONLY seeks the pitch snapshot to that
 *   5-minute mark (`onSelectMinute`) — never hijacks the click into an event.
 * - Clicking an event card hanging below a cell jumps to that exact event and
 *   highlights its commentary line (`onSelectEvent`).
 *
 * Every event card carries a coloured bottom stripe indicating team ownership:
 * - Home: emerald (`--color-primary`)
 * - Away: warm amber-gold (`--color-secondary`)
 * - Mixed multi-event cell: 50/50 split home/away stripe
 */

import { createElement, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { GlassPanel } from '@/components/ui/GlassPanel';
import { eventIcon } from './commentary-icons';
import type { MatchEvent } from '@/lib/api';
import {
  extractInjuryWindows,
  extractTimelineMarkers,
  type TimelineEventType,
  type TimelineMarker,
} from './match-timeline';
import {
  CELL_MINUTES,
  CELLS_PER_HALF,
  cellKeyAt,
} from './progress-cells';

export interface MatchProgressRailProps {
  events: MatchEvent[];
  currentMinute: number;
  onSelectMinute?: (minute: number) => void;
  /** Minute currently on the pitch. Its bucket carries the active highlight. */
  selectedMinute?: number;
  /**
   * Reports the event behind a clicked event card so the commentary feed can
   * highlight the matching sentence and move the pitch to that exact minute.
   */
  onSelectEvent?: (eventId: string, minute: number) => void;
  /** Event picked in the feed or the key-events column, highlighted here too. */
  selectedEventId?: string | null;
  className?: string;
}

interface Bucket {
  key: string;
  half: 1 | 2;
  /** Minute sought when clicking this time cell (`0, 5, 10, ..., 90`). */
  start: number;
  end: number;
  label: string;
}

const FT_BUCKET_KEY = 'h2-ft';

function buildBuckets(): Bucket[] {
  const buckets: Bucket[] = [];
  for (let i = 1; i <= CELLS_PER_HALF; i += 1) {
    const start = (i - 1) * CELL_MINUTES;
    buckets.push({
      key: `h1-${i}`,
      half: 1,
      start,
      end: i * CELL_MINUTES,
      label: String(start),
    });
  }
  for (let i = 1; i <= CELLS_PER_HALF; i += 1) {
    const start = 45 + (i - 1) * CELL_MINUTES;
    buckets.push({
      key: `h2-${i}`,
      half: 2,
      start,
      end: 45 + i * CELL_MINUTES,
      label: String(start),
    });
  }
  // Full-time / 90+ bucket so readers can step cleanly to the closing snapshot.
  buckets.push({
    key: FT_BUCKET_KEY,
    half: 2,
    start: 90,
    end: 90,
    label: '90',
  });
  return buckets;
}

/** Which bucket a timeline marker hangs beneath. */
function bucketKeyOf(marker: TimelineMarker): string {
  if (marker.minuteLabel.includes('+')) {
    return marker.minuteLabel.startsWith('45')
      ? `h1-${CELLS_PER_HALF}`
      : FT_BUCKET_KEY;
  }
  if (marker.minute >= 90) return FT_BUCKET_KEY;
  return cellKeyAt(marker.minute);
}

/** Which bucket corresponds to a playhead minute. */
function playheadBucketKey(minute: number): string {
  if (minute >= 90) return FT_BUCKET_KEY;
  return cellKeyAt(minute);
}

/** Bottom team-indicator bar CSS background for a single marker or a group. */
function teamStripeBackground(items: readonly TimelineMarker[]): string {
  let hasHome = false;
  let hasAway = false;
  for (const item of items) {
    if (item.isHome === true) hasHome = true;
    else if (item.isHome === false) hasAway = true;
  }
  if (hasHome && hasAway) {
    return 'linear-gradient(90deg, var(--color-primary) 0 50%, var(--color-secondary) 50% 100%)';
  }
  if (hasHome) return 'var(--color-primary)';
  if (hasAway) return 'var(--color-secondary)';
  return 'rgba(255, 255, 255, 0.28)';
}

function eventTooltip(item: TimelineMarker): string {
  return `${item.minuteLabel}' ${item.playerName ?? ''}`.trim();
}

export function MatchProgressRail({
  events,
  currentMinute,
  onSelectMinute,
  selectedMinute,
  onSelectEvent,
  selectedEventId,
  className,
}: MatchProgressRailProps) {
  const t = useTranslations('matches.spine');
  const [pinnedMultiKey, setPinnedMultiKey] = useState<string | null>(null);

  const { buckets, byBucket, hasAnyEvents } = useMemo(() => {
    const windows = extractInjuryWindows(events);
    const markers = extractTimelineMarkers(events, windows);

    const grouped = new Map<string, TimelineMarker[]>();
    for (const marker of markers) {
      const key = bucketKeyOf(marker);
      const list = grouped.get(key);
      if (list) list.push(marker);
      else grouped.set(key, [marker]);
    }

    return {
      buckets: buildBuckets(),
      byBucket: grouped,
      hasAnyEvents: markers.length > 0,
    };
  }, [events]);

  const playhead = Math.max(0, selectedMinute ?? currentMinute);
  const playheadKey = playheadBucketKey(playhead);
  const activeIndex = Math.max(
    0,
    buckets.findIndex((b) => b.key === playheadKey),
  );

  // Furthest bucket the match has actually reached (`currentMinute`).
  let maxReachedIndex = 0;
  for (let i = 0; i < buckets.length; i += 1) {
    if (currentMinute >= buckets[i].start) maxReachedIndex = i;
  }

  const canStepPrev = activeIndex > 0;
  const canStepNext = activeIndex < maxReachedIndex;

  const handleSelectTime = (minute: number) => {
    setPinnedMultiKey(null);
    onSelectMinute?.(minute);
  };

  const handleSelectEventItem = (item: TimelineMarker) => {
    setPinnedMultiKey(null);
    if (item.eventId && onSelectEvent) {
      onSelectEvent(item.eventId, item.minute);
    } else {
      onSelectMinute?.(item.minute);
    }
  };

  return (
    <GlassPanel
      size="sm"
      className={`p-2.5 ${className ?? ''}`}
      data-testid="match-progress-rail"
    >
      <div className="mb-1.5 flex items-baseline justify-between gap-3">
        <span className="font-headline text-kicker uppercase tracking-[0.26em] text-on-surface-variant/70">
          {t('title')}
        </span>
        <span className="font-mono text-label font-semibold tabular-nums text-primary">
          {Math.round(playhead)}&apos;
        </span>
      </div>

      {/* Main row: [«] [0..40] ┃ [45..90] [»], with event tags hanging cleanly underneath */}
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={Math.max(90, currentMinute)}
        aria-valuenow={Math.round(playhead)}
        aria-label={t('title')}
        className="flex items-start"
      >
        {/* Previous time step button («) */}
        <button
          type="button"
          disabled={!canStepPrev}
          onClick={() => {
            if (canStepPrev) handleSelectTime(buckets[activeIndex - 1].start);
          }}
          aria-label="上一个时间"
          title="上一个时间"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-l-md border border-primary/35 bg-primary/20 font-headline text-sm font-black leading-none text-primary transition-colors hover:bg-primary/30 focus-visible:z-10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:border-white/10 disabled:bg-surface-container/40 disabled:text-on-surface-variant/30"
        >
          «
        </button>

        {/* Time cells + hanging event tags */}
        <div className="flex min-w-0 flex-1 items-start">
          {buckets.map((bucket, idx) => {
            const items = byBucket.get(bucket.key) ?? [];
            const reached = currentMinute >= bucket.start;
            const active = bucket.key === playheadKey;
            const isHalfSplit = idx === CELLS_PER_HALF;
            const isAlt = idx % 2 === 1;
            const align: 'left' | 'center' | 'right' =
              idx <= 2 ? 'left' : idx >= buckets.length - 3 ? 'right' : 'center';

            return (
              <div
                key={bucket.key}
                className="flex min-w-0 flex-1 items-start"
              >
                {/* Emerald halftime divider between 40 and 45 */}
                {isHalfSplit && (
                  <div
                    aria-hidden
                    className="h-7 w-[3px] shrink-0 bg-primary/85"
                  />
                )}

                <div className="flex min-w-0 flex-1 flex-col items-center">
                  {/* Time cell — strictly time navigation only */}
                  <button
                    type="button"
                    disabled={!reached}
                    onClick={() => handleSelectTime(bucket.start)}
                    aria-label={`${bucket.label}'`}
                    aria-current={active ? 'step' : undefined}
                    className={`flex h-7 w-full items-center justify-center border-y border-r border-white/[0.06] font-headline text-[11px] font-bold leading-none tabular-nums transition-colors focus-visible:z-10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary ${
                      active
                        ? 'z-10 border-primary bg-primary font-black text-on-primary shadow-[0_0_10px_rgba(0,228,121,0.3)]'
                        : reached
                          ? isAlt
                            ? 'cursor-pointer bg-surface-container-high/85 text-on-surface/90 hover:bg-primary/20 hover:text-primary'
                            : 'cursor-pointer bg-surface-container/90 text-on-surface/80 hover:bg-primary/20 hover:text-primary'
                          : 'cursor-not-allowed bg-surface-container-low/45 text-on-surface-variant/30'
                    }`}
                  >
                    {bucket.label}
                  </button>

                  {/* Hanging event slot below the time bar */}
                  {hasAnyEvents && (
                    <div className="relative flex h-8 w-full items-start justify-center pt-1.5">
                      {items.length > 0 && (
                        <HangingEventTag
                          items={items}
                          align={align}
                          selectedEventId={selectedEventId ?? null}
                          isOpen={pinnedMultiKey === bucket.key}
                          onToggleOpen={() =>
                            setPinnedMultiKey((prev) =>
                              prev === bucket.key ? null : bucket.key,
                            )
                          }
                          onSelectEvent={handleSelectEventItem}
                        />
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Next time step button (») */}
        <button
          type="button"
          disabled={!canStepNext}
          onClick={() => {
            if (canStepNext) handleSelectTime(buckets[activeIndex + 1].start);
          }}
          aria-label="下一个时间"
          title="下一个时间"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-r-md border border-primary/35 bg-primary/20 font-headline text-sm font-black leading-none text-primary transition-colors hover:bg-primary/30 focus-visible:z-10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:border-white/10 disabled:bg-surface-container/40 disabled:text-on-surface-variant/30"
        >
          »
        </button>
      </div>
    </GlassPanel>
  );
}

/**
 * Event tag hanging directly under a time cell:
 * - Single event: clickable icon card with upward caret + bottom team stripe.
 * - Multiple events: `...` card that reveals a horizontal row of individual
 *   event cards directly beneath it on hover or click (Hattrick pattern).
 */
function HangingEventTag({
  items,
  align,
  selectedEventId,
  isOpen,
  onToggleOpen,
  onSelectEvent,
}: {
  items: TimelineMarker[];
  align: 'left' | 'center' | 'right';
  selectedEventId: string | null;
  isOpen: boolean;
  onToggleOpen: () => void;
  onSelectEvent: (item: TimelineMarker) => void;
}) {
  const multiple = items.length > 1;
  const single = items.length === 1 ? items[0] : null;
  const hasSelected = items.some(
    (item) => Boolean(item.eventId) && item.eventId === selectedEventId,
  );
  const stripeBg = teamStripeBackground(items);

  if (single) {
    const label = eventTooltip(single);
    return (
      <button
        type="button"
        onClick={() => onSelectEvent(single)}
        title={label}
        aria-label={label}
        className={`group/tag relative flex h-[26px] w-[28px] max-w-full cursor-pointer flex-col items-center justify-center overflow-visible rounded-[4px] border bg-[#11261e] shadow-[0_2px_6px_rgba(0,0,0,0.45)] transition-all hover:-translate-y-px hover:border-white/30 hover:bg-[#173328] focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary ${
          hasSelected
            ? 'border-primary/80 bg-[#173328] ring-1 ring-primary/60'
            : 'border-white/15'
        }`}
      >
        {/* Upward caret pointing to the time cell */}
        <span
          aria-hidden
          className="pointer-events-none absolute -top-[4px] left-1/2 h-[6px] w-[6px] -translate-x-1/2 rotate-45 border-l border-t border-white/15 bg-[#11261e] group-hover/tag:border-white/30 group-hover/tag:bg-[#173328]"
        />
        <span className="relative z-10 flex items-center justify-center pb-[2px]">
          <EventGlyph type={single.type} data={single.data} size={13} />
        </span>
        {/* Bottom team-color stripe */}
        <span
          aria-hidden
          className="pointer-events-none absolute inset-x-0 bottom-0 h-[3px] rounded-b-[3px]"
          style={{ background: stripeBg }}
        />
      </button>
    );
  }

  const trayAlignClass =
    align === 'left'
      ? 'left-0'
      : align === 'right'
        ? 'right-0'
        : 'left-1/2 -translate-x-1/2';

  return (
    <div className="group/multi relative flex justify-center">
      {/* Collapsed multi-event `...` tag */}
      <button
        type="button"
        onClick={onToggleOpen}
        aria-expanded={isOpen}
        aria-label={items.map(eventTooltip).join(', ')}
        title={items.map(eventTooltip).join(' · ')}
        className={`relative flex h-[26px] w-[28px] max-w-full cursor-pointer flex-col items-center justify-center overflow-visible rounded-[4px] border bg-[#11261e] shadow-[0_2px_6px_rgba(0,0,0,0.45)] transition-all hover:border-white/30 hover:bg-[#173328] focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary ${
          hasSelected || isOpen
            ? 'border-primary/80 bg-[#173328] ring-1 ring-primary/50'
            : 'border-white/15'
        }`}
      >
        <span
          aria-hidden
          className="pointer-events-none absolute -top-[4px] left-1/2 h-[6px] w-[6px] -translate-x-1/2 rotate-45 border-l border-t border-white/15 bg-[#11261e]"
        />
        <span
          aria-hidden
          className="relative z-10 flex items-center gap-[2px] pb-[2px]"
        >
          <span className="size-[3px] rounded-full bg-on-surface/75" />
          <span className="size-[3px] rounded-full bg-on-surface/75" />
          <span className="size-[3px] rounded-full bg-on-surface/75" />
        </span>
        <span
          aria-hidden
          className="pointer-events-none absolute inset-x-0 bottom-0 h-[3px] rounded-b-[3px]"
          style={{ background: stripeBg }}
        />
      </button>

      {/* Expanded horizontal row of individual event cards directly below */}
      {multiple && (
        <div
          className={`absolute top-full z-40 pt-1 ${trayAlignClass} ${
            isOpen
              ? 'flex'
              : 'hidden group-hover/multi:flex group-focus-within/multi:flex'
          }`}
        >
          <div className="flex items-stretch gap-1 rounded-md border border-white/15 bg-[#071710]/95 p-1 shadow-[0_8px_20px_rgba(0,0,0,0.65)] backdrop-blur-md">
            {items.map((item) => {
              const itemSelected =
                Boolean(item.eventId) && item.eventId === selectedEventId;
              const label = eventTooltip(item);
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => onSelectEvent(item)}
                  title={label}
                  aria-label={label}
                  className={`relative flex h-[30px] min-w-[30px] cursor-pointer flex-col items-center justify-center rounded-[4px] border px-1.5 pb-[3px] transition-colors hover:border-white/30 hover:bg-[#1a3a2e] focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary ${
                    itemSelected
                      ? 'border-primary/80 bg-[#173328]'
                      : 'border-white/12 bg-[#11261e]'
                  }`}
                >
                  <EventGlyph type={item.type} data={item.data} size={13} />
                  <span
                    aria-hidden
                    className="pointer-events-none absolute inset-x-0 bottom-0 h-[3px] rounded-b-[3px]"
                    style={{ background: teamStripeBackground([item]) }}
                  />
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function EventGlyph({
  type,
  data,
  size = 14,
}: {
  type: TimelineEventType;
  data?: Record<string, unknown> | null;
  size?: number;
}) {
  const Icon = eventIcon(type, data);
  return createElement(Icon, { size });
}
