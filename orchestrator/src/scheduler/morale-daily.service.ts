import {
  Injectable,
  Inject,
  OnApplicationBootstrap,
  OnModuleInit,
} from '@nestjs/common';
import { LOGGER_SERVICE, PinoLoggerService } from '@goalxi/logger';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import {
  DEFAULT_ROSTER_POWER,
  GAME_SETTINGS,
  PlayerEntity,
  StaffEntity,
  StaffRole,
  TeamEntity,
  calculateDailyMoraleReversion,
  calculateRosterPower,
  isBeforeGameStart,
  resolveGameStart,
  resolveInitDate,
} from '@goalxi/database';
import { CronLocked } from '../common/cron-lock/cron-lock.decorator';
import { CronLockService } from '../common/cron-lock/cron-lock.service';

/**
 * Scheduled maintenance for Team Morale and Team Power Rating:
 *
 *  - 4x weekly (Sun/Mon/Wed/Fri `00:00 UTC`): reverts every non-BOT team's
 *    `morale` toward 5.50 using a distance-dependent rate (faster near 0/10,
 *    slower near 5.50), modulated by active `StaffRole.PSYCHOLOGY_EXPERT` (Lv 1–5).
 *  - Weekly (Friday `12:05 UTC`): refreshes `rosterPower` (Best-11 instant
 *    strength, 0–1,000+ scale) for all teams after weekly training & form
 *    settlement.
 *  - On bootstrap: backfills any existing team still carrying the placeholder
 *    default `rosterPower` (`<= 40` or exact `DEFAULT_ROSTER_POWER`) so
 *    already-seeded clubs show their real Power Rating immediately.
 */
@Injectable()
export class MoraleDailyService implements OnModuleInit, OnApplicationBootstrap {
  @Inject(CronLockService)
  private readonly cronLock!: CronLockService;

  gameStart: Date;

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

  async onModuleInit(): Promise<void> {
    if (this.teamRepository?.manager) {
      this.gameStart = await resolveInitDate(
        this.teamRepository.manager,
        process.env.GAME_START_DATE,
      );
    }
  }

  async onApplicationBootstrap(): Promise<void> {
    try {
      await this.backfillUninitializedRosterPower();
    } catch (err) {
      this.logger.warn(
        `[PowerBackfill] Skipped startup backfill: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }

  /**
   * One-time startup backfill for legacy rows still sitting at the column
   * default (`40` pre-rescale or exact `400` post-rescale). Teams already
   * initialized on creation or refreshed weekly are left untouched.
   */
  async backfillUninitializedRosterPower(): Promise<number> {
    const teams = await this.teamRepository.find();
    const pending = teams.filter(
      (t) =>
        !Number.isFinite(t.rosterPower) ||
        t.rosterPower <= 40 ||
        t.rosterPower === DEFAULT_ROSTER_POWER,
    );
    if (pending.length === 0) return 0;

    const updated = await this.refreshRosterPowerForTeams(pending);
    if (updated > 0) {
      this.logger.info(
        `[PowerBackfill] Initialized rosterPower for ${updated}/${pending.length} existing teams`,
      );
    }
    return updated;
  }

  @CronLocked('settlement.morale.daily-reversion', { ttlMs: 10 * 60_000 })
  async processDailyMorale(): Promise<{
    teamsProcessed: number;
    moraleUpdated: number;
  }> {
    if (isBeforeGameStart(new Date(), this.gameStart)) {
      return { teamsProcessed: 0, moraleUpdated: 0 };
    }

    const teams = await this.teamRepository.find();
    if (teams.length === 0) {
      return { teamsProcessed: 0, moraleUpdated: 0 };
    }

    const teamIds = teams.map((t) => t.id);
    const psychologists = await this.staffRepository.find({
      where: {
        teamId: In(teamIds),
        role: StaffRole.PSYCHOLOGY_EXPERT,
        isActive: true,
      },
    });

    const psychLevelByTeam = new Map<number, number>();
    for (const s of psychologists) {
      const prev = psychLevelByTeam.get(s.teamId) ?? 0;
      if (s.level > prev) {
        psychLevelByTeam.set(s.teamId, s.level);
      }
    }

    let moraleUpdated = 0;
    for (const team of teams) {
      if (team.isBot) continue;

      const psychLevel = psychLevelByTeam.get(team.id) ?? 0;
      const nextMorale = calculateDailyMoraleReversion(team.morale, psychLevel);
      if (Math.abs(nextMorale - team.morale) > 1e-4) {
        await this.teamRepository.update(
          { id: team.id },
          { morale: nextMorale },
        );
        moraleUpdated++;
      }
    }

    this.logger.info(
      `[MoraleDaily] Processed ${teams.length} teams: moraleUpdated=${moraleUpdated}`,
    );

    return {
      teamsProcessed: teams.length,
      moraleUpdated,
    };
  }

  @CronLocked('settlement.power.weekly-refresh', { ttlMs: 10 * 60_000 })
  async processWeeklyPowerRating(): Promise<{
    teamsProcessed: number;
    powerUpdated: number;
  }> {
    if (isBeforeGameStart(new Date(), this.gameStart)) {
      return { teamsProcessed: 0, powerUpdated: 0 };
    }

    const teams = await this.teamRepository.find();
    if (teams.length === 0) {
      return { teamsProcessed: 0, powerUpdated: 0 };
    }

    const powerUpdated = await this.refreshRosterPowerForTeams(teams);
    this.logger.info(
      `[PowerWeekly] Processed ${teams.length} teams: powerUpdated=${powerUpdated}`,
    );

    return {
      teamsProcessed: teams.length,
      powerUpdated,
    };
  }

  private async refreshRosterPowerForTeams(
    teams: TeamEntity[],
  ): Promise<number> {
    if (teams.length === 0) return 0;

    const teamIds = teams.map((t) => t.id);
    const allPlayers = await this.playerRepository.find({
      where: { teamId: In(teamIds) },
    });

    const playersByTeam = new Map<number, PlayerEntity[]>();
    for (const p of allPlayers) {
      if (!p.teamId) continue;
      let bucket = playersByTeam.get(p.teamId);
      if (!bucket) {
        bucket = [];
        playersByTeam.set(p.teamId, bucket);
      }
      bucket.push(p);
    }

    let powerUpdated = 0;
    for (const team of teams) {
      const roster = playersByTeam.get(team.id);
      if (!roster || roster.length === 0) continue;

      const nextPower = calculateRosterPower(roster);
      if (Math.abs(nextPower - team.rosterPower) > 0.01) {
        await this.teamRepository.update(
          { id: team.id },
          { rosterPower: nextPower },
        );
        powerUpdated++;
      }
    }

    return powerUpdated;
  }
}
