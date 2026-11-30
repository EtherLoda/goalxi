const ROMAN_TIERS: readonly string[] = [
  '',
  'I',
  'II',
  'III',
  'IV',
  'V',
  'VI',
  'VII',
  'VIII',
  'IX',
  'X',
];

const ROMAN_TO_TIER: Readonly<Record<string, number>> = {
  I: 1,
  II: 2,
  III: 3,
  IV: 4,
  V: 5,
  VI: 6,
  VII: 7,
  VIII: 8,
  IX: 9,
  X: 10,
};

/** Default country code while only China is active (multi-country ready). */
export const DEFAULT_COUNTRY_CODE = 'CN';

/**
 * Format a league's canonical Hattrick-style code from `(tier, tierDivision)`:
 *   - Tier 1 → `I`
 *   - Tier 2, Division 3 → `II.3`
 *   - Tier 4, Division 26 → `IV.26`
 */
export function formatLeagueCode(tier: number, tierDivision: number): string {
  const roman = ROMAN_TIERS[tier] || `L${tier}`;
  if (tier === 1) {
    return roman;
  }
  return `${roman}.${tierDivision}`;
}

/**
 * Parse a user search query for a league code:
 *   - `I` → `{ tier: 1 }`
 *   - `II` → `{ tier: 2 }`
 *   - `II.3` / `ii.3` / `2.3` / `L2-3` / `L2.3` → `{ tier: 2, tierDivision: 3 }`
 *   - `IV.26` / `4.26` / `L4-26` → `{ tier: 4, tierDivision: 26 }`
 */
export function parseLeagueCodeQuery(
  raw: string,
): { tier: number; tierDivision?: number } | null {
  const trimmed = raw.trim().toUpperCase();
  if (!trimmed) return null;

  // Roman numerals: I, II, II.3, IV.26, III-12
  const romanMatch = /^(X|IX|VIII|VII|VI|V|IV|III|II|I)(?:[.\-\s]+(\d+))?$/.exec(
    trimmed,
  );
  if (romanMatch) {
    const tier = ROMAN_TO_TIER[romanMatch[1]];
    if (!tier) return null;
    if (romanMatch[2]) {
      const tierDivision = Number(romanMatch[2]);
      if (tierDivision < 1) return null;
      return { tier, tierDivision };
    }
    return { tier };
  }

  // Numeric shorthand: 4.26, L4-26, L2.3, L1
  const numMatch = /^L?(\d+)(?:[.\-\s]+(\d+))?$/.exec(trimmed);
  if (numMatch) {
    const tier = Number(numMatch[1]);
    if (tier < 1 || tier > 10) return null;
    if (numMatch[2]) {
      const tierDivision = Number(numMatch[2]);
      if (tierDivision < 1) return null;
      return { tier, tierDivision };
    }
    // Only match bare `L1`..`L10`, not arbitrary plain numbers like "2" unless prefixed
    if (trimmed.startsWith('L')) {
      return { tier };
    }
  }

  return null;
}
