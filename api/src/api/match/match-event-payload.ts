/**
 * One serialiser for a match event on the wire.
 *
 * Two places emit events to a live socket: the gateway's initial snapshot
 * (`getVisibleEvents`, on `join_match`) and the reveal scheduler's
 * `broadcastEvents` tick. They used to build the payload independently, and
 * the scheduler's copy silently drifted — it shipped `type/minute/player/data`
 * but not the RFC 0002 `(eventClassId, outcomeId)` tuple, which is the *only*
 * thing the highlights rail classifies by. The panel therefore stayed empty
 * for a reader who joined at kickoff and learned about every goal through a
 * broadcast. Keeping one mapper is what makes that class of bug impossible.
 */
import type { MatchEventEntity } from '@goalxi/database';

export interface MatchEventPayload {
  /** Legacy `type` int is gone (RFC 0002 Phase 3); this is `typeName`. */
  type: string;
  matchId: string;
  minute: number;
  teamId?: string;
  playerId?: number;
  /**
   * The second player an event names — the assister on a goal, the
   * interceptor on a `turnover`. The FE spotlights both on the pitch when the
   * reader selects the line, so it must travel with the payload the same way
   * the REST read path serves it.
   */
  relatedPlayerId?: number;
  playerName?: string;
  data?: unknown;
  eventScheduledTime?: number;
  /** Stable entity UUID — lets the frontend dedupe and key events across
   *  reconnect / replay without recomputing the legacy composite key. */
  id?: string;
  /** Backend-authoritative team side, computed at write time by the
   *  simulator. The FE treats this as the source of truth. */
  isHome?: boolean;
  /** RFC 0003 — attribution array, forwarded verbatim. */
  specialtyContributions?: unknown;
  /** RFC 0002 two-axis coding. The highlights rail classifies by this tuple. */
  eventClassId?: number | null;
  outcomeId?: number | null;
  outcomeCode?: string | null;
}

export function toMatchEventPayload(
  event: MatchEventEntity,
): MatchEventPayload {
  return {
    type: event.typeName,
    matchId: event.matchId,
    minute: event.minute,
    teamId: event.teamId,
    playerId: event.playerId,
    relatedPlayerId: event.relatedPlayerId ?? undefined,
    playerName: (event.data as { playerName?: string } | null)?.playerName,
    data: event.data,
    eventScheduledTime: event.eventScheduledTime?.getTime(),
    id: event.id,
    isHome: event.isHome ?? undefined,
    specialtyContributions: event.specialtyContributions,
    eventClassId: event.eventClassId ?? null,
    outcomeId: event.outcomeId ?? null,
    outcomeCode: event.outcomeCode ?? null,
  };
}
