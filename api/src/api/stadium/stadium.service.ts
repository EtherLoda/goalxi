import {
  FINANCE_CONSTANTS,
  MatchEntity,
  MatchStatus,
  MatchType,
  SEAT_DEMOLISH_REFUND_RATE,
  STADIUM_COST_PER_SEAT,
  STADIUM_MAX_LEVEL,
  StadiumEntity,
  TeamEntity,
  TransactionType,
  Uuid,
  getTicketMultiplier,
  scheduleSeasonWeek,
  stadiumCapacityCap,
  stadiumUpgradeCost,
  stadiumUpgradeWeeks,
} from '@goalxi/database';
import { LOGGER_SERVICE, PinoLoggerService } from '@goalxi/logger';
import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { FinanceService } from '../finance/finance.service';
import { assertTeamOwner } from './assert-team-owner';

/**
 * 球场摘要 — §5.3 / Stadium 页
 *
 * 含容量、当前赛季平均上座率、最近一场主场上座率、比赛日收入。
 *
 * 收入拆成两个数字，因为它们回答的是不同的问题：
 *   - `estMatchdayRevenue` 用**真实上座率**推算，回答「下一场大概能赚多少」；
 *   - `maxMatchdayRevenue` 假设**满座**，回答「这座球场最多能赚多少」。
 *
 * 之前只有一个数字，且是 `capacity × 票价`（按 100% 满座、忽略级别系数），
 * 于是它既不是实际收入也不是上限 —— 对一支坐不满的球队它高估，对顶级联赛
 * 球队它又因为漏掉 ×2 的级别系数而低估。
 */
export interface StadiumSummary {
  /** The stadium's own id — how the FE addresses this ground. */
  id: string;
  teamId: string;
  name: string;
  capacity: number;
  isBuilt: boolean;
  /** 当前赛季所有已完成主场比赛的平均上座人数(无数据时为 null) */
  currentSeasonAvgAttendance: number | null;
  /** 最近一场主场比赛的上座率(0-1),用于场馆页大数字展示 */
  lastHomeFillRate: number | null;
  /** 所在联赛级别(1 = 顶级);球队无联赛时为 null */
  tier: number | null;
  /** 单座实际票价(含联赛级别系数),比赛结算用的就是这个数 */
  ticketPrice: number;
  /** Today plus the next two days, each carrying the weather of the nearest
   *  fixture on or after it (null when no fixture is scheduled yet). */
  forecast: { date: string; weather: string | null }[];
  /** 按历史上座率推算的每场收入 */
  estMatchdayRevenue: number;
  /** 满座时的每场收入上限 */
  maxMatchdayRevenue: number;
  /** 每周球场维护费 = 座位数 × 每座维护单价;每周结算时扣 */
  weeklyMaintenance: number;
  /** 每座每周的维护单价,用于「每座 2 / 周」这类说明 */
  maintenancePerSeat: number;
  /** 每次扩/缩 ±1 座位的单价 */
  seatAdjustCost: number;
  /** 每拆除一座座位的返还 */
  seatDemolishRefund: number;
  /** 球场等级(1-5)。等级不产生收入,只决定容量上限 */
  level: number;
  /** 等级上限 */
  maxLevel: number;
  /** 当前等级允许的最大座位数;扩建不能超过这个数 */
  capacityCap: number;
  /** 升一级之后允许的座位数(已满级时为 null) */
  nextLevelCapacityCap: number | null;
  /** 升一级的一次性费用(已满级时为 null) */
  upgradeCost: number | null;
  /** 升一级占用的施工周数(已满级时为 null) */
  upgradeWeeks: number | null;
}

export interface RecentHomeMatch {
  id: string;
  scheduledAt: Date;
  /**
   * Both sides, not just the visitor: the stadium page draws a scoreline
   * (`home 1 : 3 away`), and a row that only names the opponent cannot say
   * which way round the result went.
   */
  homeTeamId: string;
  homeTeamName: string;
  homeTeamLogoUrl: string | null;
  awayTeamId: string;
  awayTeamName: string;
  awayTeamLogoUrl: string | null;
  /** @deprecated Kept for older clients; equals `awayTeamName`. */
  opponentName: string;
  homeScore: number | null;
  awayScore: number | null;
  /** 真实记录的上座人数;该列在早于 attendance 迁移的比赛上为 null */
  attendance: number | null;
  /**
   * 这场比赛的球票收入(结算时按实到人数 × 票价写入)。
   * 早于票务结算迁移的比赛为 null —— 客户端据此隐藏该行,而不是显示 0。
   */
  ticketRevenue: number | null;
  capacity: number;
  fillRate: number | null;
  result: 'W' | 'D' | 'L' | null;
  /**
   * Which competition the fixture belongs to. `type` is the match's own
   * `MatchType` (league / cup / playoff / …); `name` is the league's name
   * when there is one (cup rows have `leagueId = NULL` by design), so the
   * client can label a row without a second request.
   */
  competition: {
    type: string;
    name: string | null;
  };
  /** Weather the match was played in, as accepted by the engine. */
  weather: string | null;
}

