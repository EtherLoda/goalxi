import type { LevelWithSilent } from 'pino';

/**
 * Options accepted by `LoggerModule.forRoot()` and `PinoLoggerService`.
 *
 * `level` is the pino log level threshold. `service` is used as the pino
 * `name` field so multi-service logs can be filtered.
 *
 * Logs go to stdout in both modes — there is no file target any more. The
 * container runtime (and the log pipeline behind it) owns rotation, so
 * `file`/`maxSize`/`maxFiles` are gone.
 */
export interface PinoLoggerOptions {
  level: LevelWithSilent;
  service: string;
  isDevelopment: boolean;
}