import { TeamEntity, Uuid } from '@goalxi/database';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

/**
 * Resolves whether a user is a BOT manager.
 *
 * BOT teams are owned by a shared seed-time `bot_manager` user. That
 * user has a regular manager profile and would otherwise look like any
 * other recipient, so every mail entry point asks this service instead
 * of trying to infer "bot" from a username or e-mail address.
 */
@Injectable()
export class MailBotService {
  constructor(
    @InjectRepository(TeamEntity)
    private readonly teamRepository: Repository<TeamEntity>,
  ) {}

  async isBotUser(userId: Uuid): Promise<boolean> {
    const team = await this.teamRepository.findOne({
      where: { userId, isBot: true },
      select: ['id'],
    });

    return Boolean(team);
  }

  /**
   * Bulk variant for the admin system-mail endpoint. `bot_manager` may
   * own thousands of teams, so group in SQL rather than materialising
   * one row per club.
   */
  async getBotUserIds(userIds: Uuid[]): Promise<Set<string>> {
    if (userIds.length === 0) {
      return new Set();
    }

    const rows = await this.teamRepository
      .createQueryBuilder('team')
      .select('team.user_id', 'userId')
      .where('team.user_id IN (:...userIds)', { userIds })
      .andWhere('team.is_bot = true')
      .groupBy('team.user_id')
      .getRawMany<{ userId: string }>();

    return new Set(rows.map((row) => row.userId));
  }
}
