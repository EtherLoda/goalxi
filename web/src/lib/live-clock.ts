/**
 * The live clock, mirrored from the API's `computeCurrentInGameMinute`.
 *
 * Why the client needs its own copy
 * ─────────────────────────────────
 * The server broadcasts `score_update` only when it reveals new events (the
 * cron ticks every 5s and returns early when nothing is due). Between two
 * revelations — which in-game can be several minutes apart — nothing arrives,
 * so a clock that just renders `matchState.currentMinute` freezes. The user
 * sees "29'" while the match is at 32'.
 *
 * The mapping is deterministic: the sim publishes a per-event
 * `eventScheduledTime` that maps an in-game minute onto wall-clock minutes
 * since kickoff, encoding the half-time break and the per-half injury time.
 * Inverting it gives "what minute is it, given the time now", which is what a
 * broadcast clock does — it advances every second without any event.
 *
 *   1H regulation  minute 1..45      → kickoff + 1..45 min
 *   1H injury      minute 46..45+N1  → kickoff + 46..45+N1 min
 *   <HT break>                       → frozen on 45+N1 until kickoff + 60
 *   2H regulation  minute 46..90     → kickoff + 61..105 min  (offset +15)
 *   2H injury      minute 91..90+N2  → kickoff + 106..105+N2 min
 *
 * Keep this in sync with `api/src/api/match/match-current-minute.ts`; both
 * sides are covered by specs that pin the same anchors.
 */
export interface LiveClockMatch {
  /** Kickoff instant — the ISO string the WS `match_state` carries. */
  scheduledAt: string | Date;
  firstHalfInjuryTime?: number | null;
  secondHalfInjuryTime?: number | null;
  extraTimeFirstHalfInjury?: number | null;
  extraTimeSecondHalfInjury?: number | null;
  hasExtraTime?: boolean | null;
}

const REG_HALF_MIN = 45;
const SECOND_HALF_START_REAL_MIN = 60;
const SECOND_HALF_OFFSET = 15;

function clamp(value: number, lo: number, hi: number): number {
  if (value < lo) return lo;
  if (value > hi) return hi;
  return value;
}

/**
 * In-game minute at wall-clock instant `now` (ms since epoch).
 *
 * Returns 0 before kickoff and freezes on the final whistle afterwards, so
 * the caller can render it unconditionally.
 */
export function computeCurrentInGameMinute(
  match: LiveClockMatch,
  now: number = Date.now(),
): number {
  const n1 = match.firstHalfInjuryTime ?? 0;
  const n2 = match.secondHalfInjuryTime ?? 0;
  const etN1 = match.extraTimeFirstHalfInjury ?? 0;
  const etN2 = match.extraTimeSecondHalfInjury ?? 0;
  const hasExtraTime = Boolean(match.hasExtraTime);

  const kickoffMs = new Date(match.scheduledAt).getTime();
  if (Number.isNaN(kickoffMs)) return 0;

  const elapsedMin = (now - kickoffMs) / 60_000;
  if (elapsedMin < 0) return 0;

  const h1EndMinute = REG_HALF_MIN + n1;
  if (elapsedMin <= h1EndMinute) {
    return clamp(Math.floor(elapsedMin), 0, h1EndMinute);
  }

  if (elapsedMin < SECOND_HALF_START_REAL_MIN) {
    return h1EndMinute;
  }

  const h2EndMinute = 90 + n2;
  if (elapsedMin <= 105 + n2) {
    return clamp(
      Math.max(46, Math.floor(elapsedMin - SECOND_HALF_OFFSET)),
      46,
      h2EndMinute,
    );
  }

  if (!hasExtraTime) {
    return h2EndMinute;
  }

  if (elapsedMin <= 110 + n2) {
    return h2EndMinute;
  }
  if (elapsedMin <= 120 + etN1) {
    return clamp(
      Math.max(91, Math.floor(elapsedMin - SECOND_HALF_OFFSET)),
      91,
      105 + etN1,
    );
  }
  if (elapsedMin <= 125 + etN1) {
    return 105 + etN1;
  }
  if (elapsedMin <= 140 + etN2) {
    return clamp(
      Math.max(106, Math.floor(elapsedMin - SECOND_HALF_OFFSET)),
      106,
      120 + etN2,
    );
  }
  return 120 + etN2;
}
