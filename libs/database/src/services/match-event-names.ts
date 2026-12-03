/**
 * Match frozen names — per-match name dictionary for non-snapshot events.
 *
 * ## Why
 *
 * Every `match_event` row previously duplicated team names, player names,
 * and both starting elevens inside its `data` JSONB (`playerName`,
 * `assistName`, `sequence.midfieldBattle.{homeTeam,awayTeam,winner}`,
 * `sequence.attackPush.{attackingTeam,defendingTeam,attackingPlayer,
 * defendingPlayer}`, `sequence.shot.{shooter,assist}`, `player_introduction`
 * team sheets, etc.).
 *
 * Because match-time names are frozen for historical fidelity, we store the
 * `(homeTeam, awayTeam, playerId -> name, starting XI)` dictionary **once**
 * per match in `match_names`, strip the redundant strings + the `ffinalResult`
 * typo on write (`SimulationProcessor`), and transparently hydrate them back
 * on read (`MatchEventService`, `MatchLiveScheduler`).
 *
 * ## Safety contract
 *
 * `stripEventNames` only removes a name string when the corresponding ID or
 * side flag exists and resolves via `names` to the exact same string. Legacy
 * rows without a `match_names` record are returned untouched by
 * `hydrateEventNames`.
 */

export interface MatchFrozenNames {
  /** Home team name frozen at match time. */
  h: string;
  /** Away team name frozen at match time. */
  a: string;
  /** Stringified playerId -> frozen player name at match time. */
  p: Record<string, string>;
  /** Frozen starting XI for `player_introduction`: `[playerId, position]`. */
  xi?: {
    h: Array<[number, string]>;
    a: Array<[number, string]>;
  };
}

