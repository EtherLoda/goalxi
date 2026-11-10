import {
  MailReferenceType,
  MailSenderRole,
  MailSeverity,
  MailThreadKind,
} from '@goalxi/database';

export interface MailUserDto {
  id: string;
  username: string;
  displayName: string;
  avatar: string | null;
  deleted: boolean;
}

export interface MailParticipantDto extends MailUserDto {
  unreadCount: number;
}

export interface MailThreadSummaryDto {
  id: string;
  kind: MailThreadKind;
  severity: MailSeverity;
  subject: string;
  preview: string;
  messageCount: number;
  lastMessageAt: Date;
  createdAt: Date;
  unreadCount: number;
  canReply: boolean;
  otherParticipant: MailParticipantDto | null;
}

export interface MailReferenceDto {
  type: MailReferenceType;
  id: string;
  label: string;
  ordinal: number;
}

export interface MailMessageDto {
  id: string;
  threadId: string;
  senderId: string | null;
  senderRole: MailSenderRole;
  sender: MailUserDto | null;
  body: string;
  references: MailReferenceDto[];
  createdAt: Date;
}

export interface MailThreadListMetaDto {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  unreadCount: number;
}

export interface MailThreadListResponseDto {
  items: MailThreadSummaryDto[];
  meta: MailThreadListMetaDto;
}

export interface MailThreadDetailResponseDto {
  thread: MailThreadSummaryDto;
  messages: MailMessageDto[];
  hasMore: boolean;
  nextBefore: string | null;
}

export interface CreateThreadResponseDto {
  threadId: string;
  messageId: string;
  created: boolean;
}

export interface SendMessageResponseDto {
  message: MailMessageDto;
  thread: MailThreadSummaryDto;
}

export interface MailUnreadCountResponseDto {
  count: number;
}

export interface MailMarkReadResponseDto {
  threadId: string;
  unreadCount: number;
}

export interface MailMarkAllReadResponseDto {
  updated: number;
}

export interface MailBlockResponseDto {
  blocked: boolean;
}

export interface MailBlocksResponseDto {
  items: MailUserDto[];
}

export interface MailPermissionResponseDto {
  canSend: boolean;
  reason:
    | 'self'
    | 'recipient_not_found'
    | 'recipient_is_bot'
    | 'blocked'
    | null;
}

export interface SendSystemMailResponseDto {
  sent: number;
  skipped: number;
  failed: Array<{ userId: string; reason: string }>;
}
