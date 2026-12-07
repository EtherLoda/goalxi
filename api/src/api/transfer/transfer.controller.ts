import { Uuid } from '@/common/types/common.type';
import { CurrentUser } from '@/decorators/current-user.decorator';
import { AuthGuard } from '@/guards/auth.guard';
import {
  currentGameDay,
  GAME_SETTINGS,
  PlayerTransactionEntity,
  TeamEntity,
  TransferTransactionEntity,
} from '@goalxi/database';
import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { InjectRepository } from '@nestjs/typeorm';
import { plainToInstance } from 'class-transformer';
import { In, Repository } from 'typeorm';
import { toAuctionResDto, toMyBidResDto } from './auction.mapper';
import { AuctionService } from './auction.service';
import { TransferCompareService } from './transfer-compare.service';
import { TransferWatchService, type TransferWatchDto } from './transfer-watch.service';
import { TransferShortlistService, type ShortlistResDto } from './transfer-shortlist.service';
import {
  MarketTagDto,
  TransferCompareResDto,
} from './dto/transfer-compare.res.dto';
import type { MarketIndex } from '@goalxi/database';
import { AuctionResDto } from './dto/auction.res.dto';
import { BuyoutResDto } from './dto/buyout.res.dto';
import { CreateAuctionReqDto } from './dto/create-auction.req.dto';
import { MyBidResDto } from './dto/my-bid.res.dto';
import { PlaceBidReqDto } from './dto/place-bid.req.dto';
import { PlaceBidResDto } from './dto/place-bid.res.dto';
import { TransactionResDto } from './dto/transaction.res.dto';

@Controller({
  path: 'transfer',
  version: '1',
})
@ApiTags('Transfer')
@ApiBearerAuth()
@UseGuards(AuthGuard)
export class TransferController {
  constructor(
    private readonly auctionService: AuctionService,
    private readonly compareService: TransferCompareService,
    private readonly watchService: TransferWatchService,
    private readonly shortlistService: TransferShortlistService,
    @InjectRepository(TeamEntity)
    private readonly teamRepo: Repository<TeamEntity>,
    @InjectRepository(PlayerTransactionEntity)
    private readonly playerTxRepo: Repository<PlayerTransactionEntity>,
  ) {}

  /**
   * Attach the player's PWI and exact age at the moment of each sale, read
   * from `player_transaction` (written by settlement). Older rows have no
   * stored age; derive it from the player's `createdDay` and the sale date.
   */
  private async withSaleSnapshot(
    rows: TransferTransactionEntity[],
  ): Promise<TransactionResDto[]> {
    const ids = rows.map((r) => r.auctionId).filter((x): x is NonNullable<typeof x> => !!x);
    const snaps = ids.length
      ? await this.playerTxRepo.find({
          where: { auctionId: In(ids) },
          select: ['auctionId', 'pwi', 'ageDays'],
        })
      : [];
    const byAuction = new Map(snaps.map((s) => [s.auctionId, s]));
    const DPY = GAME_SETTINGS.DAYS_PER_YEAR;
    return rows.map((r) => {
      const dto = plainToInstance(TransactionResDto, r);
      const snap = r.auctionId != null ? byAuction.get(r.auctionId) : undefined;
      const when = r.settledAt ?? r.createdAt;
      const days =
        snap?.ageDays ??
        (r.player && when
          ? Math.max(0, currentGameDay(new Date(when)) - r.player.createdDay)
          : null);
      dto.pwiAtSale = snap?.pwi ?? null;
      dto.ageYearsAtSale = days === null ? null : Math.floor(days / DPY);
      dto.ageDaysAtSale = days === null ? null : days % DPY;
      dto.playerReleased = Boolean(r.player?.deletedAt);
      return dto;
    });
  }

  @Get('compare')
  @ApiOperation({
    summary:
      'Recent comparable sales for an in-flight auction or one of your own players',
  })
  async compare(
    @CurrentUser('id') userId: Uuid,
    @Query('auctionId') auctionId?: string,
    @Query('playerId') playerId?: string,
  ): Promise<TransferCompareResDto> {
    const parsedAuctionId =
      auctionId !== undefined ? Number.parseInt(auctionId, 10) : undefined;
    const parsed =
      playerId !== undefined ? Number.parseInt(playerId, 10) : undefined;
    return this.compareService.compare(userId, {
      auctionId:
        parsedAuctionId !== undefined && Number.isFinite(parsedAuctionId)
          ? parsedAuctionId
          : undefined,
      playerId: parsed !== undefined && Number.isFinite(parsed) ? parsed : undefined,
    });
  }

  @Get('market-index')
  @ApiOperation({ summary: 'Recent transfer prices vs the previous four weeks' })
  async marketIndex(): Promise<MarketIndex> {
    return this.compareService.marketIndex();
  }

  @Get('market-tags')
  @ApiOperation({
    summary: 'Below / near / above market tag for every in-flight auction',
  })
  async marketTags(): Promise<MarketTagDto[]> {
    return this.compareService.marketTags();
  }

  @Get('shortlist')
  @ApiOperation({
    summary:
      'Everything on my shortlist in one call: bidding, watching, selling, and the last 48h of results',
  })
  async shortlist(@CurrentUser('id') userId: Uuid): Promise<ShortlistResDto> {
    return this.shortlistService.getShortlist(userId);
  }