export interface NameEventShape {
  typeName?: string;
  playerId?: number | null;
  relatedPlayerId?: number | null;
  isHome?: boolean | null;
  data?: unknown;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  Boolean(v) && typeof v === 'object' && !Array.isArray(v);

const isSnapshotType = (typeName: string | undefined): boolean =>
  (typeName ?? '').toLowerCase() === 'snapshot';

const TEAM_ANNOUNCEMENT_TYPES = new Set([
  'player_introduction',
  'tactics_announcement',
  'weather_announcement',
  'attendance_announcement',
  'kickoff',
]);

function extractIntroLineup(
  rawList: unknown,
  p: Record<string, string>,
): Array<[number, string]> | null {
  if (!Array.isArray(rawList)) return null;
  const out: Array<[number, string]> = [];
  for (const entry of rawList) {
    if (!isRecord(entry)) return null;
    if (typeof entry.id !== 'number' || typeof entry.position !== 'string') {
      return null;
    }
    if (typeof entry.name === 'string' && !(String(entry.id) in p)) {
      p[String(entry.id)] = entry.name;
    }
    out.push([entry.id, entry.position]);
  }
  return out;
}

/**
 * Build the per-match frozen name dictionary from the match teams,
 * participating players, and optional `player_introduction` event payload.
 */
export function buildMatchFrozenNames(params: {
  homeTeamName: string;
  awayTeamName: string;
  players: Iterable<[number, string]>;
  introEventData?: Record<string, unknown> | null;
}): MatchFrozenNames {
  const p: Record<string, string> = {};
  for (const [id, name] of params.players) {
    p[String(id)] = name;
  }

  const out: MatchFrozenNames = {
    h: params.homeTeamName,
    a: params.awayTeamName,
    p,
  };

  if (params.introEventData) {
    const h = extractIntroLineup(params.introEventData.homePlayers, p);
    const a = extractIntroLineup(params.introEventData.awayPlayers, p);
    if (h && a) {
      out.xi = { h, a };
    }
  }

  return out;
}

/**
 * Strip redundant name strings (and the `ffinalResult` typo) from an event's
 * `data` JSONB before persistence. Does not mutate the input object.
 */
export function stripEventNames(
  event: NameEventShape & { typeName: string },
  names: MatchFrozenNames,
): Record<string, unknown> {
  if (!isRecord(event.data)) return {};
  if (isSnapshotType(event.typeName)) return event.data;

  const type = event.typeName.toLowerCase();
  const data: Record<string, unknown> = { ...event.data };

  if (type === 'player_introduction' && names.xi) {
    if (data.homeTeam === names.h) delete data.homeTeam;
    if (data.awayTeam === names.a) delete data.awayTeam;
    delete data.homePlayers;
    delete data.awayPlayers;
    return data;
  }

  if (
    event.playerId != null &&
    names.p[String(event.playerId)] === data.playerName
  ) {
    delete data.playerName;
  }

  if (
    event.relatedPlayerId != null &&
    names.p[String(event.relatedPlayerId)] === data.assistName
  ) {
    delete data.assistName;
  }

  if (data.homeTeam === names.h) delete data.homeTeam;
  if (data.awayTeam === names.a) delete data.awayTeam;

  if (
    typeof data.takerId === 'number' &&
    names.p[String(data.takerId)] === data.takerName
  ) {
    delete data.takerName;
  }

  if (type === 'turnover' && event.relatedPlayerId != null) {
    const relatedName = names.p[String(event.relatedPlayerId)];
    if (relatedName !== undefined) {
      if (data.tacklerName === relatedName) delete data.tacklerName;
      if (data.defenderName === relatedName) delete data.defenderName;
    }
  }

  if (type === 'substitution') {
    if (
      typeof data.playerInId === 'number' &&
      names.p[String(data.playerInId)] === data.playerInName
    ) {
      delete data.playerInName;
    }
    if (
      typeof data.playerOutId === 'number' &&
      names.p[String(data.playerOutId)] === data.playerOutName
    ) {
      delete data.playerOutName;
    }
  }

  if (isRecord(data.sequence)) {
    const seq: Record<string, unknown> = { ...data.sequence };

    if (isRecord(seq.midfieldBattle)) {
      const mb: Record<string, unknown> = { ...seq.midfieldBattle };
      if (mb.homeTeam === names.h) delete mb.homeTeam;
      if (mb.awayTeam === names.a) delete mb.awayTeam;
      if (mb.winner === names.h) mb.winner = 'h';
      else if (mb.winner === names.a) mb.winner = 'a';
      seq.midfieldBattle = mb;
    }

    if (isRecord(seq.attackPush)) {
      const ap: Record<string, unknown> = { ...seq.attackPush };
      if (typeof event.isHome === 'boolean') {
        const atkTeam = event.isHome ? names.h : names.a;
        const defTeam = event.isHome ? names.a : names.h;
        if (ap.attackingTeam === atkTeam) delete ap.attackingTeam;
        if (ap.defendingTeam === defTeam) delete ap.defendingTeam;
      }
      if (
        typeof ap.attackingPlayerId === 'number' &&
        names.p[String(ap.attackingPlayerId)] === ap.attackingPlayer
      ) {
        delete ap.attackingPlayer;
      }
      if (
        typeof ap.defendingPlayerId === 'number' &&
        names.p[String(ap.defendingPlayerId)] === ap.defendingPlayer
      ) {
        delete ap.defendingPlayer;
      }
      seq.attackPush = ap;
    }

    if (isRecord(seq.shot)) {
      const shot: Record<string, unknown> = { ...seq.shot };
      if (
        typeof shot.shooterId === 'number' &&
        names.p[String(shot.shooterId)] === shot.shooter
      ) {
        delete shot.shooter;
      }
      if (
        typeof shot.assistId === 'number' &&
        names.p[String(shot.assistId)] === shot.assist
      ) {
        delete shot.assist;
      }
      seq.shot = shot;
    }

    data.sequence = seq;
  }

  if (data.ffinalResult !== undefined) {
    const shotResult = isRecord(data.sequence) && isRecord(data.sequence.shot)
      ? data.sequence.shot.result
      : undefined;
    if (shotResult !== data.ffinalResult && data.result === undefined) {
      data.result = data.ffinalResult;
    }
    delete data.ffinalResult;
  }

  return data;
}

/**
 * Restore frozen names into an event's `data` JSONB on read without mutating
 * the input object or overwriting any field that is already present.
 */
export function hydrateEventNames<T extends NameEventShape>(
  event: T,
  names: MatchFrozenNames | null | undefined,
): T {
  if (!names) return event;
  if (isSnapshotType(event.typeName)) return event;
  if (!isRecord(event.data)) return event;

  const type = (event.typeName ?? '').toLowerCase();
  const data: Record<string, unknown> = { ...event.data };

  if (TEAM_ANNOUNCEMENT_TYPES.has(type)) {
    if (data.homeTeam === undefined) data.homeTeam = names.h;
    if (data.awayTeam === undefined) data.awayTeam = names.a;
  }

  if (type === 'player_introduction' && names.xi) {
    if (data.homePlayers === undefined) {
      data.homePlayers = names.xi.h.map(([id, position]) => ({
        id,
        name: names.p[String(id)] ?? '',
        position,
      }));
    }
    if (data.awayPlayers === undefined) {
      data.awayPlayers = names.xi.a.map(([id, position]) => ({
        id,
        name: names.p[String(id)] ?? '',
        position,
      }));
    }
  }

  if (data.playerName === undefined && event.playerId != null) {
    const name = names.p[String(event.playerId)];
    if (name !== undefined) data.playerName = name;
  }

  if (data.assistName === undefined && event.relatedPlayerId != null) {
    const name = names.p[String(event.relatedPlayerId)];
    if (name !== undefined) data.assistName = name;
  }

  if (type === 'turnover' && event.relatedPlayerId != null) {
    const relatedName = names.p[String(event.relatedPlayerId)];
    if (relatedName !== undefined) {
      if (data.tacklerName === undefined) data.tacklerName = relatedName;
      if (data.defenderName === undefined) data.defenderName = relatedName;
    }
  }

  if (data.takerName === undefined && typeof data.takerId === 'number') {
    const taker = names.p[String(data.takerId)];
    if (taker !== undefined) data.takerName = taker;
  }

  if (type === 'substitution') {
    if (data.playerInName === undefined && typeof data.playerInId === 'number') {
      const name = names.p[String(data.playerInId)];
      if (name !== undefined) data.playerInName = name;
    }
    if (data.playerOutName === undefined && typeof data.playerOutId === 'number') {
      const name = names.p[String(data.playerOutId)];
      if (name !== undefined) data.playerOutName = name;
    }
  }

  if (isRecord(data.sequence)) {
    const seq: Record<string, unknown> = { ...data.sequence };

    if (isRecord(seq.midfieldBattle)) {
      const mb: Record<string, unknown> = { ...seq.midfieldBattle };
      if (mb.homeTeam === undefined) mb.homeTeam = names.h;
      if (mb.awayTeam === undefined) mb.awayTeam = names.a;
      if (mb.winner === 'h') mb.winner = names.h;
      else if (mb.winner === 'a') mb.winner = names.a;
      seq.midfieldBattle = mb;
    }

    if (isRecord(seq.attackPush)) {
      const ap: Record<string, unknown> = { ...seq.attackPush };
      if (typeof event.isHome === 'boolean') {
        if (ap.attackingTeam === undefined) {
          ap.attackingTeam = event.isHome ? names.h : names.a;
        }
        if (ap.defendingTeam === undefined) {
          ap.defendingTeam = event.isHome ? names.a : names.h;
        }
      }
      if (
        ap.attackingPlayer === undefined &&
        typeof ap.attackingPlayerId === 'number'
      ) {
        const name = names.p[String(ap.attackingPlayerId)];
        if (name !== undefined) ap.attackingPlayer = name;
      }
      if (
        ap.defendingPlayer === undefined &&
        typeof ap.defendingPlayerId === 'number'
      ) {
        const name = names.p[String(ap.defendingPlayerId)];
        if (name !== undefined) ap.defendingPlayer = name;
      }
      seq.attackPush = ap;
    }

    if (isRecord(seq.shot)) {
      const shot: Record<string, unknown> = { ...seq.shot };
      if (shot.shooter === undefined && typeof shot.shooterId === 'number') {
        const name = names.p[String(shot.shooterId)];
        if (name !== undefined) shot.shooter = name;
      }
      if (shot.assist === undefined && typeof shot.assistId === 'number') {
        const name = names.p[String(shot.assistId)];
        if (name !== undefined) shot.assist = name;
      }
      seq.shot = shot;
    }

    data.sequence = seq;
  }

  return { ...event, data };
}

export function hydrateEventsNames<T extends NameEventShape>(
  events: T[],
  names: MatchFrozenNames | null | undefined,
): T[] {
  if (!names) return events;
  return events.map((e) => hydrateEventNames(e, names));
}
