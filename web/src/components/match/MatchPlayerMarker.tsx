'use client';

import React from 'react';
import { useLocale } from 'next-intl';
import { AppIcon } from '@/components/icons/AppIcon';
import { MatchRatingStars } from '@/components/player/MatchRatingStars';
import { SpecialtyIcon } from '@/components/player/SpecialtyIcon';
import type { Player } from '@/lib/api';
import { displayPlayerName, playerInitials } from '@/lib/player-name';
import { positionShortLabel } from '../tactics/shared/position-legend';
import type { PitchSlot } from '../tactics/types';
import type { Side } from './pitch-coords';

/**
 * How a player is drawn on the match pitch.
 *
 * - `lineup` — portrait and name only. This is the "who is on the pitch"
 *   read: at a glance you see the shape and the names, nothing that needs
 *   interpreting.
 * - `rating` — adds the two numbers that describe how each player is
 *   doing right now: condition (1–5, the circle) and rating (a letter grade).
 *
 * The two are modes of ONE pitch rather than two different renders, so the
 * players never move between them — flipping the toggle changes what is
 * printed, not who is where.
 */
export type PitchMarkerMode = 'lineup' | 'rating' | 'grid';

interface MatchPlayerMarkerProps {
  player: Player;
  slot: PitchSlot;
  isGkSlot: boolean;
  /** Team side driving home (emerald) vs away (amber-gold) translucent token styling. */
  side?: Side;
  mode?: PitchMarkerMode;
  isSelected?: boolean;
  /**
   * The player is one of the names on the commentary line the reader
   * selected (scorer + assister, the booked player, the interceptor…).
   * Drawn as a halo + glow so the reader can find them on the pitch
   * without hunting for the shirt number.
   */
  isHighlighted?: boolean;
  isDragging?: boolean;
  isSubstitute?: boolean;
  onClick?: () => void;
  onRemove?: () => void;
  onDragStart?: (e: React.DragEvent) => void;
  onDragEnd?: (e: React.DragEvent) => void;
  /** Fitness factor 0–1 from ConditionSystem */
  snapshotFitness?: number;
  /** Power rating 0–20 from engine (`sr`) */
  snapshotStarRating?: number;
  /** True on youth matches: hide stamina ring and stamina text. */
  hideCondition?: boolean;
}

const AVATAR_SIZE = 52;

/**
 * Three-band flat stamina colour calibrated for crisp contrast on the white
 * rating badge — no glow/gradient blur:
 *   ≥ 80%  → deep green
 *   60–79% → yellow
 *   < 60%  → orange-red
 */
function conditionColor(pct: number): string {
  if (pct >= 80) return '#16803c';
  if (pct >= 60) return '#f0b90b';
  return '#f28552';
}

interface TranslucentDiscPalette {
  bg: string;
  border: string;
  text: string;
  haloBg: string;
  haloRing: string;
  haloShadow: string;
  highlightText: string;
}

/**
 * Translucent glass-on-turf palette inspired by the tactics editor's `PlayerMarker`:
 * - Home outfield: emerald (`--color-primary`)
 * - Away outfield: warm amber-gold (`--color-secondary`)
 * - Goalkeepers (both sides): luminous violet
 */
function discPalette(side: Side, isGkSlot: boolean): TranslucentDiscPalette {
  if (isGkSlot) {
    return {
      bg: 'rgba(167, 139, 250, 0.20)',
      border: '#a78bfa',
      text: '#ddd6fe',
      haloBg:
        side === 'away' ? 'rgba(255, 219, 157, 0.16)' : 'rgba(0, 228, 121, 0.16)',
      haloRing:
        side === 'away' ? 'rgba(255, 219, 157, 0.72)' : 'rgba(0, 228, 121, 0.72)',
      haloShadow:
        side === 'away'
          ? '0 0 18px 4px rgba(255, 219, 157, 0.32)'
          : '0 0 18px 4px rgba(0, 228, 121, 0.32)',
      highlightText: side === 'away' ? 'var(--color-secondary)' : 'var(--color-primary)',
    };
  }

  if (side === 'away') {
    return {
      bg: 'rgba(255, 219, 157, 0.16)',
      border: 'var(--color-secondary)',
      text: 'var(--color-secondary)',
      haloBg: 'rgba(255, 219, 157, 0.16)',
      haloRing: 'rgba(255, 219, 157, 0.75)',
      haloShadow: '0 0 18px 4px rgba(255, 219, 157, 0.34)',
      highlightText: 'var(--color-secondary)',
    };
  }

  return {
    bg: 'rgba(0, 228, 121, 0.16)',
    border: 'var(--color-primary)',
    text: 'var(--color-primary)',
    haloBg: 'rgba(0, 228, 121, 0.16)',
    haloRing: 'rgba(0, 228, 121, 0.75)',
    haloShadow: '0 0 18px 4px rgba(0, 228, 121, 0.34)',
    highlightText: 'var(--color-primary)',
  };
}