  // Interest list (意向)
  @Get('watch')
  @ApiOperation({ summary: 'My transfer interest list' })
  async listWatch(@CurrentUser('id') userId: Uuid): Promise<TransferWatchDto[]> {
    return this.watchService.list(userId);
  }

  @Post('watch/:auctionId')
  @ApiOperation({ summary: 'Add an auction to my interest list' })
  async addWatch(
    @CurrentUser('id') userId: Uuid,
    @Param('auctionId', ParseIntPipe) auctionId: number,
  ): Promise<TransferWatchDto> {
    return this.watchService.add(userId, auctionId);
  }

  @Delete('watch/ended')
  @ApiOperation({ summary: 'Remove ended auctions from my interest list' })
  async clearEndedWatch(@CurrentUser('id') userId: Uuid): Promise<{ removed: number }> {
    return { removed: await this.watchService.clearEnded(userId) };
  }

  @Delete('watch/:auctionId')
  @ApiOperation({ summary: 'Remove an auction from my interest list' })
  async removeWatch(
    @CurrentUser('id') userId: Uuid,
    @Param('auctionId', ParseIntPipe) auctionId: number,
  ): Promise<void> {
    await this.watchService.remove(userId, auctionId);
  }

  // Auction endpoints
  @Get('auction')
  @ApiOperation({
    summary:
      'Get all in-flight auctions (ACTIVE + SETTLING) plus SOLD/EXPIRED within 3 minutes',
  })
  async findAllAuctions(): Promise<AuctionResDto[]> {
    const auctions = await this.auctionService.findAllInFlight();
    return auctions.map((a) => toAuctionResDto(a));
  }

  @Get('auction/my-bids')
  @ApiOperation({ summary: 'Get auctions where current team has bid' })
  async findMyBids(@CurrentUser('id') userId: Uuid): Promise<MyBidResDto[]> {
    const team = await this.teamRepo.findOneBy({ userId });
    if (!team) throw new Error('User has no team');
    const auctions = await this.auctionService.findMyBids(team.id);
    return auctions.map((a) => toMyBidResDto(a, team.id));
  }

  @Get('auction/my-listings')
  @ApiOperation({ summary: 'Get auctions listed by current team' })
  async findMyListings(
    @CurrentUser('id') userId: Uuid,
  ): Promise<AuctionResDto[]> {
    const team = await this.teamRepo.findOneBy({ userId });
    if (!team) throw new Error('User has no team');
    const auctions = await this.auctionService.findMyListings(team.id);
    return auctions.map((a) => toAuctionResDto(a));
  }

  @Get('transactions/purchases')
  @ApiOperation({ summary: 'Get purchase transactions for current team' })
  async findMyPurchases(
    @CurrentUser('id') userId: Uuid,
    @Query('date') date?: string,
    @Query('season') season?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ): Promise<{
    items: TransactionResDto[];
    meta: { total: number; page: number; limit: number; totalPages: number };
  }> {
    const team = await this.teamRepo.findOneBy({ userId });
    if (!team) throw new Error('User has no team');
    const result = await this.auctionService.findMyPurchases(
      team.id,
      date,
      season ? parseInt(season, 10) : undefined,
      page ? parseInt(page, 10) : undefined,
      limit ? parseInt(limit, 10) : undefined,
    );
    return {
      items: await this.withSaleSnapshot(result.items),
      meta: result.meta,
    };
  }

  @Get('transactions/sales')
  @ApiOperation({ summary: 'Get sale transactions for current team' })
  async findMySales(
    @CurrentUser('id') userId: Uuid,
    @Query('date') date?: string,
    @Query('season') season?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ): Promise<{
    items: TransactionResDto[];
    meta: { total: number; page: number; limit: number; totalPages: number };
  }> {
    const team = await this.teamRepo.findOneBy({ userId });
    if (!team) throw new Error('User has no team');
    const result = await this.auctionService.findMySales(
      team.id,
      date,
      season ? parseInt(season, 10) : undefined,
      page ? parseInt(page, 10) : undefined,
      limit ? parseInt(limit, 10) : undefined,
    );
    return {
      items: await this.withSaleSnapshot(result.items),
      meta: result.meta,
    };
  }

  @Post('auction')
  @ApiOperation({ summary: 'Create an auction for a player' })
  async createAuction(
    @CurrentUser('id') userId: Uuid,
    @Body() dto: CreateAuctionReqDto,
  ): Promise<AuctionResDto> {
    const auction = await this.auctionService.createAuction(userId, dto);
    return toAuctionResDto(auction);
  }

  @Post('auction/:id/bid')
  @ApiOperation({ summary: 'Place a bid on an auction' })
  async placeBid(
    @CurrentUser('id') userId: Uuid,
    @Param('id', ParseIntPipe) auctionId: number,
    @Body() dto: PlaceBidReqDto,
  ): Promise<PlaceBidResDto> {
    const result = await this.auctionService.placeBid(userId, auctionId, dto);
    return {
      ...toAuctionResDto(result.auction),
      lockedAmount: result.lockedAmount,
    };
  }

  @Post('auction/:id/buyout')
  @ApiOperation({ summary: 'Buy out an auction immediately at buyout price' })
  async buyout(
    @CurrentUser('id') userId: Uuid,
    @Param('id', ParseIntPipe) auctionId: number,
  ): Promise<BuyoutResDto> {
    return this.auctionService.buyout(userId, auctionId);
  }
}
