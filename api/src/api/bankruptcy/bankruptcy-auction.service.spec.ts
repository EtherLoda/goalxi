import { AuctionStatus } from '@goalxi/database';
import {
  BankruptcyAuctionService,
  BankruptcyBusyError,
} from './bankruptcy-auction.service';

function activeRow(overrides: Record<string, any> = {}) {
  return {
    id: 'auction-1',
    playerId: 42,
    status: AuctionStatus.ACTIVE,
    currentBidderId: 'bidder-1',
    winnerId: null,
    bidLockAmount: 500,
    ...overrides,
  };
}

function auctionQuery(rows: any[]) {
  const qb: any = {
    setLock: jest.fn(() => qb),
    where: jest.fn(() => qb),
    andWhere: jest.fn(() => qb),
    getMany: jest.fn().mockResolvedValue(rows),
  };
  return qb;
}

function transferQuery(count: number) {
  const qb: any = {
    where: jest.fn(() => qb),
    andWhere: jest.fn(() => qb),
    getCount: jest.fn().mockResolvedValue(count),
  };
  return qb;
}

describe('BankruptcyAuctionService', () => {
  const service = new BankruptcyAuctionService();
  let auctionQb: any;
  let transferQb: any;
  let manager: any;

  beforeEach(() => {
    auctionQb = auctionQuery([]);
    transferQb = transferQuery(0);
    manager = {
      getRepository: jest.fn((entity: any) =>
        entity.name === 'AuctionEntity'
          ? { createQueryBuilder: () => auctionQb }
          : { createQueryBuilder: () => transferQb },
      ),
      query: jest.fn().mockResolvedValue(undefined),
    };
  });

  it('does nothing when the club has no active auctions', async () => {
    await expect(
      service.cancelForTeam(manager, 'team-1' as any),
    ).resolves.toEqual({ cancelled: 0 });
    expect(manager.query).not.toHaveBeenCalled();
  });

  it('cancels active auctions, releases the bidder cash and clears onTransfer', async () => {
    auctionQb = auctionQuery([activeRow()]);
    manager.getRepository = jest.fn((entity: any) =>
      entity.name === 'AuctionEntity'
        ? { createQueryBuilder: () => auctionQb }
        : { createQueryBuilder: () => transferQb },
    );

    await expect(
      service.cancelForTeam(manager, 'team-1' as any),
    ).resolves.toEqual({ cancelled: 1 });

    expect(manager.query).toHaveBeenCalledWith(
      expect.stringContaining('locked_cash'),
      ['bidder-1', 500],
    );
    expect(manager.query).toHaveBeenCalledWith(
      expect.stringContaining("status\" = 'CANCELLED'"),
      ['auction-1'],
    );
    expect(manager.query).toHaveBeenCalledWith(
      expect.stringContaining('on_transfer'),
      [42],
    );
  });

  it('does not release the failed club own locked cash', async () => {
    auctionQb = auctionQuery([activeRow({ currentBidderId: 'team-1' })]);
    manager.getRepository = jest.fn((entity: any) =>
      entity.name === 'AuctionEntity'
        ? { createQueryBuilder: () => auctionQb }
        : { createQueryBuilder: () => transferQb },
    );

    await service.cancelForTeam(manager, 'team-1' as any);

    expect(manager.query).not.toHaveBeenCalledWith(
      expect.stringContaining('locked_cash'),
      expect.anything(),
    );
  });

  it('refuses to convert while an auction is settling', async () => {
    auctionQb = auctionQuery([activeRow({ status: AuctionStatus.SETTLING })]);
    manager.getRepository = jest.fn((entity: any) =>
      entity.name === 'AuctionEntity'
        ? { createQueryBuilder: () => auctionQb }
        : { createQueryBuilder: () => transferQb },
    );

    await expect(
      service.cancelForTeam(manager, 'team-1' as any),
    ).rejects.toBeInstanceOf(BankruptcyBusyError);
  });

  it('refuses to convert while a transfer is pending', async () => {
    auctionQb = auctionQuery([]);
    transferQb = transferQuery(2);
    manager.getRepository = jest.fn((entity: any) =>
      entity.name === 'AuctionEntity'
        ? { createQueryBuilder: () => auctionQb }
        : { createQueryBuilder: () => transferQb },
    );

    await expect(
      service.cancelForTeam(manager, 'team-1' as any),
    ).rejects.toThrow(`Team team-1 has 2 pending transfer(s)`);
  });
});
