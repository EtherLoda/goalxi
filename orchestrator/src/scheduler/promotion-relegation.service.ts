import { Injectable, Inject } from '@nestjs/common';
import { LOGGER_SERVICE, PinoLoggerService } from '@goalxi/logger';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  LeagueEntity,
  LeagueStandingEntity,
  TeamEntity,
  SeasonResultEntity,
  FanEntity,
  applyPromotionReward,
  applyRelegationReward,
} from '@goalxi/database';

export interface PlayoffMatchResult {
  upperTeam: TeamEntity;
  lowerTeam: TeamEntity;
  upperLeague: LeagueEntity;
  lowerLeague: LeagueEntity;
  upperWon: boolean;
}

export interface RelegationResult {
  promoted: TeamEntity[];
  relegated: TeamEntity[];
  swappedTeams: Array<{
    upper: TeamEntity;
    lower: TeamEntity;
    upperLeague: LeagueEntity;
    lowerLeague: LeagueEntity;
  }>;
}

@Injectable()
export class PromotionRelegationService {
  constructor(
    @Inject(LOGGER_SERVICE)
    private readonly logger: PinoLoggerService,
    @InjectRepository(LeagueEntity)
    private readonly leagueRepository: Repository<LeagueEntity>,
    @InjectRepository(LeagueStandingEntity)
    private readonly standingRepository: Repository<LeagueStandingEntity>,
    @InjectRepository(TeamEntity)
    private readonly teamRepository: Repository<TeamEntity>,
    @InjectRepository(SeasonResultEntity)
    private readonly seasonResultRepository: Repository<SeasonResultEntity>,
    @InjectRepository(FanEntity)
    private readonly fanRepository: Repository<FanEntity>,
  ) {}

  /**
   * 处理所有级别的升降级
   * 从最高级开始，逐级向下处理
   */
  async processAllTiers(season: number): Promise<void> {
    // 获取所有联赛，按 tier 与分区顺序从高到低处理
    const leagues = await this.leagueRepository.find({
      order: { tier: 'ASC', tierDivision: 'ASC' },
    });

    const tiers = [...new Set(leagues.map((l) => l.tier))].sort(
      (a, b) => a - b,
    );

    this.logger.info(
      `Processing promotion/relegation for ${tiers.length} tiers`,
    );

    for (const tier of tiers) {
      const tierLeagues = leagues.filter((l) => l.tier === tier);
      this.logger.info(
        `Processing Tier ${tier} with ${tierLeagues.length} leagues`,
      );

      for (const league of tierLeagues) {
        await this.processLeaguePromotions(league, season);
      }
    }
  }

