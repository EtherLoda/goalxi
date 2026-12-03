import { Uuid } from '@/common/types/common.type';

export interface FriendManagerDto {
  id: Uuid;
  username: string;
  displayName: string;
  avatar: string | null;
  supporterLevel: number;
}

export interface FriendTeamDto {
  id: number;
  name: string;
  shortCode: string;
  logoUrl: string | null;
  leagueId: number | null;
  leagueName: string | null;
}

export interface FriendItemResDto {
  friendshipId: number;
  since: Date;
  manager: FriendManagerDto;
  team: FriendTeamDto | null;
}

export interface FriendRequestItemResDto {
  id: number;
  note: string | null;
  createdAt: Date;
  manager: FriendManagerDto;
  team: FriendTeamDto | null;
}

export interface FriendRequestsListResDto {
  incoming: FriendRequestItemResDto[];
  outgoing: FriendRequestItemResDto[];
}

export type FriendStatusValue =
  | 'self'
  | 'bot'
  | 'blocked'
  | 'none'
  | 'outgoing_pending'
  | 'incoming_pending'
  | 'friends';

export interface FriendStatusResDto {
  status: FriendStatusValue;
  requestId?: number;
}
