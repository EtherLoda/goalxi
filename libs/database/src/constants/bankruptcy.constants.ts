/**
 * Bankruptcy / financial-health product rules.
 *
 * Kept in `@goalxi/database` (not `FinanceService`) so the settlement
 * worker, the bankruptcy evaluator, and the web client can share the same
 * vocabulary without importing API code.
 */
export enum TeamFinancialStatus {
  HEALTHY = 'healthy',
  WARNING = 'warning',
  CRITICAL = 'critical',
  BANKRUPT = 'bankrupt',
}

export enum BankruptcyEventKind {
  WARNING = 'warning',
  CRITICAL = 'critical',
  BANKRUPTCY = 'bankruptcy',
}

export enum BankruptcyMailStatus {
  PENDING = 'pending',
  SENT = 'sent',
  FAILED = 'failed',
  SKIPPED = 'skipped',
}

/** Balance below this is a warning (negative balance). */
export const BANKRUPTCY_WARNING_BALANCE = 0;

/** Balance at or below this is critical. */
export const BANKRUPTCY_CRITICAL_BALANCE = -500_000;

/**
 * Consecutive weekly settlements at the debt floor (with expenses capped)
 * required before the club is converted to a BOT.
 */
export const BANKRUPTCY_FLOOR_WEEKS = 2;

/** Fixed cooldown after bankruptcy before the manager may claim again. */
export const BANKRUPTCY_COOLDOWN_DAYS = 7;

/** Bot level assigned to a club after bankruptcy. */
export const BANKRUPTCY_BOT_LEVEL = 5;

/** New BOT identity starts from a neutral ELO. */
export const BANKRUPTCY_RESET_ELO = 1500;

/** BOT clubs have no operating budget. */
export const BOT_FINANCE_BALANCE = 0;
