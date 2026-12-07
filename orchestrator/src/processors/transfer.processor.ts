import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Injectable, Inject } from '@nestjs/common';
import { LOGGER_SERVICE, PinoLoggerService } from '@goalxi/logger';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository, DataSource } from 'typeorm';
import { Job } from 'bullmq';
import {
  AuctionEntity,
  AuctionStatus,
  buildMarketSale,
  calculatePlayerPWI,
  calculatePlayerWageFromSkills,
  calculateTransferAgentFee,
  calculateTransferSolidarity,
  CoachPlayerAssignmentEntity,
  currentGameDay,
  FRAUD_WINDOW_DAYS,
  isReciprocalTrade,
  isSellingFromMotherClub,
  TransferMarketSaleEntity,
  FinanceEntity,
  MatchEntity,
  MAX_SENIOR_SQUAD_SIZE,
  PlayerEntity,
  PlayerEventEntity,
  PlayerEventType,
  PlayerTransactionEntity,
  resolvePlayerDaysHeld,
  scheduleSeasonWeek,
  stripPlayerFromTeamTactics,
  TeamEntity,
  TransactionEntity,
  TransactionType,
  TransferTransactionEntity,
  TransferTransactionStatus,
  TransferTransactionType,
} from '@goalxi/database';
import {
  NotificationService,
  NotificationType,
} from '../notification/notification.service';

export interface TransferSettlementJobData {
  type: 'BUYOUT' | 'AUCTION_COMPLETE';
  transactionId: string;
  auctionId: number;
  playerId: number;
  buyerTeamId: number;
  sellerTeamId: number;
  amount: number;
  season: number;
  timestamp: number;
  /** Inbound X-Request-Id from the api caller; propagates traceId to logs. */
  traceId?: string;
}

/**
 * How long a `PROCESSING` claim can sit untouched before a new
 * worker is allowed to take over. The Redis settlement lock in
 * the api side has a 5-minute TTL; we use 10 minutes here so a
 * slow-but-not-dead worker isn't preempted by a fresh one.
 */
const STALE_PROCESSING_MS = 10 * 60 * 1000;

/**
 * Thrown when this worker does not own the settlement: the row is
 * missing, already terminal, or a sibling holds a live claim.
 *
 * These are **not** settlement failures — nothing this worker did went
 * wrong, and a sibling may be settling the row right now. The catch
 * block therefore re-throws these without stamping FAILED and without
 * opening the cleanup transaction.
 *
 * Without that distinction, a duplicate BullMQ delivery is destructive:
 * the loser sees a fresh `PROCESSING`, throws "already being
 * processed", and its failure CAS — which filters on
 * `status IN (PENDING, PROCESSING)` — *matches* the sibling's row. It
 * then CANCELs the auction and clears `player.onTransfer` while the
 * winning worker is still settling, so a transfer that genuinely
 * succeeded ends up with a cancelled auction.
 */
class TransferNotOwnerError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TransferNotOwnerError';
  }
}

@Injectable()
@Processor('transfer-settlement')
export class TransferProcessor extends WorkerHost {
  /** Active job-scoped logger, bound to the inbound traceId at process() start. */
  private jobLog!: PinoLoggerService;

  constructor(
    @Inject(LOGGER_SERVICE)
    private readonly logger: PinoLoggerService,
    @InjectRepository(AuctionEntity)
    private readonly auctionRepo: Repository<AuctionEntity>,
    @InjectRepository(PlayerEntity)
    private readonly playerRepo: Repository<PlayerEntity>,
    @InjectRepository(TeamEntity)
    private readonly teamRepo: Repository<TeamEntity>,
    @InjectRepository(PlayerEventEntity)
    private readonly historyRepo: Repository<PlayerEventEntity>,
    @InjectRepository(PlayerTransactionEntity)
    private readonly playerTxRepo: Repository<PlayerTransactionEntity>,
    @InjectRepository(TransferTransactionEntity)
    private readonly transferTxRepo: Repository<TransferTransactionEntity>,
    @InjectRepository(FinanceEntity)
    private readonly financeRepo: Repository<FinanceEntity>,
    @InjectRepository(TransactionEntity)
    private readonly transactionRepo: Repository<TransactionEntity>,
    private readonly dataSource: DataSource,
    private readonly notificationService: NotificationService,
  ) {
    super();
  }

