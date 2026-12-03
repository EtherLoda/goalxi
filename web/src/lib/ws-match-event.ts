/**
 * WebSocket event → REST `MatchEvent` mapping.
 *
 * The socket carries a slightly looser shape than the REST DTO: ids arrive as
 * JSON strings (`"42"`) because the gateway serialises the integer columns
 * generously, and a few optional fields are absent rather than null. Every
 * consumer in the live view reads the REST shape, so this boundary coerces
 * once.
 *
 * Classification fields matter more than they look: the highlights rail
 * classifies *only* by the RFC 0002 `(eventClassId, outcomeId)` tuple. A
 * mapper that forgets to forward them does not degrade gracefully — it
 * empties the rail while the commentary feed keeps filling up (which is
 * exactly what happened when this mapping lived inline in the view).
 */
import type { MatchEvent } from '@/lib/api';

export interface WsMatchEventLike {
  id?: string;
  matchId: string | number;
  minute: number;
  second?: number;
  type: string;
  typeName?: string;
  teamId?: string | number;
  playerId?: string | number;
  relatedPlayerId?: string | number;
  data?: Record<string, unknown>;
  isHome?: boolean;
  playerName?: string;
  eventClassId?: number | null;
  outcomeId?: number | null;
  outcomeCode?: string | null;
  specialtyContributions?: MatchEvent['specialtyContributions'];
}

function toNumberOrUndefined(value: string | number | null | undefined): number | undefined {
  if (value == null || value === '') return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export function mapWsEventToApiEvent(wsEvent: WsMatchEventLike): MatchEvent {
  const playerId = toNumberOrUndefined(wsEvent.playerId);
  return {
    id:
      wsEvent.id ??
      `${wsEvent.type}-${wsEvent.minute}-${wsEvent.playerId ?? ''}-${wsEvent.teamId ?? ''}`,
    matchId: Number(wsEvent.matchId),
    minute: wsEvent.minute,
    second: wsEvent.second ?? 0,
    type: wsEvent.type,
    typeName: wsEvent.typeName ?? wsEvent.type,
    teamId: toNumberOrUndefined(wsEvent.teamId),
    playerId,
    relatedPlayerId: toNumberOrUndefined(wsEvent.relatedPlayerId),
    data: wsEvent.data,
    isHome: wsEvent.isHome,
    eventClassId: wsEvent.eventClassId ?? null,
    outcomeId: wsEvent.outcomeId ?? null,
    outcomeCode: wsEvent.outcomeCode ?? null,
    specialtyContributions: wsEvent.specialtyContributions,
  } as MatchEvent;
}
