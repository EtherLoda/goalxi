export const MAIL_SUBJECT_MAX_LENGTH = 120;
export const MAIL_BODY_MAX_LENGTH = 5000;
export const MAIL_MAX_REFERENCES = 10;
export const MAIL_PREVIEW_MAX_LENGTH = 180;
export const MAIL_LIST_PAGE_SIZE = 20;
export const MAIL_MESSAGE_PAGE_SIZE = 30;
export const MAIL_MESSAGE_PAGE_MAX = 50;
export const MAIL_ADMIN_MAX_RECIPIENTS = 500;

export enum MailThreadFilter {
  ALL = 'all',
  UNREAD = 'unread',
  DIRECT = 'direct',
  SYSTEM = 'system',
}

export type MailPermissionReason =
  | 'self'
  | 'recipient_not_found'
  | 'recipient_is_bot'
  | 'blocked'
  | 'blocked_by_you'
  | 'blocked_by_them';

/**
 * `@<playerId>` — player ids are positive integers without leading zeros.
 * The lookbehind keeps email addresses (`foo@123`) and URLs (`/@123`)
 * from being treated as references.
 */
export const PLAYER_REF_SOURCE = String.raw`(?<![\w@#/])@([1-9]\d{0,9})\b`;

/**
 * `#<uuid>` — match ids are UUIDs. The lookbehind keeps URL fragments
 * (`/page#uuid`) from being treated as references.
 */
export const MATCH_REF_SOURCE = String.raw`(?<![\w@#/])#([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})\b`;

export const MAIL_RATE_LIMIT = {
  NEW_THREAD_PER_DAY: 10,
  MESSAGE_PER_DAY: 100,
  PAIR_PER_DAY: 30,
  SYSTEM_RECIPIENTS_PER_DAY: 5000,
} as const;
