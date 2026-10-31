'use client';

import { useState } from 'react';

interface UserAvatarProps {
  /** Display name — used for the initials fallback and the alt text. */
  name: string;
  avatar?: string | null;
  /** Rendered edge length in CSS pixels. */
  size?: number;
  className?: string;
}

/** Two-letter monogram: the first letters of up to two words, uppercased. */
function initialsOf(name: string): string {
  const words = name
    .trim()
    .split(/[\s_-]+/)
    .filter(Boolean);
  if (words.length === 0) return '?';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

/**
 * Round user avatar with an initials fallback.
 *
 * A broken image URL falls back to the monogram rather than a broken-image
 * glyph, which is the common case for avatars that were deleted from storage.
 */
export function UserAvatar({ name, avatar, size = 48, className = '' }: UserAvatarProps) {
  const [failed, setFailed] = useState(false);

  const showImage = Boolean(avatar) && !failed;

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-outline-variant/25 bg-surface-container ${className}`}
      style={{ width: size, height: size }}
    >
      {showImage ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={avatar ?? ''}
          alt={name}
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
        />
      ) : (
        <span
          className="font-headline font-black tracking-wide text-primary"
          style={{ fontSize: Math.max(12, Math.round(size * 0.34)) }}
        >
          {initialsOf(name)}
        </span>
      )}
    </span>
  );
}

export default UserAvatar;