  /**
   * Process the direct (non-playoff) promotion/relegation swaps at this
   * league's **lower boundary** (`#13..#16` ↔ each child league's `#1`).
   *
   * Mirrors `PlayoffService.generatePyramidLevelPlayoffs`: each tier
   * boundary in the 1:4 pyramid (`parentLeagueId`) is processed **exactly
   * once** from the parent league downwards, never from both sides.
   *
   * Why lower-boundary only:
   *   - Processing both "promote #1 up" and "relegate #13-16 down" across
   *     every league in `processAllTiers` visited every boundary twice.
   *   - Looking up the parent via `{ tier: tier - 1, tierDivision }` broke
   *     the 1:4 tree (e.g. `III.2` belongs to `II.1`, not `II.2`, and
   *     `III.5..III.16` had no matching `tierDivision` in tier 2), moving
   *     teams across branches and causing odd team counts.
   *
   * Boundary cases:
   *   - L1 (top tier): has 4 L2 children, so L1 #13-#16 swap 1:1 with
   *     L2-D1..D4 #1. L1 #1 stays put.
   *   - L4 (bottom tier): has no children, so this method is a no-op; its
   *     #1 was already promoted when its parent L3 league was processed.
   *   - Net team change in every league across all tiers = 0.
   */
  async processLeaguePromotions(
    league: LeagueEntity,
    season: number,
  ): Promise<void> {
    // === 直降/直升（下边界）: 本联赛 #13..#16 ↔ 下一层 children[0..3].#1 ===
    // For L4 (bottom tier) the child-league lookup returns an empty array.
    const childLeagues = await this.leagueRepository.find({
      where: { parentLeagueId: league.id },
      order: { tierDivision: 'ASC' },
    });

    if (childLeagues.length === 0) {
      this.logger.info(
        `${league.name} is at bottom tier, no lower-boundary direct swap`,
      );
      return;
    }

    const standings = await this.standingRepository.find({
      where: { leagueId: league.id, season },
      relations: ['team'],
      order: { position: 'ASC' },
    });

    if (standings.length === 0) {
      this.logger.warn(
        `No standings found for league ${league.id} season ${season}`,
      );
      return;
    }

    const maxTeams = league.maxTeams || 16;
    const relegationSlots = league.relegationSlots || 4;
    const relegationStart = maxTeams - relegationSlots + 1; // 13 by default

    // Pair our bottom-4 with each child league's #1 in tierDivision order.
    for (let i = 0; i < relegationSlots && i < childLeagues.length; i++) {
      const relegationPos = relegationStart + i; // 13, 14, 15, 16
      const childLeague = childLeagues[i];

      const ourRelegated = standings.find((s) => s.position === relegationPos);
      // `relations: ['team']` is mandatory — `LeagueStandingEntity.team` is
      // not eager, so omitting it left `childChampion.team === undefined`
      // and silently skipped every direct promotion/relegation.
      const childChampion = await this.standingRepository.findOne({
        where: { leagueId: childLeague.id, season, position: 1 },
        relations: ['team'],
      });

      if (
        ourRelegated &&
        ourRelegated.team &&
        childChampion &&
        childChampion.team
      ) {
        await this.swapTeamLeague(
          ourRelegated.team.id,
          childChampion.team.id,
          league.id,
          childLeague.id,
        );
        await this.saveSeasonResult(
          ourRelegated.team,
          league,
          season,
          relegationPos,
          false,
          true,
        );
        await this.saveSeasonResult(
          childChampion.team,
          childLeague,
          season,
          1,
          true,
          false,
        );
        this.logger.info(
          `↓ ${ourRelegated.team.name} relegated from ${league.name} #${relegationPos} to ${childLeague.name}; ` +
            `↑ ${childChampion.team.name} promoted from ${childLeague.name} #1 to ${league.name}`,
        );
      } else {
        this.logger.warn(
          `[PromotionRelegation] Missing #${relegationPos} for ${league.name} or missing #1 for ${childLeague.name} — relegation slot ${i + 1} skipped`,
        );
      }
    }
  }

  /**
   * 处理附加赛结果并执行升降级
   * @param playoffResults 附加赛结果数组
   */
  async processPlayoffResultsAndExecuteSwaps(
    playoffResults: PlayoffMatchResult[],
  ): Promise<void> {
    for (const result of playoffResults) {
      if (result.upperWon) {
        // 上级球队赢，保持原 leagueId 不变
        this.logger.info(
          `${result.upperTeam.name} won playoff, stays in ${result.upperLeague.name}`,
        );
      } else {
        // 下级球队赢，互换 leagueId
        await this.swapTeamLeague(
          result.upperTeam.id,
          result.lowerTeam.id,
          result.upperLeague.id,
          result.lowerLeague.id,
        );
        this.logger.info(
          `${result.lowerTeam.name} won playoff, promoted to ${result.upperLeague.name}; ` +
            `${result.upperTeam.name} relegated to ${result.lowerLeague.name}`,
        );
      }
    }
  }

