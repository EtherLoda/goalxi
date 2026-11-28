import { Injectable, Inject } from '@nestjs/common';
import { LOGGER_SERVICE, PinoLoggerService } from '@goalxi/logger';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import {
  GAME_SETTINGS,
  PlayerEntity,
  StaffEntity,
  StaffRole,
  TeamEntity,
  calculateDailyMoraleReversion,
  calculateRosterPower,
  isBeforeGameStart,
  resolveGameStart,
} from '@goalxi/database';
import { CronLocked } from '../common/cron-lock/cron-lock.decorator';
import { CronLockService } from '../common/cron-lock/cron-lock.service';

/**
 * Daily team morale natural reversion & dynamic `rosterPower` refresh.
 *
 * Runs every day at 00:00 UTC:
 *  - Reverts every non-BOT team's `morale` toward 5.50, modulated by active
 *    `StaffRole.PSYCHOLOGY_EXPERT` level (Lv 1–5).
 *  - Refreshes `rosterPower` (Best-11 instant strength) for all teams so
 *    pre-match 7-tier fan expectations stay accurate even between matches.
 */
@Injectable()
export class MoraleDailyService {
  @Inject(CronLockService)
  private readonly cronLock!: CronLockService;

  readonly gameStart: Date;

  constructor(
    @Inject(LOGGER_SERVICE)
    private readonly logger: PinoLoggerService,
    @InjectRepository(TeamEntity)
    private readonly teamRepository: Repository<TeamEntity>,
    @InjectRepository(PlayerEntity)
    private readonly playerRepository: Repository<PlayerEntity>,
    @InjectRepository(StaffEntity)
    private readonly staffRepository: Repository<StaffEntity>,
  ) {
    this.gameStart = resolveGameStart(process.env.GAME_START_DATE);
  }

  @Cron('0 0 0 * * *', { timeZone: GAME_SETTINGS.CRON_TIME_ZONE })
  @CronLocked('settlement.morale.daily-reversion', { ttlMs: 10 * 60_000 })
  async processDailyMoraleAndPower(): Promise<{
    teamsProcessed: number;
    moraleUpdated: number;
    powerUpdated: number;
  }> {
    if (isBeforeGameStart(new Date(), this.gameStart)) {
      return { teamsProcessed: 0, moraleUpdated: 0, powerUpdated: 0 };
    }

    const teams = await this.teamRepository.find();
    if (teams.length === 0) {
      return { teamsProcessed: 0, moraleUpdated: 0, powerUpdated: 0 };
    }

    const teamIds = teams.map((t) => t.id as string);
    const [psychologists, allPlayers] = await Promise.all([
      this.staffRepository.find({
        where: {
          teamId: In(teamIds),
          role: StaffRole.PSYCHOLOGY_EXPERT,
          isActive: true,
        },
      }),
      this.playerRepository.find({
        where: { teamId: In(teamIds) },
      }),
    ]);

    const psychLevelByTeam = new Map<string, number>();
    for (const s of psychologists) {
      const prev = psychLevelByTeam.get(s.teamId) ?? 0;
      if (s.level > prev) {
        psychLevelByTeam.set(s.teamId, s.level);
      }
    }

    const playersByTeam = new Map<string, PlayerEntity[]>();
    for (const p of allPlayers) {
      if (!p.teamId) continue;
      let bucket = playersByTeam.get(p.teamId);
      if (!bucket) {
        bucket = [];
        playersByTeam.set(p.teamId, bucket);
      }
      bucket.push(p);
    }

    let moraleUpdated = 0;
    let powerUpdated = 0;

    for (const team of teams) {
      const updates: Partial<TeamEntity> = {};

      if (!team.isBot) {
        const psychLevel = psychLevelByTeam.get(team.id) ?? 0;
        const nextMorale = calculateDailyMoraleReversion(
          team.morale,
          psychLevel,
        );
        if (Math.abs(nextMorale - team.morale) > 1e-4) {
          updates.morale = nextMorale;
          moraleUpdated++;
        }
      }

      const roster = playersByTeam.get(team.id);
      if (roster && roster.length > 0) {
        const nextPower = calculateRosterPower(roster);
        if (Math.abs(nextPower - team.rosterPower) > 0.01) {
          updates.rosterPower = nextPower;
          powerUpdated++;
        }
      }

      if (Object.keys(updates).length > 0) {
        await this.teamRepository.update({ id: team.id }, updates);
      }
    }

    this.logger.info(
      `[MoraleDaily] Processed ${teams.length} teams: moraleUpdated=${moraleUpdated}, powerUpdated=${powerUpdated}`,
    );

    return {
      teamsProcessed: teams.length,
      moraleUpdated,
      powerUpdated,
    };
  }
}
