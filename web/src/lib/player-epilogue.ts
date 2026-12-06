export const PLAYER_EPILOGUE_KEYS = [
  "epilogue0",
  "epilogue1",
  "epilogue2",
  "epilogue3",
  "epilogue4",
  "epilogue5",
  "epilogue6",
  "epilogue7",
  "epilogue8",
  "epilogue9",
  "epilogue10",
  "epilogue11",
  "epilogue12",
  "epilogue13",
  "epilogue14",
  "epilogue15",
  "epilogue16",
  "epilogue17",
  "epilogue18",
  "epilogue19",
  "epilogue20",
  "epilogue21",
  "epilogue22",
  "epilogue23",
] as const;

export type PlayerEpilogueKey = (typeof PLAYER_EPILOGUE_KEYS)[number] | "default";

/**
 * Deterministic post-football epilogue key for a released or retired player.
 * Hashing the player id keeps the same player's story consistent across
 * refreshes and across match reports / profile links.
 */
export function playerEpilogueKey(
  playerId: number | string | null | undefined,
): PlayerEpilogueKey {
  const num =
    typeof playerId === "number"
      ? playerId
      : typeof playerId === "string" && /^\d+$/.test(playerId)
        ? Number.parseInt(playerId, 10)
        : NaN;
  if (!Number.isFinite(num) || num <= 0) return "default";
  const hash = Math.imul(num, 2654435761) >>> 0;
  return PLAYER_EPILOGUE_KEYS[hash % PLAYER_EPILOGUE_KEYS.length];
}