@Injectable()
export class StadiumService {
  constructor(
    @Inject(LOGGER_SERVICE)
    private readonly logger: PinoLoggerService,
    @InjectRepository(StadiumEntity)
    private readonly stadiumRepository: Repository<StadiumEntity>,
    @InjectRepository(MatchEntity)
    private readonly matchRepository: Repository<MatchEntity>,
    @InjectRepository(TeamEntity)
    private readonly teamRepository: Repository<TeamEntity>,
    private readonly financeService: FinanceService,
  ) {}

  private async getCurrentSeasonAndWeek(): Promise<{
    season: number;
    week: number;
  }> {
    return scheduleSeasonWeek(this.matchRepository);
  }

  /**
   * 球队所在联赛级别。决定票价系数 —— 与 `match-completion.service.ts`
   * 结算真实门票收入时用的是同一个系数，两处必须一致。
   */
  private async getTier(teamId: string): Promise<number | null> {
    const team = await this.teamRepository.findOne({
      where: { id: teamId as Uuid },
      relations: { league: true },
    });
    return team?.league?.tier ?? null;
  }

  /**
   * 获取球队球场
   */
  async getByTeamId(teamId: string): Promise<StadiumEntity | null> {
    return this.stadiumRepository.findOne({ where: { teamId } });
  }

  /**
   * §5.3 获取球场摘要(容量 + 真实平均上座率 + 最近一场 fillRate + 收入区间)
   */
  async getSummary(teamId: string): Promise<StadiumSummary | null> {
    const stadium = await this.getByTeamId(teamId);
    if (!stadium) {
      return null;
    }
    return this.buildSummary(stadium);
  }

  /**
   * Same payload as `getSummary(teamId)`, addressed by the stadium's own id.
   *
   * The stadium is the addressable object — a ground can be visited by anyone
   * who follows a link from a match card or a club profile, and those links
   * carry the venue, not the club that happens to be playing there today
   * (neutral-venue cup finals are played at a third club's ground).
   */
  async getSummaryByStadiumId(
    stadiumId: string,
  ): Promise<StadiumSummary | null> {
    const stadium = await this.stadiumRepository.findOne({
      where: { id: stadiumId },
    });
    if (!stadium) {
      return null;
    }
    return this.buildSummary(stadium);
  }

  private async buildSummary(
    stadium: StadiumEntity,
  ): Promise<StadiumSummary> {
    const teamId = stadium.teamId;

    const [{ season }, tier] = await Promise.all([
      this.getCurrentSeasonAndWeek(),
      this.getTier(teamId),
    ]);

    // 当前赛季已完成的主场比赛(最多取 30 场,够一个完整赛季)
    // RFC 0002: 青训比赛共享 match 表且复用 type='friendly'，看台统计只算成年队。
    const homeMatches = await this.matchRepository.find({
      where: {
        isYouth: false,
        homeTeamId: teamId,
        season,
        status: MatchStatus.COMPLETED,
      },
      order: { completedAt: 'DESC' },
      take: 30,
    });

    // Only real attendance counts. Matches played before the `attendance`
    // column existed have null here, and the old code filled those in with
    // `capacity × 0.7` — inventing a number that then propagated into the
    // season average (and into the revenue estimate derived from it).
    const recorded = homeMatches
      .map((m) => m.attendance)
      .filter((a): a is number => typeof a === 'number' && a > 0);

    const avgAttendance =
      recorded.length > 0
        ? Math.round(recorded.reduce((a, b) => a + b, 0) / recorded.length)
        : null;

    const lastAttendance =
      homeMatches.length > 0 ? homeMatches[0].attendance : null;
    const lastHomeFillRate =
      lastAttendance != null && stadium.capacity > 0
        ? Math.min(1, lastAttendance / stadium.capacity)
        : null;

    // Same price `match-completion.service.ts` uses to settle TICKET_INCOME:
    // base price × league-tier multiplier. Averaging it here keeps the
    // Stadium page and the actual ledger in lock-step.
    const ticketPrice = Math.round(
      FINANCE_CONSTANTS.TICKET_PRICE * (tier ? getTicketMultiplier(tier) : 1),
    );

    // A level never changes the price — it only unlocks seats, so the two
    // revenue numbers above stay pure `capacity × attendance × price`.
    const level = stadium.level ?? 1;

    // Today + the next two days. Weather is assigned per fixture, so each day
    // carries the weather of the nearest fixture on or after it; a day with no
    // fixture ahead of it reports null rather than inventing a sky.
    const upcoming = await this.matchRepository.find({
      where: [
        {
          isYouth: false,
          homeTeamId: stadium.teamId,
          status: MatchStatus.SCHEDULED,
        },
        {
          isYouth: false,
          awayTeamId: stadium.teamId,
          status: MatchStatus.SCHEDULED,
        },
      ],
      order: { scheduledAt: 'ASC' },
      take: 3,
    });
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const forecast = [0, 1, 2].map((offset) => {
      const day = new Date(today);
      day.setDate(day.getDate() + offset);
      const next = upcoming.find((m) => new Date(m.scheduledAt) >= day);
      return { date: day.toISOString(), weather: next?.weather ?? null };
    });

    return {
      id: stadium.id,
      teamId: stadium.teamId,
      name: stadium.name,
      capacity: stadium.capacity,
      isBuilt: stadium.isBuilt,
      currentSeasonAvgAttendance: avgAttendance,
      lastHomeFillRate,
      tier,
      ticketPrice,
      estMatchdayRevenue:
        avgAttendance != null ? Math.round(avgAttendance * ticketPrice) : 0,
      maxMatchdayRevenue: Math.round(stadium.capacity * ticketPrice),
      // Charged every settlement week in finance.service.ts: seats × per-seat
      // rate. Exposed so the stadium page can show what the ground costs to
      // keep open — a bigger stadium earns more but also bleeds more.
      weeklyMaintenance:
        stadium.capacity * FINANCE_CONSTANTS.STADIUM_MAINTENANCE_PER_SEAT,
      maintenancePerSeat: FINANCE_CONSTANTS.STADIUM_MAINTENANCE_PER_SEAT,
      forecast,
      seatAdjustCost: STADIUM_COST_PER_SEAT,
      seatDemolishRefund: Math.floor(
        STADIUM_COST_PER_SEAT * SEAT_DEMOLISH_REFUND_RATE,
      ),
      level,
      maxLevel: STADIUM_MAX_LEVEL,
      capacityCap: stadiumCapacityCap(level),
      nextLevelCapacityCap:
        level < STADIUM_MAX_LEVEL
          ? stadiumCapacityCap(level + 1)
          : null,
      upgradeCost:
        level < STADIUM_MAX_LEVEL ? stadiumUpgradeCost(level + 1) : null,
      upgradeWeeks:
        level < STADIUM_MAX_LEVEL ? stadiumUpgradeWeeks(level + 1) : null,
    };
  }