  /**
   * Swap two teams' `leagueId` (or only one when the other is null).
   *
   * Naming is per the *origin* league tier, not the destination:
   *   - `upperTeamId` is the team **leaving** the upper league →
   *     its new leagueId is `lowerLeagueId` → this is a **relegation**
   *   - `lowerTeamId` is the team **leaving** the lower league →
   *     its new leagueId is `upperLeagueId` → this is a **promotion**
   * Either side may be `null` for a one-direction move
   * (direct promote / direct relegate in `processLeagueTier`).
   *
   * Also applies the tier-step fan reward (fans ±10%, emotion ±20,
   * recentForm cleared) via `applyPromotionReward` /
   * `applyRelegationReward` for each side that actually moves. The
   * reward lives here (not in the per-side helpers) so that every
   * `leagueId` mutation funnels through this method, including the
   * playoff-swap path in `SeasonTransitionService`.
   */
  async swapTeamLeague(
    upperTeamId: number,
    lowerTeamId: number | null,
    upperLeagueId: number,
    lowerLeagueId: number,
  ): Promise<void> {
    // Idempotency by current membership.
    //
    // This method is a SWAP, not a set operation: `upperTeamId` is the
    // team being relegated into `lowerLeagueId`, `lowerTeamId` the team
    // being promoted into `upperLeagueId`. Calling it twice puts BOTH
    // teams back where they started.
    //
    // `processAllTiers` — the only caller on the direct path — has no
    // idempotency latch (unlike the playoff path, which uses
    // `match.playoff_swapped_at`). It reads `standing.position`, which
    // the swap never mutates, so a second run re-reads identical
    // positions and re-executes identical swaps. That is reachable:
    // `SeasonTransitionService.checkAndProcessSeasonStart` logs-and-
    // rethrows, so a failure in a later step (e.g. schedule generation
    // hitting a league that drifted to an odd team count) leaves the
    // next tick to re-run promotions and UN-SWAP every pair.
    //
    // Making each leg conditional on where the team currently sits
    // makes the whole operation idempotent with no new table, no marker
    // column, and no change to the call sites. A leg whose team is
    // already in its target league is a no-op; on a re-run that is BOTH
    // legs, so nothing moves.
    //
    // This also removes the `applyFanRewardForTierChange` double-count:
    // that reward used to be paid again on every re-run.

    // `upperTeamId` is the relegated team (moves to lower league).
    const upperTeam = await this.teamRepository.findOne({
      where: { id: upperTeamId },
    });
    if (upperTeam && upperTeam.leagueId !== lowerLeagueId) {
      upperTeam.leagueId = lowerLeagueId;
      await this.teamRepository.save(upperTeam);
      await this.applyFanRewardForTierChange(upperTeamId, 'relegate');
    } else if (upperTeam) {
      this.logger.debug(
        `[PromotionRelegation] ${upperTeamId} already in lower league ${lowerLeagueId}, nothing to do`,
      );
    }

    // `lowerTeamId` (if present) is the promoted team (moves to upper league).
    if (lowerTeamId) {
      const lowerTeam = await this.teamRepository.findOne({
        where: { id: lowerTeamId },
      });
      if (lowerTeam && lowerTeam.leagueId !== upperLeagueId) {
        lowerTeam.leagueId = upperLeagueId;
        await this.teamRepository.save(lowerTeam);
        await this.applyFanRewardForTierChange(lowerTeamId, 'promote');
      } else if (lowerTeam) {
        this.logger.debug(
          `[PromotionRelegation] ${lowerTeamId} already in upper league ${upperLeagueId}, nothing to do`,
        );
      }
    }
  }

  /**
   * Apply the tier-change fan reward to a single team. No-op if the
   * team has no `FanEntity` row yet (a fresh team that has never
   * played — the next `updateAfterMatch` call will lazily create
   * one, and the weekly tick covers it from there).
   *
   * Errors here are logged but never thrown: a fan-reward failure
   * should not abort the league-swap, which is the more important
   * structural change. The next weekly fan tick will reconcile any
   * drift between the actual tier and the fan state.
   */
  private async applyFanRewardForTierChange(
    teamId: number,
    direction: 'promote' | 'relegate',
  ): Promise<void> {
    const fan = await this.fanRepository.findOne({ where: { teamId } });
    if (!fan) {
      this.logger.debug(
        `[PromotionRelegation] no FanEntity for team ${teamId}, skipping ${direction} reward`,
      );
      return;
    }
    try {
      if (direction === 'promote') {
        applyPromotionReward(fan);
      } else {
        applyRelegationReward(fan);
      }
      await this.fanRepository.save(fan);
      this.logger.info(
        `[PromotionRelegation] ${direction} reward applied to team ${teamId}: ` +
          `totalFans=${fan.totalFans}, fanEmotion=${fan.fanEmotion}`,
      );
    } catch (error) {
      this.logger.warn(
        `[PromotionRelegation] failed to apply ${direction} reward for team ${teamId}: ${(error as Error).message}`,
      );
    }
  }

  /**
   * 保存赛季结果
   */
  private async saveSeasonResult(
    team: TeamEntity,
    league: LeagueEntity,
    season: number,
    finalPosition: number,
    promoted: boolean,
    relegated: boolean,
  ): Promise<void> {
    const existing = await this.seasonResultRepository.findOne({
      where: { teamId: team.id, season },
    });

    if (existing) {
      existing.finalPosition = finalPosition;
      existing.promoted = promoted;
      existing.relegated = relegated;
      await this.seasonResultRepository.save(existing);
    } else {
      const result = this.seasonResultRepository.create({
        teamId: team.id,
        leagueId: league.id,
        season,
        finalPosition,
        promoted,
        relegated,
      });
      await this.seasonResultRepository.save(result);
    }
  }
}