export function MatchPlayerMarker({
  player,
  slot,
  isGkSlot,
  side = 'home',
  mode = 'lineup',
  isSelected = false,
  isHighlighted = false,
  isDragging = false,
  isSubstitute = false,
  onClick,
  onRemove,
  onDragStart,
  onDragEnd,
  snapshotFitness,
  snapshotStarRating,
  hideCondition = false,
}: MatchPlayerMarkerProps) {
  const locale = useLocale();
  const shownName = displayPlayerName(player, locale);
  const fitness =
    snapshotFitness !== undefined
      ? Math.max(0, Math.min(1, snapshotFitness))
      : Math.max(0, Math.min(1, player.stamina / 8));

  const isRating = mode === 'rating';
  const pct = Math.round(fitness * 100);
  const staminaColor = conditionColor(pct);
  const palette = discPalette(side, isGkSlot);
  // Inner stamina ring geometry inside the borderless 52x52 white rating disc:
  // ~3px clean white outer rim + 4.2px crisp flat vector arc.
  const ringCenter = AVATAR_SIZE / 2;
  const ringRadius = 20.9;
  const ringLength = 2 * Math.PI * ringRadius;
  return (
    <div
      className={`group relative flex flex-col items-center select-none transition-all duration-base ${
        isDragging ? 'opacity-30 scale-90' : ''
      } ${isSelected ? 'scale-110' : ''} ${isSubstitute ? 'animate-pulse' : ''} ${
        // The pitch lays its markers out inside a pointer-events-none layer so
        // empty grass cannot swallow drags; a marker that does something on
        // click has to opt back in.
        onClick ? 'pointer-events-auto cursor-pointer' : ''
      }`}
      data-highlighted={isHighlighted ? 'true' : undefined}
      draggable={Boolean(onDragStart)}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onClick={onClick}
      onKeyDown={
        onClick
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onClick();
              }
            }
          : undefined
      }
      role={onClick ? 'button' : 'img'}
      tabIndex={onClick ? 0 : undefined}
      aria-label={
        mode === 'rating' && !hideCondition
          ? `${player.name} — ${positionShortLabel(slot)} — 体能 ${pct}%`
          : `${player.name} — ${positionShortLabel(slot)}`
      }
      title={mode === 'rating' && !hideCondition ? `${player.name} · 体能剩余 ${pct}%` : player.name}
    >
      <div
        className={`relative ${
          onClick ? 'transition-transform duration-150 group-hover:scale-105' : ''
        }`}
        style={{ width: AVATAR_SIZE, height: AVATAR_SIZE }}
      >
        {/* Selected-event halo. Team-tinted so spotlighted home/away players
            stay effortless to locate on grass. */}
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute -inset-1.5 rounded-full transition-opacity duration-500 ${
            isHighlighted ? 'opacity-100 animate-pulse motion-reduce:animate-none' : 'opacity-0'
          }`}
          style={{
            animationDuration: '2.4s',
            background: palette.haloBg,
            boxShadow: `inset 0 0 0 2px ${palette.haloRing}, ${palette.haloShadow}`,
          }}
        />
        <div
          className={`relative z-10 flex h-full w-full items-center justify-center rounded-full font-headline font-extrabold leading-none tracking-wide uppercase ${
            isRating ? 'text-[14px]' : 'text-base backdrop-blur-[1.5px]'
          } ${
            isSelected ? 'ring-2 ring-white ring-offset-1 ring-offset-ink-750' : ''
          }`}
          style={
            isRating
              ? {
                  background: '#ffffff',
                  border: 'none',
                  color: '#1e293b',
                  boxShadow: '0 2px 8px rgba(0, 0, 0, 0.38)',
                }
              : {
                  background: palette.bg,
                  border: `2px solid ${palette.border}`,
                  color: palette.text,
                  boxShadow: '0 2px 10px rgba(0, 0, 0, 0.28)',
                }
          }
        >
          {/* Crisp flat inner stamina arc (no grey empty track, no glow blur).
              Hidden on youth matches. */}
          {isRating && !hideCondition && fitness > 0.005 && (
            <svg
              className="pointer-events-none absolute inset-0 h-full w-full"
              viewBox={`0 0 ${AVATAR_SIZE} ${AVATAR_SIZE}`}
              shapeRendering="geometricPrecision"
              aria-hidden="true"
            >
              <circle
                cx={ringCenter}
                cy={ringCenter}
                r={ringRadius}
                fill="none"
                stroke={staminaColor}
                strokeWidth={4.2}
                strokeLinecap="butt"
                strokeDasharray={ringLength}
                strokeDashoffset={ringLength * (1 - fitness)}
                transform={`rotate(-90 ${ringCenter} ${ringCenter})`}
              />
            </svg>
          )}
          <span className="relative z-10">{playerInitials(player.name, player.latinName)}</span>
        </div>

        {/* Bottom-right core specialty icon (bare glyph, no circular backing) */}
        {player.coreSpecialty && (
          <span className="absolute -bottom-1 -right-1 z-30 inline-flex items-center justify-center drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]">
            <SpecialtyIcon
              code={player.coreSpecialty}
              tier={player.coreSpecialtyTier ?? undefined}
              size="sm"
              tooltipSide="bottom"
            />
          </span>
        )}

        {onRemove && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onRemove();
            }}
            className="absolute -right-1 -top-1 z-30 hidden h-4 w-4 items-center justify-center rounded-full border border-white/20 bg-float text-on-surface/70 group-hover:flex"
            aria-label="Remove player"
          >
            <AppIcon name="close" className="text-[10px]" />
          </button>
        )}
      </div>

      <div className="mt-1 flex w-full flex-col items-center leading-tight">
        <span
          className="max-w-[104px] truncate text-center font-headline text-[13px] font-semibold [text-shadow:0_1px_3px_rgba(0,0,0,0.85)]"
          style={{ color: isHighlighted ? palette.highlightText : 'rgba(235, 245, 240, 0.95)' }}
        >
          {shownName}
        </span>
        {isRating && <MatchRatingStars rating={snapshotStarRating ?? null} variant="pitch" />}
      </div>
    </div>
  );
}
