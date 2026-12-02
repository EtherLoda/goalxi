/**
 * discipline.ts — pure disciplinary rules for senior official matches.
 *
 * Rules:
 *  - Direct red card (or 2nd yellow in a single match) -> 1-match suspension.
 *  - Yellow cards accumulate across official matches; reaching 3 yellows
 *    converts into a red card (1-match suspension) and resets the counter
 *    modulo 3.
 *  - Forced injury exits (`reason === 'injury_no_sub'`) reuse the `red_card`
 *    event type for pitch-state handling and are NOT disciplinary cards.
 */

export const YELLOW_CARD_SUSPENSION_THRESHOLD = 3;
export const RED_CARD_SUSPENSION_MATCHES = 1;

export interface PlayerDisciplineState {
  activeYellowCards: number;
  suspendedMatches: number;
}

export interface MatchDisciplinaryCards {
  yellowCards: number;
  redCards: number;
}

/**
 * Returns true if a match event represents a disciplinary card (excluding
 * forced injury exits recorded as `red_card` with `reason = 'injury_no_sub'`).
 */
export function isDisciplinaryCardEvent(event: {
  type?: string;
  typeName?: string;
  data?: unknown;
}): 'yellow' | 'red' | null {
  const kind = (event.type ?? event.typeName ?? '').toLowerCase();
  if (kind === 'yellow_card') return 'yellow';
  if (kind === 'red_card') {
    const reason = (event.data as { reason?: string } | null | undefined)
      ?.reason;
    if (reason === 'injury_no_sub') return null;
    return 'red';
  }
  return null;
}

/**
 * Compute the post-match disciplinary state for a player who played in an
 * official senior match.
 *
 * - Receiving a red card (direct or via 2nd yellow in the same match) adds
 *   1 suspended match per red card and leaves the pre-match active yellow
 *   counter unchanged (the in-match caution already escalated into the red).
 * - Otherwise, match yellow cards add to `activeYellowCards`; every 3 active
 *   yellows convert into a 1-match suspension and subtract 3 from the counter.
 */
export function applyMatchDiscipline(
  current: PlayerDisciplineState,
  matchCards: MatchDisciplinaryCards,
): PlayerDisciplineState {
  const prevYellows = Math.max(0, Math.floor(current.activeYellowCards || 0));
  const prevSuspended = Math.max(0, Math.floor(current.suspendedMatches || 0));
  const reds = Math.max(0, Math.floor(matchCards.redCards || 0));
  const yellows = Math.max(0, Math.floor(matchCards.yellowCards || 0));

  if (reds > 0) {
    return {
      activeYellowCards: prevYellows,
      suspendedMatches: prevSuspended + reds * RED_CARD_SUSPENSION_MATCHES,
    };
  }

  if (yellows > 0) {
    const totalYellows = prevYellows + yellows;
    const triggeredBans = Math.floor(
      totalYellows / YELLOW_CARD_SUSPENSION_THRESHOLD,
    );
    return {
      activeYellowCards: totalYellows % YELLOW_CARD_SUSPENSION_THRESHOLD,
      suspendedMatches:
        prevSuspended + triggeredBans * RED_CARD_SUSPENSION_MATCHES,
    };
  }

  return {
    activeYellowCards: prevYellows,
    suspendedMatches: prevSuspended,
  };
}
