import {
  expandSnapshotBundle,
  hydrateEventsNames,
  hydrateSnapshotEvents,
  MatchEntity,
  MatchEventEntity,
  MatchFrozenNames,
  MatchSnapshotBundle,
  MatchStatus,
  MatchTeamStatsEntity,
  parseBundleTimestamp,
  SNAPSHOT_EVENT_TYPE_NAME,
  TeamEntity,
} from '@goalxi/database';
import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { MatchCacheService } from './match-cache.service';

export interface MatchEventsResponse {
  matchId: string;
  homeTeam: {
    id: string;
    name: string;
    logo: string | null;
  };
  awayTeam: {
    id: string;
    name: string;
    logo: string | null;
  };
  scheduledAt: Date;
  currentMinute: number;
  totalMinutes: number;
  isComplete: boolean;
  events: MatchEventEntity[];
  currentScore: {
    home: number;
    away: number;
  };
  stats: {
    home: MatchTeamStatsEntity;
    away: MatchTeamStatsEntity;
  } | null;
}

@Injectable()
export class MatchEventService {
  constructor(
    @InjectRepository(MatchEntity)
    private matchRepository: Repository<MatchEntity>,
    @InjectRepository(MatchEventEntity)
    private eventRepository: Repository<MatchEventEntity>,
    @InjectRepository(MatchTeamStatsEntity)
    private statsRepository: Repository<MatchTeamStatsEntity>,
    @InjectRepository(TeamEntity)
    private teamRepository: Repository<TeamEntity>,
    private matchCacheService: MatchCacheService,
  ) {}

  async getMatchEvents(
    matchId: string,
    userId?: string,
  ): Promise<MatchEventsResponse> {
    const match = await this.matchRepository.findOne({
      where: { id: matchId },
      relations: ['homeTeam', 'awayTeam'],
    });

    if (!match) {
      throw new NotFoundException('Match not found');
    }

    // Authorization check - Currently disabled to allow public access
    // All users (logged-in or not) can view all match events
    // Future: Re-enable for private matches if needed
    // if (userId) {
    //     await this.validateAccess(userId, match);
    // }

    const now = new Date();
    const matchStartTime = new Date(match.scheduledAt);

    // Calculate total match duration
    const totalMinutes =
      90 +
      (match.firstHalfInjuryTime || 0) +
      (match.secondHalfInjuryTime || 0) +
      (match.hasExtraTime
        ? 30 +
          (match.extraTimeFirstHalfInjury || 0) +
          (match.extraTimeSecondHalfInjury || 0)
        : 0);

    // Calculate current match minute based on elapsed real-world time
    let currentMinute = 0;
    if (match.status === MatchStatus.IN_PROGRESS) {
      if (now >= matchStartTime) {
        const elapsedMs = now.getTime() - matchStartTime.getTime();
        const elapsedMinutes = Math.floor(elapsedMs / (60 * 1000));

        // Account for 15-minute halftime break
        if (elapsedMinutes <= 45) {
          // First half
          currentMinute = elapsedMinutes;
        } else if (elapsedMinutes <= 60) {
          // Halftime break (no game time passes)
          currentMinute = 45;
        } else {
          // Second half (subtract 15-minute break)
          currentMinute = elapsedMinutes - 15;

          // If extra time, account for additional breaks
          if (currentMinute > 90 && match.hasExtraTime) {
            // In extra time range
            // No additional adjustment needed, currentMinute continues from 91+
          }
        }

        // Cap at total minutes
        currentMinute = Math.min(currentMinute, totalMinutes);
      }
    } else if (match.status === MatchStatus.COMPLETED) {
      currentMinute = totalMinutes;
    }

    // Try to get events from cache first
    let events = await this.matchCacheService.getMatchEvents(matchId);

    if (!events) {
      // Cache miss, fetch events + frozen match names in parallel
      const [dbEvents, nameRows] = await Promise.all([
        this.eventRepository.find({
          where: { matchId },
          order: { phase: 'ASC', minute: 'ASC', second: 'ASC' },
          select: [
            'id',
            'matchId',
            'minute',
            'second',
            // RFC 0002 Phase 3 — the legacy `type` int column
            // is dropped. `typeName` (the wire format) is kept.
            'typeName',
            'teamId',
            'playerId',
            'relatedPlayerId',
            'phase',
            'lane',
            'isHome',
            'data',
            // RFC 0002 — Two-Axis Event Coding. The new tuple
            // is the single source of truth for the event
            // classification.
            'eventClassId',
            'outcomeId',
            'outcomeCode',
            // RFC 0003 — specialty attribution array. Not in the
            // `select: false` set so it rides on every read. The
            // primarySpecialtyCode/Tier generated columns are NOT
            // selected here because the FE derives them from the
            // array's first element if needed; we save the column
            // round-trip.
            'specialtyContributions',
            'eventScheduledTime',
            'isRevealed',
            'createdAt',
          ],
        }),
        this.eventRepository.query(
          `SELECT names FROM match_names WHERE match_id = $1`,
          [matchId],
        ) as Promise<Array<{ names?: MatchFrozenNames }>>,
      ]);
      events = dbEvents;
      const matchNames = nameRows?.[0]?.names;

      // Completed matches may have had their SNAPSHOT rows folded into
      // `match_snapshot_bundle` by the orchestrator's compaction job.
      // Re-insert them at their original positions so the wire shape is
      // identical to the pre-compaction row list (see
      // `match-snapshot-bundle.ts` in @goalxi/database).
      if (match.status === MatchStatus.COMPLETED) {
        events = await this.mergeSnapshotBundle(matchId, events);
      }

      // Hydrate delta-encoded snapshot player arrays and frozen per-match
      // names before caching/returning.
      events = hydrateSnapshotEvents(events);
      events = hydrateEventsNames(events, matchNames);

      // If we have events and the simulation has run (events exist), cache them
      if (events && events.length > 0) {
        await this.matchCacheService.cacheMatchEvents(matchId, events);
      }
    }

    // Filter events by eventScheduledTime (only show events that should have happened by now).
    // We deliberately do NOT branch on `isRevealed` here — the
    // scheduler's `processRevealableEvents` is the single writer of
    // that flag, and the visible-window contract is "event time has
    // passed", not "scheduler has ticked this event". Letting the
    // REST handler mutate `isRevealed` was a layer violation that
    // caused cache-invalidate storms + a write-write race with the
    // scheduler (the previous version did this UPDATE inline; see
    // the removed block below).
    const visibleEvents = events.filter((e) => {
      // If match is completed, show all events
      if (match.status === MatchStatus.COMPLETED) {
        return true;
      }

      // Otherwise, only show events whose scheduled time has passed
      if (e.eventScheduledTime) {
        return e.eventScheduledTime <= now;
      }

      // Fallback for events without eventScheduledTime (old data)
      return e.minute <= currentMinute;
    });

    // Calculate current score from visible events
    const currentScore = this.calculateScoreFromEvents(visibleEvents, match);

    // Get stats only if match is complete
    let stats = null;
    if (match.status === MatchStatus.COMPLETED) {
      const [homeStats, awayStats] = await Promise.all([
        this.statsRepository.findOne({
          where: { matchId, teamId: match.homeTeamId },
        }),
        this.statsRepository.findOne({
          where: { matchId, teamId: match.awayTeamId },
        }),
      ]);
      if (homeStats && awayStats) {
        stats = { home: homeStats, away: awayStats };
      }
    }

    return {
      matchId,
      homeTeam: {
        id: match.homeTeam!.id,
        name: match.homeTeam!.name,
        logo: match.homeTeam!.logoUrl || null,
      },
      awayTeam: {
        id: match.awayTeam!.id,
        name: match.awayTeam!.name,
        logo: match.awayTeam!.logoUrl || null,
      },
      scheduledAt: match.scheduledAt,
      currentMinute: Math.max(0, currentMinute),
      totalMinutes,
      isComplete: match.status === MatchStatus.COMPLETED,
      events: visibleEvents,
      currentScore,
      stats,
    };
  }

