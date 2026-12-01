/**
 * Options for the one-shot `pnpm init:run` script.
 *
 * Built in the CLI entry point (`orchestrator/scripts/init.ts`)
 * from `process.argv` flags and passed to `InitService.run()`.
 * The CLI is the only caller today; the option bag exists so
 * tests can call `InitService.run` directly without spawning
 * a subprocess.
 */
/**
 * Optional progress reporter consumed by `InitService.run()`.
 * The CLI (`scripts/init.ts`) wires this to an `ora`-backed terminal UI with
 * spinners and progress bars; tests and programmatic callers can omit it.
 */
export interface InitProgressReporter {
  stepStart(id: string, label: string): void;
  stepProgress(
    id: string,
    current: number,
    total: number,
    detail?: string,
  ): void;
  stepText?(id: string, text: string): void;
  stepSucceed(id: string, label: string): void;
  stepFail(id: string, label: string): void;
}

export interface InitOptions {
  /**
   * Season 1 Week 1 opening Monday (00:00 UTC). Stored in
   * `system_config.init_date` and used as the canonical weekly
   * anchor for match schedules, cup rounds, and weekly crons.
   * Must be a Monday (unless `wipeOnly` is true).
   */
  initDate: Date;

  /**
   * Server opening date (UTC midnight) when managers can begin
   * registering and preparing their clubs. May be ANY day of the
   * week on or before `initDate`. Stored in `system_config.open_date`.
   *
   * When `openDate < initDate`, the window `[openDate, initDate)` is
   * the Pre-Season (季前备战期). Defaults to `initDate` when omitted.
   */
  openDate?: Date;

  /**
   * `--force`: drop every row from every game table and
   * rebuild from scratch. Idempotent without it (the
   * existing data is preserved). Wipe uses TRUNCATE (with
   * RESTART IDENTITY CASCADE) — schema is left intact.
   */
  force: boolean;

  /**
   * `--wipe-only`: drop all data and exit without
   * rebuilding. Useful for an ops engineer who wants to
   * wipe a half-corrupted DB and re-init in a separate
   * step.
   */
  wipeOnly: boolean;

  /**
   * `--small`: build a 1-L1 + 1-L2 = 32-team pyramid
   * instead of the full 85-league / 1360-team pyramid.
   * Local-dev-friendly (runs in seconds instead of
   * minutes). The full pyramid is the production default.
   */
  small: boolean;

  /** Optional terminal/UI progress reporter (used by the CLI). */
  reporter?: InitProgressReporter;
}
