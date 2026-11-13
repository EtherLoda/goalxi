export enum ErrorCode {
  // Common Validation
  V000 = 'common.validation.error',

  // Rate limiting
  R000 = 'common.error.rate_limited',

  // Validation
  V001 = 'user.validation.is_empty',
  V002 = 'user.validation.is_invalid',

  // Error
  E001 = 'user.error.username_or_email_exists',
  E002 = 'user.error.not_found',
  E003 = 'user.error.email_exists',
  E004 = 'onboarding.error.bankruptcy_cooldown',

  // Forum
  F001 = 'forum.error.category_not_found',
  F002 = 'forum.error.thread_not_found',
  F003 = 'forum.error.post_not_found',
  F004 = 'forum.error.thread_locked',
  F005 = 'forum.error.not_thread_author',
  F006 = 'forum.error.title_too_short',
  F007 = 'forum.error.title_too_long',
  F008 = 'forum.error.body_too_short',
  F009 = 'forum.error.body_too_long',
  F010 = 'forum.error.invalid_slug',

  // Mail
  M001 = 'mail.error.thread_not_found',
  M002 = 'mail.error.not_participant',
  M003 = 'mail.error.cannot_send_self',
  M004 = 'mail.error.recipient_not_found',
  M005 = 'mail.error.blocked',
  M006 = 'mail.error.thread_read_only',
  M007 = 'mail.error.invalid_reference',
  M008 = 'mail.error.rate_limited',
  M009 = 'mail.error.subject_or_body_invalid',
  M010 = 'mail.error.reference_limit_exceeded',
  M011 = 'mail.error.recipient_is_bot',
}
