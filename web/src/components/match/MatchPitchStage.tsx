'use client';

import React, { useState } from 'react';
import { useTranslations } from 'next-intl';
import type { PitchMarkerMode } from './MatchPlayerMarker';

/**
 * What the stage is showing: the three reads of the eleven on the pitch, plus
 * the overview poster (the ground with both crests). `overview` is not a
 * `PitchMarkerMode` — `MatchPitch` has no marker style for it, the caller
 * swaps the whole child instead.
 */
export type PitchStageView = PitchMarkerMode | 'overview';

interface MatchPitchStageProps {
  /** Clock shown in the header, e.g. `67'` or `FT`. */
  clock: string;
  /** Secondary clock detail, e.g. `28/28 · 91'` in a replay. */
  clockNote?: string;
  /** Which read the header is on. */
  mode: PitchStageView;
  onModeChange: (mode: PitchStageView) => void;
  /** The progress strip, expanded inline under the header. */
  progress?: React.ReactNode;
  /** Substitutions, shown as the strip under the pitch. */
  footer?: React.ReactNode;
  children: React.ReactNode;
}

const MODES: {
  key: PitchStageView;
  labelKey:
    | 'pitchViewLineup'
    | 'pitchViewOverview'
    | 'pitchViewRating'
    | 'pitchViewGrid';
}[] = [
  { key: 'overview', labelKey: 'pitchViewOverview' },
  { key: 'lineup', labelKey: 'pitchViewLineup' },
  { key: 'rating', labelKey: 'pitchViewRating' },
  { key: 'grid', labelKey: 'pitchViewGrid' },
];

/**
 * The frame around the pitch: header (clock + four-way read switch), pitch,
 * footer (substitutions).
 *
 * The progress strip is a navigational aid, not the main event, so it lives
 * behind the clock button. When open it takes its own row between the header
 * and the pitch and pushes the pitch down — the earlier overlay version
 * floated over the top third of the pitch and hid the far-side players.
 */
export function MatchPitchStage({
  clock,
  clockNote,
  mode,
  onModeChange,
  progress,
  footer,
  children,
}: MatchPitchStageProps) {
  const [open, setOpen] = useState(false);
  const t = useTranslations('matches.live');

  return (
    <div className="relative rounded-none border border-white/5 bg-ink-750">
      <div className="relative flex items-center gap-2 border-b border-white/5 bg-surface-container-low/60 px-2 py-1.5">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-controls="match-progress-strip"
          aria-label="比赛进度"
          disabled={!progress}
          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border transition-colors duration-quick ${
            open
              ? 'bg-primary/15 text-primary'
              : 'text-on-surface/50 hover:bg-white/5 hover:text-on-surface/80'
          }`}
        >
          <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" strokeWidth="1.8" />
            <path
              d="M12 7.5V12l3 2"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
          </svg>
        </button>

        <span className="font-headline text-label font-black tabular-nums text-on-surface/80">
          {clock}
        </span>
        {clockNote && (
          <span className="font-label text-kicker tracking-wide text-on-surface/35">{clockNote}</span>
        )}

        {/* `flex-wrap justify-end` so the four reads drop to a second line on a
            narrow stage instead of stacking one Chinese character per line. */}
        <div className="ml-auto flex flex-wrap items-center justify-end gap-1">
          {MODES.map((m) => (
            <button
              key={m.key}
              type="button"
              onClick={() => onModeChange(m.key)}
              aria-pressed={mode === m.key}
              className={`whitespace-nowrap rounded-lg px-2 py-1 font-headline text-kicker font-bold transition-colors duration-quick ${
                mode === m.key
                  ? 'bg-primary/15 text-primary'
                  : 'text-on-surface/50 hover:bg-white/5 hover:text-on-surface/80'
              }`}
            >
              {t(m.labelKey)}
            </button>
          ))}
        </div>
      </div>

      {/* Strip panel — expands in the stage's own flow instead of floating
          over the pitch. The overlaid version covered the far third of the
          pitch (and whoever stood in it) whenever it was open. */}
      {open && progress && (
        <div
          id="match-progress-strip"
          className="relative z-30 border-b border-white/5 px-2 pb-2 pt-1.5"
        >
          {progress}
        </div>
      )}

      <div className="overflow-hidden">{children}</div>

      {footer && (
        <div className="border-t border-white/5 bg-surface-container-low/60 px-2 py-1.5">
          {footer}
        </div>
      )}
    </div>
  );
}
