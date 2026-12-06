'use client';

import { AppIcon } from "@/components/icons/AppIcon";
import React, { useMemo } from 'react';
import { useLocale } from 'next-intl';
import { MatchRatingStars } from '@/components/player/MatchRatingStars';
import { FormDots, StaminaBattery } from '@/components/player/ConditionMeters';
import { SpecialtyIcon } from '@/components/player/SpecialtyIcon';
import type { Player } from '@/lib/api';
import { conditionLabel } from '@/lib/condition-tone';
import { playerInitials, playerShortName } from '@/lib/player-name';
import { calculateFullStaminaSlotRating } from '@/lib/position-rating';
import { positionShortLabel } from '../shared/position-legend';
import { usePlayerDrag } from '../shared/usePlayerDrag';
import { isPitchSlot, type PitchSlot } from '../types';
import { MatchPlayerMarker } from '../../match/MatchPlayerMarker';

interface PlayerMarkerProps {
  player: Player;
  slot: PitchSlot;
  isGkSlot: boolean;
  isSelected?: boolean;
  isDragging?: boolean;
  isSubstitute?: boolean;
  onClick?: () => void;
  onRemove?: () => void;
  onDragStart?: (e: React.DragEvent) => void;
  onDragEnd?: (e: React.DragEvent) => void;
  /**
   * Snapshot-driven fitness factor (0–1 from ConditionSystem) and power
   * rating 0–20. When provided, the coloured ring + power badge
   * design is shown. When undefined (editor / tactics mode), the
   * original form-dot / stamina-bar layout is shown.
   */
  /**
   * True while a player is dragged over this occupied slot. The empty slots
   * already light up on drag-over; a filled slot needs the same response so
   * the player can tell a drop will SWAP rather than do nothing.
   */
  isDropTarget?: boolean;
  isYouth?: boolean;
  snapshotFitness?: number;
  snapshotStarRating?: number;
}

/**
 * Pitch-positioned player card. Round avatar + label below, with a
 * hover-revealed vertical 4-dot form meter on the left and a vertical
 * stamina battery on the right. The whole element is draggable (drags set
 * the player id via custom MIME).
 *
 * When `snapshotFitness` or `snapshotStarRating` is provided, delegates
 * to `MatchPlayerMarker` for the live match view.
 */
