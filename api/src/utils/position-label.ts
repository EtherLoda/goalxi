import { BadRequestException } from '@nestjs/common';

/** Shirt numbers a manager can hand out (2026-11-24: 1-50). */
export const SHIRT_NUMBER_MIN = 1;
export const SHIRT_NUMBER_MAX = 50;

/**
 * Pitch positions a manager can pick for an OUTFIELD senior player
 * (2026-11-24). Goalkeepers are always GK and carry no position.
 * Keep in sync with `web/src/lib/player-labels.ts`.
 */
export const PLAYER_POSITION_OPTIONS = [
  'CB', 'LB', 'RB', 'WB',
  'DM', 'CM', 'AM', 'LM', 'RM',
  'LW', 'RW', 'CF', 'ST',
] as const;

/** null/blank clears; anything else must be one of the options. */
export function normalizePositionLabel(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw !== 'string') {
    throw new BadRequestException('position must be a string or null');
  }
  const value = raw.trim().toUpperCase();
  if (!value) return null;
  if (!(PLAYER_POSITION_OPTIONS as readonly string[]).includes(value)) {
    throw new BadRequestException(
      'position must be one of ' + PLAYER_POSITION_OPTIONS.join(', '),
    );
  }
  return value;
}

/** Shirt number 1-50, or null to clear. */
export function normalizeShirtNumber(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const n = typeof raw === 'string' ? Number(raw.trim()) : raw;
  if (
    typeof n !== 'number' ||
    !Number.isInteger(n) ||
    n < SHIRT_NUMBER_MIN ||
    n > SHIRT_NUMBER_MAX
  ) {
    throw new BadRequestException(
      `shirtNumber must be an integer from ${SHIRT_NUMBER_MIN} to ${SHIRT_NUMBER_MAX}`,
    );
  }
  return n;
}
