/**
 * The club badge slot on the match hero.
 *
 * Shaped as a rounded square rather than a circle because a crest upload is
 * coming: real badges are square art, and a circle would crop their corners.
 * Until an image exists the tile falls back to two initials.
 *
 * The tile is deliberately not an `<img>` swap-in-place: a missing or broken
 * image falls back to the initials, so a half-uploaded crest does not leave a
 * hole in the scoreboard.
 */

import { useState } from 'react';
import { teamInitials } from '@/lib/team-initials';

export interface TeamCrestProps {
  name: string;
  /** Square badge art, already sized for the tile. */
  logo?: string | null;
  /** `home` paints the host green, `away` paints the visitor sand. */
  tone: 'home' | 'away';
}

const TONE = {
  home: {
    tile: 'bg-primary/10 border-primary/40 shadow-[0_0_18px_rgba(0,228,121,0.3)]',
    text: 'text-primary',
  },
  away: {
    tile: 'bg-secondary/10 border-secondary/40 shadow-[0_0_18px_rgba(255,219,157,0.25)]',
    text: 'text-secondary',
  },
} as const;

export function TeamCrest({ name, logo, tone }: TeamCrestProps) {
  const [broken, setBroken] = useState(false);
  const palette = TONE[tone];
  const showImage = Boolean(logo) && !broken;

  return (
    <div
      className={`mt-1 flex h-12 w-12 md:h-14 md:w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl border-2 ${palette.tile}`}
      title={name}
    >
      {showImage ? (
        // eslint-disable-next-line @next/next/no-img-element -- badges are remote, arbitrary-sized art
        <img
          src={logo ?? undefined}
          alt=""
          className="h-full w-full object-cover"
          onError={() => setBroken(true)}
        />
      ) : (
        <span className={`font-headline font-black text-sm md:text-base ${palette.text}`}>
          {teamInitials(name)}
        </span>
      )}
    </div>
  );
}
