import { PlayerEventType } from '@goalxi/database';

export class PlayerEventResDto {
  id!: string;
  playerId!: number;
  season!: number;
  date!: Date;
  eventType!: PlayerEventType;
  icon?: string;
  titleKey?: string;
  matchId?: number;
  titleData?: Record<string, any>;
  details?: any;
  createdAt!: Date;
  updatedAt!: Date;
}
