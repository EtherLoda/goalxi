/**
 * The club badge slot: match hero, dashboard, anywhere a team needs a face.
 *
 * Shaped as a rounded square rather than a circle because crest uploads are
 * real: badges are square art, and a circle would crop their corners. The
 * dashboard passes `shape="round"` where the surrounding layout is circular.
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
  /** Defaults to the hero's rounded square. */
  shape?: 'square' | 'round';
  /** Pixel size of the tile. */
  size?: number;
  className?: string;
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

export function TeamCrest({
  name,
  logo,
  tone,
  shape = 'square',
  size = 48,
  className = '',
}: TeamCrestProps) {
  const [broken, setBroken] = useState(false);
  const palette = TONE[tone];
  const showImage = Boolean(logo) && !broken;
  const radius = shape === 'round' ? 'rounded-full' : 'rounded-xl';
  const textSize = size >= 80 ? 'text-xl' : size >= 56 ? 'text-base' : 'text-sm';

  return (
    <div
      className={`flex shrink-0 items-center justify-center overflow-hidden border-2 ${radius} ${palette.tile} ${className}`}
      style={{ width: size, height: size }}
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
        <span className={`font-headline font-black ${textSize} ${palette.text}`}>
          {teamInitials(name)}
        </span>
      )}
    </div>
  );
}