  async process(job: Job<TransferSettlementJobData>): Promise<void> {
    const {
      type,
      transactionId,
      auctionId,
      playerId,
      buyerTeamId,
      sellerTeamId,
      amount,
      season,
      traceId,
    } = job.data;
    this.jobLog = traceId ? this.logger.child({ traceId }) : this.logger;

    this.jobLog.info(
      `[TransferProcessor] Processing ${type} for transaction ${transactionId}`,
    );

    try {
      // ── Claim (CAS) ────────────────────────────────────────────────
      // The previous implementation refused to touch any row in
      // PROCESSING, so a worker that died mid-settlement would
      // permanently jam the auction. The CAS now does two things:
      //   1. If the row is PENDING, claim it (move → PROCESSING,
      //      stamp claimedAt = now).
      //   2. If the row is already PROCESSING but the existing
      //      claimedAt is NULL (legacy) or older than
      //      STALE_PROCESSING_MS, take it over. Otherwise the
      //      claim is lost (affected = 0) and we throw — same
      //      "another worker has it" semantics as before, but
      //      with an escape hatch for crashed workers.
      const now = new Date();
      const staleCutoff = new Date(now.getTime() - STALE_PROCESSING_MS);

      const existingTx = await this.transferTxRepo.findOne({
        where: { id: transactionId },
      });

      if (!existingTx) {
        this.jobLog.error(
          `[TransferProcessor] Transaction ${transactionId} not found`,
        );
        throw new TransferNotOwnerError(
          `Transaction ${transactionId} not found`,
        );
      }

      if (existingTx.status === TransferTransactionStatus.COMPLETED) {
        this.jobLog.warn(
          `[TransferProcessor] Transaction ${transactionId} already completed, skipping`,
        );
        return;
      }

      if (existingTx.status === TransferTransactionStatus.FAILED) {
        // FAILED is terminal — re-running won't fix it (the catch
        // block already cancelled the auction). Surface as an
        // error so BullMQ doesn't infinite-retry, but don't take
        // over.
        this.jobLog.warn(
          `[TransferProcessor] Transaction ${transactionId} previously FAILED, refusing to take over`,
        );
        throw new TransferNotOwnerError(
          `Transaction ${transactionId} previously failed: ${existingTx.failureReason ?? 'unknown'}`,
        );
      }

      // Decide whether the row is up for grabs. PENDING always is;
      // PROCESSING only if the claim is stale.
      const claimable =
        existingTx.status === TransferTransactionStatus.PENDING ||
        !existingTx.claimedAt ||
        existingTx.claimedAt < staleCutoff;

      if (!claimable) {
        this.jobLog.warn(
          `[TransferProcessor] Transaction ${transactionId} is being processed by another worker (claimedAt=${existingTx.claimedAt?.toISOString() ?? 'n/a'})`,
        );
        throw new TransferNotOwnerError(
          `Transaction ${transactionId} already being processed`,
        );
      }

      // Atomic claim: only succeeds if the row is still in a
      // claimable state. Two workers racing the same row both see
      // "claimable=true", but only one's UPDATE will land (the other
      // will see affected=0 and retry / give up).
      const claim = await this.transferTxRepo.update(
        {
          id: transactionId,
          status: In([
            TransferTransactionStatus.PENDING,
            TransferTransactionStatus.PROCESSING,
          ]),
        },
        {
          status: TransferTransactionStatus.PROCESSING,
          claimedAt: new Date(),
        },
      );
      if (!claim.affected) {
        this.jobLog.warn(
          `[TransferProcessor] Transaction ${transactionId} claim lost the CAS race`,
        );
        throw new TransferNotOwnerError(
          `Transaction ${transactionId} claim lost the CAS race`,
        );
      }

      // Execute settlement in a transaction. The settlement
      // callback captures the values the post-commit
      // notification fan-out needs (buyer / seller userId,
      // player name) into a closure-scoped object so we can
      // fire the notifications outside the transaction.
      const settledContext: {
        buyerUserId?: string;
        buyerTeamName?: string;
        sellerUserId?: string;
        playerName?: string;
        agentFee?: number;
        agentFeeRate?: number;
        solidarityTotal?: number;
        solidarityNotices?: Array<{
          teamId: number;
          userId: string;
          amount: number;
          ratePct: number;
          isMotherClub: boolean;
          isPreviousClub: boolean;
        }>;
      } = {};
      await this.dataSource.transaction(async (manager) => {
        const auctionRepo = manager.getRepository(AuctionEntity);
        const playerRepo = manager.getRepository(PlayerEntity);
        const teamRepo = manager.getRepository(TeamEntity);
        const historyRepo = manager.getRepository(PlayerEventEntity);
        const playerTxRepo = manager.getRepository(PlayerTransactionEntity);
        const financeRepo = manager.getRepository(FinanceEntity);
        const transactionRepo = manager.getRepository(TransactionEntity);

        // Resolve the week the money belongs to.
        //
        // The job carries the season it was stamped with at auction close
        // but has never carried a week, so both ledger rows below fell
        // through to the column's `DEFAULT 1` and every transfer showed
        // up in week 1 on the finance page. Ask the fixture list instead
        // (same helper the stadium API uses); `MAX(match.week)` is wrong
        // here because matches for later weeks are already scheduled.
        const { season: scheduleSeason, week: settlementWeek } =
          await scheduleSeasonWeek(manager.getRepository(MatchEntity));
        if (scheduleSeason !== season) {
          this.jobLog.warn(
            `[TransferProcessor] Settlement resolves to season ${scheduleSeason} week ${settlementWeek}, but the job was stamped season ${season}`,
          );
        }

        // 1. Verify buyer team and validate balance
        const buyer = await teamRepo.findOne({
          where: { id: buyerTeamId },
        });
        if (!buyer) {
          throw new Error(`Buyer team ${buyerTeamId} not found`);
        }

        // 1b. Squad-cap gate. Checked inside the settlement transaction
        // and *before* any money moves: once a bid wins, the transfer
        // cannot be silently dropped after the buyer has paid. Throwing
        // here routes through the existing FAILED/cleanup path, which
        // cancels the auction and releases the locked cash.
        const buyerSquadSize = await manager
          .getRepository(PlayerEntity)
          .count({ where: { teamId: buyerTeamId, isYouth: false } });
        if (buyerSquadSize >= MAX_SENIOR_SQUAD_SIZE) {
          throw new Error(
            `Buyer squad is full (max ${MAX_SENIOR_SQUAD_SIZE} senior players)`,
          );
        }

        // Get buyer finance with pessimistic lock to prevent TOCTOU
        const buyerFinance = await manager
          .createQueryBuilder(FinanceEntity, 'finance')
          .where('finance.teamId = :teamId', { teamId: buyerTeamId })
          .setLock('pessimistic_write')
          .getOne();
        if (!buyerFinance) {
          throw new Error(
            `Buyer finance record not found for team ${buyerTeamId}`,
          );
        }

        // Validate buyer has sufficient balance (accounting for locked cash)
        const availableBalance = buyerFinance.balance - (buyer.lockedCash || 0);
        if (availableBalance < amount) {
          throw new Error(
            `Buyer team ${buyerTeamId} has insufficient balance. Available: ${availableBalance}, Required: ${amount}`,
          );
        }

        // 2. Deduct from buyer
        buyerFinance.balance -= amount;
        await financeRepo.save(buyerFinance);

        // Create transaction record for buyer (debit)
        const buyerTransaction = manager.create(TransactionEntity, {
          teamId: buyerTeamId,
          amount: -amount,
          type: TransactionType.TRANSFER_OUT,
          season,
          week: settlementWeek,
          description: `Transfer fee paid for player ${playerId}`,
          relatedId: transactionId,
        });
        await transactionRepo.save(buyerTransaction);

        // 3. Credit to seller (with pessimistic lock)
        const sellerFinance = await manager
          .createQueryBuilder(FinanceEntity, 'finance')
          .where('finance.teamId = :teamId', { teamId: sellerTeamId })
          .setLock('pessimistic_write')
          .getOne();
        if (!sellerFinance) {
          throw new Error(
            `Seller finance record not found for team ${sellerTeamId}`,
          );
        }

        sellerFinance.balance += amount;
        await financeRepo.save(sellerFinance);

        // Create transaction record for seller (credit)
        const sellerTransaction = manager.create(TransactionEntity, {
          teamId: sellerTeamId,
          amount: amount,
          type: TransactionType.TRANSFER_IN,
          season,
          week: settlementWeek,
          description: `Transfer fee received for player ${playerId}`,
          relatedId: transactionId,
        });
        await transactionRepo.save(sellerTransaction);

        // 4. Load player for PWI snapshot, tenure-based agent commission,
        // and RFC 0002 M3 sell-on clause.
        const player = await playerRepo.findOne({
          where: { id: playerId },
        });
        if (!player) {
          throw new Error(`Player ${playerId} not found`);
        }
        // PWI at the moment of sale, for the player's transfer history.
        const saleGameDay = currentGameDay();
        const pwiAtSale = calculatePlayerPWI(player).pwi;
        const ageDaysAtSale = Math.max(0, saleGameDay - player.createdDay);

        // 4a. Tenure-based transfer agent commission (macro money sink).
        // Deducted from the seller's proceeds and removed from circulation
        // (not transferred to any club):
        //   - Mother-club player (initial squad or academy graduate): fixed 3%.
        //   - Signed player: 12% on day 0 tapering linearly to fixed 3% at
        //     >= 3 seasons (3 * DAYS_PER_YEAR = 231 days).
        const daysHeld = resolvePlayerDaysHeld(player, saleGameDay);
        const isMotherClub = isSellingFromMotherClub(player, sellerTeamId);
        const { fee: agentFee, rate: agentFeeRate } = calculateTransferAgentFee(
          amount,
          daysHeld,
          isMotherClub,
        );
        if (agentFee > 0) {
          sellerFinance.balance -= agentFee;
          await financeRepo.save(sellerFinance);
          const feeDetail = isMotherClub
            ? `${(agentFeeRate * 100).toFixed(1)}%, mother club`
            : `${(agentFeeRate * 100).toFixed(1)}%, ${daysHeld}d held`;
          await transactionRepo.save(
            manager.create(TransactionEntity, {
              teamId: sellerTeamId,
              amount: -agentFee,
              type: TransactionType.TRANSFER_OUT,
              season,
              week: settlementWeek,
              description: `Transfer agent commission (${feeDetail}) for player ${playerId}`,
              relatedId: transactionId,
            }),
          );
        }

        // 4b. Senior transfer solidarity (mother club 2% + immediate previous
        // club 0-3% by tenure, stackable up to 5% when both are the same club).
        // Deducted from seller proceeds; when the buyer is itself the mother
        // or previous club (buyback), reuse the already-locked `buyerFinance`.
        const solidarity = calculateTransferSolidarity({
          amount,
          sellerTeamId,
          motherClubId: player.motherClubId,
          previousClubId: player.previousClubId,
          previousClubDays: player.previousClubDays,
        });
        let solidarityPaidTotal = 0;
        const solidarityPayoutsPaid: Array<{
          teamId: number;
          amount: number;
          ratePct: number;
          isMotherClub: boolean;
          isPreviousClub: boolean;
        }> = [];
        for (const payout of solidarity.payouts) {
          if (payout.amount <= 0) continue;
          const recipientFinance =
            payout.teamId === buyerTeamId
              ? buyerFinance
              : await manager
                  .createQueryBuilder(FinanceEntity, 'finance')
                  .where('finance.teamId = :teamId', { teamId: payout.teamId })
                  .setLock('pessimistic_write')
                  .getOne();
          if (!recipientFinance) {
            this.jobLog.warn(
              `[TransferProcessor] Transfer solidarity skipped: no finance row for team ${payout.teamId}`,
            );
            continue;
          }
          const roleLabel =
            payout.isMotherClub && payout.isPreviousClub
              ? 'mother & previous club'
              : payout.isMotherClub
                ? 'mother club'
                : 'previous club';
          const ratePct = Math.round(payout.rate * 100);
          sellerFinance.balance -= payout.amount;
          recipientFinance.balance += payout.amount;
          await financeRepo.save([sellerFinance, recipientFinance]);
          await transactionRepo.save([
            manager.create(TransactionEntity, {
              teamId: sellerTeamId,
              amount: -payout.amount,
              type: TransactionType.TRANSFER_OUT,
              season,
              week: settlementWeek,
              description: `Transfer solidarity paid (${roleLabel} ${ratePct}%) for player ${playerId}`,
              relatedId: transactionId,
            }),
            manager.create(TransactionEntity, {
              teamId: payout.teamId,
              amount: payout.amount,
              type: TransactionType.TRANSFER_IN,
              season,
              week: settlementWeek,
              description: `Transfer solidarity received (${roleLabel} ${ratePct}%) for player ${playerId}`,
              relatedId: transactionId,
            }),
          ]);
          solidarityPaidTotal += payout.amount;
          solidarityPayoutsPaid.push({
            teamId: payout.teamId,
            amount: payout.amount,
            ratePct,
            isMotherClub: payout.isMotherClub,
            isPreviousClub: payout.isPreviousClub,
          });
        }

        const willBeMotherClub = Boolean(
          player.motherClubId &&
            buyerTeamId &&
            player.motherClubId === buyerTeamId,
        );
        player.sellOnTeamId = null;
        player.sellOnPct = null;
        player.sellOnExpiresSeason = null;
        player.previousClubId = sellerTeamId;
        player.previousClubDays = daysHeld;
        player.teamId = buyerTeamId;
        player.joinedTeamDay = saleGameDay;
        if (isMotherClub !== willBeMotherClub && player.currentSkills) {
          player.currentWage = calculatePlayerWageFromSkills(
            player.currentSkills,
            player.isGoalkeeper,
            { isMotherClub: willBeMotherClub },
          );
        }
        player.onTransfer = false;
        // Position label and shirt number belong to the selling club
        // (2026-11-24); the buyer starts blank and assigns their own.
        player.position = null;
        player.shirtNumber = null;
        await playerRepo.save(player);

        // Release any selling-club coach assignment so the seller's coach
        // slot is freed immediately and the transferred player cannot be
        // snapshotted into the selling club's next training roster lock.
        const assignmentRepo = manager.getRepository(
          CoachPlayerAssignmentEntity,
        );
        if (typeof assignmentRepo?.delete === 'function') {
          await assignmentRepo.delete({ playerId });
        }

        // Remove the transferred player from the selling club's tactics presets
        // and any unlocked upcoming match tactics so the seller never opens a
        // stale lineup referencing a departed player.
        if (sellerTeamId) {
          await stripPlayerFromTeamTactics(manager, sellerTeamId, playerId, false);
        }


        // 5. Update auction status
        // No `endsAt` here. The column used to be stamped in
        // both the buyout handler (trigger time) and here
        // (settlement complete time) — two slightly different
        // "end" timestamps landing in the same nullable
        // column, with the column being read back by no
        // business logic. The buyout handler no longer touches
        // it (K2 commit); we drop it here too, leaving
        // `endsAt` as a single-purpose "natural expiry"
        // timestamp owned by the finalize cron (EXPIRED only).
        // "When did SOLD actually happen" lives on
        // `transferTx.settledAt` below, which is the only
        // column with a real reader (the auction-history API).
        await auctionRepo.update(auctionId, {
          status: AuctionStatus.SOLD,
          winnerId: buyerTeamId,
        });

        // 6. Complete transfer transaction
        await this.transferTxRepo.update(transactionId, {
          status: TransferTransactionStatus.COMPLETED,
          settledAt: new Date(),
        });

        // 7. Create player event
        const history = manager.create(PlayerEventEntity, {
          playerId,
          season,
          date: new Date(),
          eventType: PlayerEventType.TRANSFER,
          details: {
            fromTeamId: sellerTeamId,
            toTeamId: buyerTeamId,
            price: amount,
            auctionId: auctionId,
          },
        });
        await manager.save(history);

        // 8. Create player transaction record
        const playerTx = manager.create(PlayerTransactionEntity, {
          playerId,
          fromTeamId: sellerTeamId,
          toTeamId: buyerTeamId,
          price: amount,
          pwi: pwiAtSale,
          ageDays: ageDaysAtSale,
          season,
          transactionDate: new Date(),
          auctionId: auctionId,
        });
        await manager.save(playerTx);

        // 8b. Transfer-compare snapshot (transfer-compare-plan.md §3.2).
        // Same transaction, so a rolled-back settlement never leaves a
        // comparable sale behind. Buyouts are not recorded for now (D3).
        // Skills are read off the row loaded in step 4; settlement only
        // changed its team and sell-on fields.
        if (type === 'AUCTION_COMPLETE') {
          const soldAuction = await auctionRepo.findOne({
            where: { id: auctionId },
          });
          const sellerTeam = await teamRepo.findOne({
            where: { id: sellerTeamId },
          });
          const saleGameDay = currentGameDay();
          // §5.1: clubs swapping players back and forth are moving money,
          // not setting a price. The row is kept (audit) but excluded.
          const priorTrades = await manager
            .getRepository(TransferMarketSaleEntity)
            .createQueryBuilder('s')
            .select(['s.sellerTeamId', 's.buyerTeamId', 's.gameDay'])
            .where('s.gameDay >= :from', { from: saleGameDay - FRAUD_WINDOW_DAYS })
            .andWhere(
              '((s.sellerTeamId = :a AND s.buyerTeamId = :b) OR (s.sellerTeamId = :b AND s.buyerTeamId = :a))',
              { a: sellerTeamId, b: buyerTeamId },
            )
            .getMany();
          const marketSale = buildMarketSale({
              transferTransactionId: transactionId,
              auction: {
                id: auctionId,
                startPrice: soldAuction?.startPrice ?? amount,
                bidHistory: soldAuction?.bidHistory ?? [],
              },
              player,
              seller: { id: sellerTeamId, name: sellerTeam?.name },
              buyer: { id: buyerTeamId, name: buyer.name },
              price: amount,
              season,
              gameDay: saleGameDay,
              settledAt: new Date(),
            });
          marketSale.excluded = isReciprocalTrade(
            { sellerTeamId, buyerTeamId, gameDay: saleGameDay },
            priorTrades,
          );
          await manager.save(marketSale);
        }

        // 9. Release the buyer's locked cash on successful
        // settlement. `lockedCash` represents "cash committed
        // to an active bid"; once the bid becomes a paid
        // transfer the lock should come off so the team's
        // `availableFunds` (balance − lockedCash) reflects
        // reality.
        //
        // The previous version had the comparison inverted
        // (`currentBidderId !== buyerTeamId`) on the
        // AUCTION_COMPLETE branch, which was dead code: in an
        // AUCTION_COMPLETE settlement the buyer IS the
        // currentBidder (they placed the winning bid, no one
        // superseded them). The result was that the winner's
        // `lockedCash` was never decremented after a settled
        // auction, and over a season their `availableFunds`
        // drifted ever lower — a team that won 3 auctions
        // for 100k each would still show 300k of
        // permanently-locked cash even though the cash had
        // already been spent via the `buyerFinance.balance
        // -= amount` debit two steps above.
        //
        // The BUYOUT branch below already had the right
        // comparison (`=== buyerTeamId`) — AUCTION_COMPLETE
        // is just brought in line.
        if (type === 'AUCTION_COMPLETE') {
          const auction = await auctionRepo.findOne({
            where: { id: auctionId },
          });
          if (
            auction &&
            auction.bidLockAmount &&
            auction.currentBidderId === buyerTeamId
          ) {
            await teamRepo.decrement(
              { id: buyerTeamId },
              'lockedCash',
              auction.bidLockAmount,
            );
            this.jobLog.info(
              `[TransferProcessor] Released ${auction.bidLockAmount} locked cash from auction winner ${buyerTeamId}`,
            );
          }
        }

        // 10. For BUYOUT, release buyer's own bid lock (the
        // L1 fix made buyout increment `lockedCash` and stamp
        // `auction.bidLockAmount`; this is the matching
        // release on success). Inside the same tx so a
        // crash between the balance debit and the lock
        // release can't strand the team.
        if (type === 'BUYOUT') {
          const auction = await auctionRepo.findOne({
            where: { id: auctionId },
          });
          if (
            auction &&
            auction.bidLockAmount &&
            auction.currentBidderId === buyerTeamId
          ) {
            await teamRepo.decrement(
              { id: buyerTeamId },
              'lockedCash',
              auction.bidLockAmount,
            );
            this.jobLog.info(
              `[TransferProcessor] Released ${auction.bidLockAmount} bid lock from buyer ${buyerTeamId}`,
            );
          }
        }

        // Capture the buyer / seller userIds and the player
        // name inside the transaction so the notification
        // fan-out below runs outside the dataSource.transaction.
        // Notification creation can hit a third-party service
        // and we don't want it holding the row lock the entire
        // time.
        const buyerUserId = (
          await teamRepo.findOne({
            where: { id: buyerTeamId },
            select: ['userId'],
          })
        )?.userId;
        const sellerUserId = (
          await teamRepo.findOne({
            where: { id: sellerTeamId },
            select: ['userId'],
          })
        )?.userId;
        const playerName = player.name;

        const solidarityNotices: NonNullable<
          typeof settledContext.solidarityNotices
        > = [];
        for (const paid of solidarityPayoutsPaid) {
          const beneficiary = await teamRepo.findOne({
            where: { id: paid.teamId },
            select: ['userId'],
          });
          if (beneficiary?.userId) {
            solidarityNotices.push({
              ...paid,
              userId: beneficiary.userId,
            });
          }
        }

        this.jobLog.info(
          `[TransferProcessor] Successfully settled ${type}: Player ${playerId} transferred from Team ${sellerTeamId} to Team ${buyerTeamId} for ${amount}`,
        );

        // Publish the post-commit context back to the outer
        // closure. The transaction itself is still void — TypeORM
        // commits when the callback returns without throwing.
        Object.assign(settledContext, {
          buyerUserId,
          buyerTeamName: buyer.name,
          sellerUserId,
          playerName,
          agentFee,
          agentFeeRate,
          solidarityTotal: solidarityPaidTotal,
          solidarityNotices,
        });
      });

      // Notifications fire AFTER the settlement transaction
      // has committed, so a slow / failing notification
      // service can't roll back a settled transfer. Both
      // notifications are best-effort — a failure on either
      // is logged but does not throw.
      const {
        buyerUserId,
        buyerTeamName,
        sellerUserId,
        playerName,
        agentFee,
        agentFeeRate,
        solidarityTotal,
        solidarityNotices,
      } = settledContext;

      if (buyerUserId) {
        try {
          await this.notificationService.create(
            buyerUserId,
            NotificationType.PLAYER_PURCHASED,
            'notification.playerPurchased',
            {
              playerId,
              playerName,
              amount,
              fromTeamId: sellerTeamId,
              toTeamId: buyerTeamId,
            },
          );
        } catch (notifErr) {
          this.jobLog.warn(
            `[TransferProcessor] Buyer notification failed for transaction ${transactionId}: ${
              notifErr instanceof Error ? notifErr.message : String(notifErr)
            }`,
          );
        }
      }

      if (sellerUserId) {
        try {
          await this.notificationService.create(
            sellerUserId,
            NotificationType.PLAYER_SOLD,
            'notification.playerSold',
            {
              playerId,
              playerName,
              amount,
              agentFee,
              agentFeeRate,
              solidarityTotal: solidarityTotal ?? 0,
              netAmount: amount - (agentFee ?? 0) - (solidarityTotal ?? 0),
              fromTeamId: sellerTeamId,
              toTeamId: buyerTeamId,
            },
          );
        } catch (notifErr) {
          this.jobLog.warn(
            `[TransferProcessor] Seller notification failed for transaction ${transactionId}: ${
              notifErr instanceof Error ? notifErr.message : String(notifErr)
            }`,
          );
        }
      }

      for (const notice of solidarityNotices ?? []) {
        const messageKey =
          notice.isMotherClub && notice.isPreviousClub
            ? 'notification.transferSolidarityBoth'
            : notice.isMotherClub
              ? 'notification.transferSolidarityMother'
              : 'notification.transferSolidarityPrevious';
        try {
          await this.notificationService.create(
            notice.userId,
            NotificationType.TRANSFER_SOLIDARITY_RECEIVED,
            messageKey,
            {
              playerId,
              playerName,
              amount: notice.amount,
              transferPrice: amount,
              rate: notice.ratePct,
              buyerTeamId,
              buyerTeamName: buyerTeamName ?? '',
              fromTeamId: sellerTeamId,
              toTeamId: buyerTeamId,
            },
          );
        } catch (notifErr) {
          this.jobLog.warn(
            `[TransferProcessor] Solidarity notification failed for team ${notice.teamId} on transaction ${transactionId}: ${
              notifErr instanceof Error ? notifErr.message : String(notifErr)
            }`,
          );
        }
      }
    } catch (error) {
      // Not-our-row: re-throw untouched. See TransferNotOwnerError —
      // running the FAILED stamp / cleanup here would sabotage whichever
      // worker actually holds the claim.
      if (error instanceof TransferNotOwnerError) {
        throw error;
      }

      this.jobLog.error(
        `[TransferProcessor] Failed to process transaction ${transactionId}: ${error.message || error}`,
      );

      // Mark the transaction FAILED via a CAS so we never
      // clobber a row another worker has already taken to
      // COMPLETED. The race: our CAS claim lost (we threw
      // before settling), but a sibling worker that *won* the
      // CAS has already finished the settlement and stamped
      // COMPLETED. A naive `update(id, {FAILED})` here would
      // overwrite COMPLETED → FAILED, lying to the
      // recoverStuckSettlingAuctions path (which would then
      // CANCEL the auction that's already SOLD). The CAS
      // only fires on PENDING / PROCESSING; on a lost race
      // the other worker's COMPLETED write is the
      // authoritative truth and we skip both the FAILED
      // stamp and the cleanup tx (the sibling will/has
      // already done it).
      const failResult = await this.transferTxRepo.update(
        {
          id: transactionId,
          status: In([
            TransferTransactionStatus.PENDING,
            TransferTransactionStatus.PROCESSING,
          ]),
        },
        {
          status: TransferTransactionStatus.FAILED,
          failureReason: error.message || 'Unknown error',
        },
      );
      if (!failResult.affected) {
        this.jobLog.warn(
          `[TransferProcessor] Transaction ${transactionId} already in terminal state, skipping FAILED + cleanup`,
        );
        throw error;
      }

      // Cleanup the surrounding state in a single transaction.
      // Before this was four independent awaits — a partial
      // failure (e.g. CANCELLED written, then the player update
      // or the lockedCash release failed) would leave the
      // player stuck on `onTransfer = true` until the next
      // restart, since the api-side recovery only runs on
      // bootstrap.
      try {
        await this.dataSource.transaction(async (manager) => {
          const txAuctionRepo = manager.getRepository(AuctionEntity);
          const txPlayerRepo = manager.getRepository(PlayerEntity);
          const txTeamRepo = manager.getRepository(TeamEntity);

          await txAuctionRepo.update(auctionId, {
            status: AuctionStatus.CANCELLED,
          });
          await txPlayerRepo.update(playerId, {
            onTransfer: false,
          });

          // Release the buyer's locked cash if they were the
          // current high bidder. Read inside the same tx so we
          // see the post-CANCELLED auction row consistently.
          const auctionForRelease = await txAuctionRepo.findOne({
            where: { id: auctionId },
          });
          if (
            auctionForRelease?.bidLockAmount &&
            auctionForRelease?.currentBidderId === buyerTeamId
          ) {
            await txTeamRepo.decrement(
              { id: buyerTeamId },
              'lockedCash',
              auctionForRelease.bidLockAmount,
            );
          }
        });
      } catch (cleanupError) {
        // The settlement already failed; if the cleanup tx also
        // failed, log loudly and let the next bootstrap recover
        // (transferTx is already FAILED, so the recovery path
        // will see the FAILED state and finish the cleanup).
        this.jobLog.error(
          `[TransferProcessor] Cleanup transaction also failed for transaction ${transactionId}: ${cleanupError instanceof Error ? cleanupError.message : String(cleanupError)}`,
          cleanupError instanceof Error ? cleanupError.stack : undefined,
        );
      }

      throw error;
    }
  }
}