  private async mergeSnapshotBundle(
    matchId: string,
    events: MatchEventEntity[],
  ): Promise<MatchEventEntity[]> {
    const rows: { snapshots: MatchSnapshotBundle }[] =
      await this.eventRepository.query(
        `SELECT snapshots FROM match_snapshot_bundle WHERE match_id = $1`,
        [matchId],
      );
    const bundle = rows?.[0]?.snapshots;
    if (!bundle) return events;

    return expandSnapshotBundle(
      events,
      bundle,
      (item) =>
        ({
          id: item.id,
          matchId,
          minute: item.minute,
          second: item.second ?? 0,
          typeName: SNAPSHOT_EVENT_TYPE_NAME,
          teamId: item.teamId ?? undefined,
          playerId: item.playerId ?? undefined,
          relatedPlayerId: item.relatedPlayerId ?? undefined,
          phase: item.phase,
          lane: item.lane ?? undefined,
          isHome: item.isHome ?? undefined,
          data: item.data,
          eventClassId: item.eventClassId,
          outcomeId: item.outcomeId ?? null,
          outcomeCode: item.outcomeCode ?? null,
          specialtyContributions: item.specialtyContributions ?? null,
          eventScheduledTime: parseBundleTimestamp(item.eventScheduledTime),
          isRevealed: item.isRevealed,
          createdAt: parseBundleTimestamp(item.createdAt),
        }) as unknown as MatchEventEntity,
    );
  }

  private calculateScoreFromEvents(
    events: MatchEventEntity[],
    match: MatchEntity,
  ): { home: number; away: number } {
    let homeScore = 0;
    let awayScore = 0;

    for (const event of events) {
      // RFC 0002 Phase 3 — the legacy `type` int column is
      // dropped. A goal is now exclusively identified by the
      // (eventClassId=3, outcomeId=1) tuple (SHOT class + GOAL
      // outcome). The pre-Phase 3 dual-read is gone; the
      // new tuple is the single source of truth.
      //
      // We do NOT count class=11 (OWN_GOAL) toward the team
      // score. The engine doesn't currently emit OWN_GOAL
      // events (the enum value is dead — see RFC 0002 §4.2
      // "Note on dead enum entries"). If a future phase
      // re-introduces own goals, the right home for the
      // "credit the OTHER team" logic is here (the engine
      // is the wrong layer — it doesn't know about real-
      // football attribution conventions).
      const isGoal = event.eventClassId === 3 && event.outcomeId === 1;
      if (!isGoal) continue;
      if (event.teamId === match.homeTeamId) {
        homeScore++;
      } else if (event.teamId === match.awayTeamId) {
        awayScore++;
      }
    }

    return { home: homeScore, away: awayScore };
  }

  /**
   * Validates that the user has access to view this match.
   * This is only called when userId is provided (logged-in users).
   * For public/anonymous access, this method is not called.
   *
   * Currently enforces that logged-in users can only view matches
   * where they own one of the participating teams.
   */
  private async validateAccess(
    userId: string,
    match: MatchEntity,
  ): Promise<void> {
    // Check if user owns either team
    const userTeams = await this.teamRepository.find({
      where: { userId },
    });
    const userTeamIds = userTeams.map((t) => t.id);

    const hasAccess =
      userTeamIds.includes(match.homeTeamId as any) ||
      userTeamIds.includes(match.awayTeamId as any);

    if (!hasAccess) {
      throw new ForbiddenException('Access denied to this match');
    }
  }
}