  /**
   * 获取最近 N 场主场比赛,带 attendance 与上座率
   */
  async getRecentHomeMatches(
    teamId: string,
    limit = 6,
  ): Promise<RecentHomeMatch[]> {
    const stadium = await this.getByTeamId(teamId);
    if (!stadium) return [];

    const matches = await this.matchRepository.find({
      where: {
        isYouth: false,
        homeTeamId: teamId,
        status: MatchStatus.COMPLETED,
      },
      order: { completedAt: 'DESC' },
      take: limit,
      relations: { league: true },
    });

    return matches.map((m) => {
      const attendance =
        typeof m.attendance === 'number' && m.attendance > 0
          ? m.attendance
          : null;
      const fillRate =
        attendance != null && stadium.capacity > 0
          ? Math.min(1, attendance / stadium.capacity)
          : null;
      const result: 'W' | 'D' | 'L' | null =
        m.homeScore == null || m.awayScore == null
          ? null
          : m.homeScore > m.awayScore
            ? 'W'
            : m.homeScore < m.awayScore
              ? 'L'
              : 'D';
      return {
        id: m.id,
        scheduledAt: m.scheduledAt,
        homeTeamId: m.homeTeamId,
        homeTeamName: m.homeTeam?.name ?? 'Home',
        homeTeamLogoUrl: m.homeTeam?.logoUrl || null,
        awayTeamId: m.awayTeamId,
        awayTeamName: m.awayTeam?.name ?? 'TBD',
        awayTeamLogoUrl: m.awayTeam?.logoUrl || null,
        opponentName: m.awayTeam?.name ?? 'TBD',
        homeScore: m.homeScore ?? null,
        awayScore: m.awayScore ?? null,
        attendance,
        ticketRevenue:
          typeof m.ticketRevenue === 'number' && m.ticketRevenue > 0
            ? m.ticketRevenue
            : null,
        capacity: stadium.capacity,
        fillRate,
        result,
        competition: {
          type: m.type ?? MatchType.LEAGUE,
          name: m.league?.name ?? null,
        },
        weather: m.weather ?? null,
      };
    });
  }

  /**
   * §5.3 重命名球场
   *
   * Writes a 0-amount audit transaction so the club audit timeline picks it up.
   * The classifier in club-audit.service.ts keys on "Stadium rename" prefix.
   */
  async rename(
    teamId: string,
    name: string,
    userId: string,
  ): Promise<StadiumEntity> {
    await assertTeamOwner(this.teamRepository, teamId, userId);

    const stadium = await this.getByTeamId(teamId);
    if (!stadium) {
      throw new BadRequestException('Stadium not found');
    }
    const oldName = stadium.name;
    stadium.name = name;
    const saved = await this.stadiumRepository.save(stadium);

    const { season, week } = await this.getCurrentSeasonAndWeek();
    await this.financeService.processTransaction(
      teamId as Uuid,
      0,
      TransactionType.OTHER_EXPENSE,
      season,
      week,
      `Stadium rename: ${oldName} → ${name}`,
    );

    return saved;
  }
}
