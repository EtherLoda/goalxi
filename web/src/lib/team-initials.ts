/**
 * Two-letter crest text for a club whose badge image has not been uploaded yet.
 *
 * The rule differs by script rather than by word count, because the two
 * languages abbreviate in different ways:
 *
 * - Han characters are already one syllable each, so a Chinese club keeps its
 *   first two characters: 镇江建工 → 镇江.
 * - Latin names abbreviate by initials, so "Hello Goalxi FC" → HG, not HE.
 *   A single-word Latin name has no initials to take, so it keeps its first
 *   two letters: Arsenal → AR.
 *
 * Two letters is the most that fits a 56px tile next to a 40px score, and the
 * full name is always printed right above it — the tile is a visual anchor,
 * not a second copy of the name.
 */

const HAN = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;

export const MAX_CREST_INITIALS = 2;

export function teamInitials(name: string | null | undefined, max = MAX_CREST_INITIALS): string {
  const trimmed = (name ?? '').trim();
  if (!trimmed) return '';

  const words = trimmed.split(/[\s\-_.]+/).filter(Boolean);
  if (words.length === 0) return '';

  // Han (and kana) names keep their first N characters.
  if (HAN.test(words[0][0] ?? '')) {
    const joined = words.join('');
    return [...joined].slice(0, max).join('');
  }

  if (words.length >= 2) {
    return words
      .map((word) => [...word][0] ?? '')
      .join('')
      .slice(0, max)
      .toUpperCase();
  }

  return [...words[0]].slice(0, max).join('').toUpperCase();
}
