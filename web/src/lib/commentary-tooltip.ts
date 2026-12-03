/**
 * Hover label for a commentary row: which lane, how the ball was struck, what
 * came of it — e.g. 中路 · 抽射 · 进球, or 角球 · 头球 · 进球.
 *
 * The row already says all of this in prose, but scanning a long transcript
 * means reading glyphs, and "which ball went in" is a different question from
 * "what happened next". A three-word strip answers it without re-reading the
 * sentence.
 *
 * Returns i18n keys (relative to the `commentary` namespace), not text: the
 * resolver stays pure and locale-free so it can be unit-tested, and the caller
 * does the lookup.
 */

export interface CommentaryTooltipEvent {
  type?: string;
  typeName?: string;
  data?: unknown;
}

/** Engine `shotType` before it was spelled out as a word. */
const LEGACY_SHOT_TYPES: Record<string, string> = {
  '0': 'header',
  '1': 'one_on_one',
  '2': 'normal',
  '3': 'rebound',
  '4': 'long_shot',
};

/** Types we have a `commentary.label.*` entry for. Anything else gets no
 *  tooltip rather than a leaked translation key. */
const LABEL_TYPES = new Set([
  'goal',
  'miss',
  'save',
  'shot',
  'corner',
  'free_kick',
  'penalty',
  'penalty_goal',
  'penalty_miss',
  'foul',
  'yellow_card',
  'red_card',
  'substitution',
  'tactical_change',
  'injury',
  'kickoff',
  'half_time',
  'second_half',
  'full_time',
  'weather_announcement',
  'attendance_announcement',
  'player_introduction',
  'tactics_announcement',
  'forfeit',
  'interception',
]);

const SET_PIECE_LABELS: Record<string, string> = {
  corner: 'corner',
  penalty: 'penalty',
};

/** Types that describe a strike on goal. `TURNOVER`, `CORNER` and friends
 *  carry a `lane` too, so the type is the only reliable "this was a shot"
 *  signal when the payload has no `shot` object. */
const SHOT_TYPES = /^(GOAL|SAVE|MISS|SHOT|PENALTY_GOAL|PENALTY_MISS|OWN_GOAL)/;

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

function readString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

/** `SHOT.SAVE` → `save`; used to name the event when nothing more specific
 *  is known. */
function bareType(name: string): string {
  return name.toLowerCase().replace(/^shot[._]/, '');
}

function normalizeShotType(value: string | null): string | null {
  if (!value) return null;
  const direct = LEGACY_SHOT_TYPES[value];
  if (direct) return direct;
  return value.toLowerCase();
}

export function commentaryTooltipKeys(event: CommentaryTooltipEvent): string[] {
  const type = String(event.typeName ?? event.type ?? '').toUpperCase();
  const data = asRecord(event.data) ?? {};
  const sequence = asRecord(data.sequence);
  // Persisted rows keep the shot under `data.sequence.shot`; live frames and
  // the older shape put it at `data.shot`.
  const shot = asRecord(data.shot) ?? asRecord(sequence?.shot);

  const setPiece = readString(data.setPieceType)?.toLowerCase() ?? null;
  const finish = readString(data.finish)?.toLowerCase() ?? null;
  const lane = readString(data.lane)?.toLowerCase() ?? null;
  const shotType = normalizeShotType(readString(shot?.shotType));
  const result = readString(data.result)?.toLowerCase() ?? null;

  const scored = type.includes('GOAL') || result === 'goal';
  // A lane alone does not make a shot: turnovers carry the lane of the duel
  // that ended the move, and reading them as "centre · off target" labels an
  // interception as a miss. Only a real shot object, or a shot-family event,
  // qualifies.
  const hasShot = Boolean(shot) || SHOT_TYPES.test(type);
  const missed = hasShot && (/MISS|OFF_TARGET/.test(type) || result === 'miss');
  const outcome =
    scored ? 'goal' : /SAVE/.test(type) || result === 'save' ? 'save' : missed ? 'miss' : null;

  const keys: string[] = [];

  if (/TURNOVER|INTERCEPTION/.test(type)) {
    // A tackle is one act with two possible sequels, and they read very
    // differently: the ball is won and the team breaks (a counter is coming),
    // or the attack is simply snuffed out. The feed's prose already splits on
    // the same flag — see `formatTurnoverCommentary`.
    const attackPush = asRecord(sequence?.attackPush);
    const counter = data.via === 'intercept' || data.counterAttacking === true;
    const stopped = attackPush?.success === false;
    keys.push('label.interception');
    if (counter) keys.push('turnoverOutcome.counter');
    else if (stopped) keys.push('turnoverOutcome.stopped');
    return keys;
  }

  if (setPiece) {
    // A set piece is identified by how it started, so the delivery comes
    // first and the finish/outcome hang off it.
    const label = SET_PIECE_LABELS[setPiece] ?? 'free_kick';
    keys.push(`label.${label}`);
    if (finish) keys.push(`finishNoun.${finish}`);
    if (outcome) keys.push(`outcome.${outcome}`);
    return keys;
  }

  if (hasShot) {
    if (lane) keys.push(`lane.${lane}`);
    if (shotType) keys.push(`shotType.${shotType}`);
    if (outcome) keys.push(`outcome.${outcome}`);
    if (keys.length) return keys;
  }

  const label = bareType(type);
  if (LABEL_TYPES.has(label)) keys.push(`label.${label}`);
  return keys;
}