export function PlayerMarker({
  player,
  slot,
  isGkSlot,
  isSelected = false,
  isDragging = false,
  isSubstitute = false,
  isDropTarget = false,
  isYouth = false,
  onClick,
  onRemove,
  onDragStart,
  onDragEnd,
  snapshotFitness,
  snapshotStarRating,
}: PlayerMarkerProps) {
  const locale = useLocale();
  const shortName = playerShortName(player.name, player.latinName, locale);
  const initials = playerInitials(player.name, player.latinName);
  const isLiveMatch = snapshotFitness !== undefined || snapshotStarRating !== undefined;
  const onPitch = isPitchSlot(slot);
  const slotRating = useMemo(
    () =>
      !isLiveMatch && !isYouth && onPitch
        ? calculateFullStaminaSlotRating(player, slot)
        : null,
    [isLiveMatch, isYouth, onPitch, player, slot],
  );
  const drag = usePlayerDrag(player.id, {
    onStart: onDragStart,
    onEnd: onDragEnd ? () => onDragEnd({} as React.DragEvent) : undefined,
    sourceSlot: slot,
    preview: { initials, isGoalkeeper: player.isGoalkeeper },
  });

  // Live match view — delegate to dedicated component
  if (isLiveMatch) {
    return (
      <MatchPlayerMarker
        player={player}
        slot={slot}
        isGkSlot={isGkSlot}
        isSelected={isSelected}
        isDragging={isDragging}
        isSubstitute={isSubstitute}
        onClick={onClick}
        onRemove={onRemove}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        snapshotFitness={snapshotFitness}
        snapshotStarRating={snapshotStarRating}
      />
    );
  }

  // Editor / tactics view — hover-revealed form dots & stamina battery
  const formLabel = conditionLabel(player.form, locale);
  const staminaLabel = conditionLabel(player.stamina, locale);

  // V03: the three ring colours now mean three different things. Green is the
  // primary action ("let go here and it will land"); gold is a warning (the
  // GK slot, unsaved changes); selection gets a neutral ring. Selecting a
  // player is not an action and must not borrow the action colour.
  const ringClass = isDropTarget
    ? 'ring-2 ring-primary ring-offset-2 ring-offset-surface'
    : isSelected
      ? 'ring-2 ring-on-surface/60 ring-offset-2 ring-offset-surface'
      : '';

  return (
    <div
      // V01/V02: the old `transition-all` here animated layout properties too
      // (width, height, transform), which is what produced the 300ms judder
      // when the pitch re-laid out; and `scale-105` on selection moved the
      // card out of the slot it is meant to mark. Selection is the ring on
      // the avatar instead, and only paint properties transition here.
      className={`group relative flex select-none flex-col items-center gap-1 transition-[opacity,color] duration-base ${
        isDragging ? 'opacity-30' : ''
      }`}
      draggable
      onDragStart={drag.onDragStart}
      onDragEnd={drag.onDragEnd}
      onClick={onClick}
      role="button"
      tabIndex={0}
      aria-label={
        isYouth
          ? `${player.name}${player.position ? ` (${player.position})` : ''}`
          : `${player.name} (${player.position}) — stamina ${player.stamina}, form`
      }
    >
      <div className="relative flex items-center justify-center">
        {/* Form — 4 half-step dots on the LEFT of the avatar, shown on hover (hidden for youth) */}
        {!isYouth && (
          <div className="pointer-events-none absolute -left-3.5 top-1/2 -translate-y-1/2 opacity-0 transition-opacity duration-base group-hover:opacity-100 group-focus-visible:opacity-100">
            <FormDots
              value={player.form}
              orientation="vertical"
              dotSize={7}
              label={formLabel}
              data-testid="pitch-marker-status"
            />
          </div>
        )}

        {/* Avatar */}
        <div
          className={`relative w-[52px] h-[52px] rounded-full flex items-center justify-center font-headline text-base font-extrabold leading-none tracking-wide uppercase cursor-grab active:cursor-grabbing transition-[box-shadow] duration-base ${
            isGkSlot
              ? 'bg-tertiary/20 border-2 border-tertiary text-tertiary'
              : 'bg-primary/15 border-2 border-primary text-primary'
          } ${ringClass}`}
        >
          {initials}
          {onRemove && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onRemove();
              }}
              className="absolute -top-2 -right-2 w-5 h-5 rounded-full bg-surface-container-highest border border-outline-variant/40 text-on-surface-variant hover:text-error opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center"
              aria-label="Remove player"
            >
              <AppIcon name="close" className="text-[12px]" />
            </button>
          )}
        </div>

        {/* Right side: hover-revealed stamina battery (hidden for youth) + always-visible specialty below it */}
        <div className="absolute -right-[18px] top-1/2 flex -translate-y-1/2 flex-col items-center gap-[3px]">
          {!isYouth && (
            <div className="pointer-events-none opacity-0 transition-opacity duration-base group-hover:opacity-100 group-focus-visible:opacity-100">
              <StaminaBattery
                value={player.stamina}
                orientation="vertical"
                label={`${staminaLabel} (${player.stamina}/8)`}
                data-testid="pitch-marker-status"
              />
            </div>
          )}
          {player.coreSpecialty ? (
            <SpecialtyIcon
              code={player.coreSpecialty}
              tier={player.coreSpecialtyTier}
              size="sm"
              tooltipSide="bottom"
            />
          ) : null}
        </div>
      </div>

      {/* Bottom: on pitch show name + 100%-stamina slot stars; bench shows slot + name */}
      <div className="flex flex-col items-center leading-none">
        {onPitch ? (
          <>
            <span className="font-headline font-bold text-kicker text-on-surface truncate max-w-[76px]">
              {shortName}
            </span>
            {!isYouth && <MatchRatingStars rating={slotRating} variant="pitch" />}
          </>
        ) : (
          <>
            <span className="font-label text-kicker tracking-widest uppercase text-outline">
              {positionShortLabel(slot)}
            </span>
            <span className="font-headline font-bold text-kicker text-on-surface truncate max-w-[64px]">
              {shortName}
            </span>
          </>
        )}
      </div>
    </div>
  );
}
