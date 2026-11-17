/**
 * RFC 0002 — Youth Academy feature switch.
 *
 * Default is OFF. While off, every youth surface must behave exactly as it
 * did during the freeze: no academy rows are read, no youth offer is
 * generated, no youth match is created, `ScoutsService.selectCandidate`
 * keeps creating senior players. M0 ships the flag unused so the M1 wiring
 * can be reverted by environment alone.
 *
 * Read from `process.env` directly rather than through Nest's ConfigService
 * because `libs/database` is shared with the orchestrator and the engine,
 * neither of which builds the API's config module. Accepts `1`/`true`
 * (case-insensitive) as ON; anything else, including unset, is OFF.
 */
export const YOUTH_FEATURE_ENV = 'YOUTH_ENABLED';

export function isYouthEnabled(
  env: Record<string, string | undefined> = process.env,
): boolean {
  const raw = env[YOUTH_FEATURE_ENV];
  if (typeof raw !== 'string') return false;
  const normalized = raw.trim().toLowerCase();
  return normalized === '1' || normalized === 'true';
}
