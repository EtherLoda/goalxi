import { PlayerEventType } from '@goalxi/database';

export class CreatePlayerEventDto {
  playerId!: number;
  season!: number;
  date!: Date;
  eventType!: PlayerEventType;
  icon?: string;
  titleKey?: string;
  matchId?: number;
  titleData?: Record<string, any>;
  details?: any;
}
