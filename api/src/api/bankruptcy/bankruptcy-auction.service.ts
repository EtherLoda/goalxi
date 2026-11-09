import {
  AuctionEntity,
  AuctionStatus,
  TransferTransactionEntity,
  TransferTransactionStatus,
  Uuid,
} from '@goalxi/database';
import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';

/**
 * Raised when a club cannot be converted yet because an auction or a
 * transfer is mid-settlement. BullMQ retries the finance-settlement job;
 * the conversion itself is idempotent.
 */
export class BankruptcyBusyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BankruptcyBusyError';
  }
}

/**
 * Cancels the bankruptcy club's auctions and releases the cash other
 * clubs locked on those auctions.
 *
 * `createTeam` only deletes auctions where `team_id` is the failed club;
 * it does not know about auctions the failed club was *bidding* on, and
 * it would leave those bidders' `locked_cash` hanging.
 */
@Injectable()
export class BankruptcyAuctionService {
  async cancelForTeam(
    manager: EntityManager,
    teamId: Uuid,
  ): Promise<{ cancelled: number }> {
    const activeRows = await manager
      .getRepository(AuctionEntity)
      .createQueryBuilder('a')
      .setLock('pessimistic_write')
      .where('a.status IN (:...statuses)', {
        statuses: [AuctionStatus.ACTIVE, AuctionStatus.SETTLING],
      })
      .andWhere(
        '(a.teamId = :teamId OR a.currentBidderId = :teamId OR a.winnerId = :teamId)',
        { teamId },
      )
      .getMany();

    if (activeRows.some((row) => row.status === AuctionStatus.SETTLING)) {
      throw new BankruptcyBusyError(
        `Team ${teamId} has an auction in SETTLING state`,
      );
    }

    const pendingTransfers = await manager
      .getRepository(TransferTransactionEntity)
      .createQueryBuilder('t')
      .where('t.status IN (:...statuses)', {
        statuses: [
          TransferTransactionStatus.PENDING,
          TransferTransactionStatus.PROCESSING,
        ],
      })
      .andWhere('(t.fromTeamId = :teamId OR t.toTeamId = :teamId)', {
        teamId,
      })
      .getCount();

    if (pendingTransfers > 0) {
      throw new BankruptcyBusyError(
        `Team ${teamId} has ${pendingTransfers} pending transfer(s)`,
      );
    }

    for (const row of activeRows) {
      if (
        row.currentBidderId &&
        row.currentBidderId !== teamId &&
        row.bidLockAmount > 0
      ) {
        await manager.query(
          `UPDATE "team"
              SET "locked_cash" = GREATEST(0, "locked_cash" - $2)
            WHERE "id" = $1`,
          [row.currentBidderId, row.bidLockAmount],
        );
      }

      await manager.query(
        `UPDATE "auction"
            SET "status" = 'CANCELLED',
                "current_bidder_id" = NULL,
                "bid_lock_amount" = 0,
                "winner_id" = NULL
          WHERE "id" = $1`,
        [row.id],
      );
      await manager.query(
        `UPDATE "player" SET "on_transfer" = false WHERE "id" = $1`,
        [row.playerId],
      );
    }

    return { cancelled: activeRows.length };
  }
}
