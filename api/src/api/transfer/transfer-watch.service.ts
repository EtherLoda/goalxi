import { Uuid } from '@/common/types/common.type';
import {
  AuctionEntity,
  TeamEntity,
  TransferWatchEntity,
} from '@goalxi/database';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { LessThan, Repository } from 'typeorm';

/** Max interest entries per club. */
export const TRANSFER_WATCH_MAX = 50;

export interface TransferWatchDto {
  auctionId: string;
  playerId: number;
  name: string;
  age: number;
  ageDays: number | null;
  position: string | null;
  isGoalkeeper: boolean;
  teamName: string | null;
  expiresAt: string;
  addedAt: string;
}

@Injectable()
export class TransferWatchService {
  constructor(
    @InjectRepository(TransferWatchEntity)
    private readonly watchRepo: Repository<TransferWatchEntity>,
    @InjectRepository(AuctionEntity)
    private readonly auctionRepo: Repository<AuctionEntity>,
    @InjectRepository(TeamEntity)
    private readonly teamRepo: Repository<TeamEntity>,
  ) {}

  private async teamIdFor(userId: Uuid): Promise<Uuid> {
    const team = await this.teamRepo.findOneBy({ userId });
    if (!team) throw new NotFoundException('User has no team');
    return team.id as Uuid;
  }

  private toDto(w: TransferWatchEntity): TransferWatchDto {
    return {
      auctionId: w.auctionId,
      playerId: w.playerId,
      name: w.playerName,
      age: w.age,
      ageDays: w.ageDays,
      position: w.position,
      isGoalkeeper: w.isGoalkeeper,
      teamName: w.sellerTeamName,
      expiresAt: w.expiresAt.toISOString(),
      addedAt: w.createdAt.toISOString(),
    };
  }

  async list(userId: Uuid): Promise<TransferWatchDto[]> {
    const teamId = await this.teamIdFor(userId);
    const rows = await this.watchRepo.find({
      where: { teamId },
      order: { expiresAt: 'ASC' },
    });
    return rows.map((r) => this.toDto(r));
  }

  async add(userId: Uuid, auctionId: string): Promise<TransferWatchDto> {
    const teamId = await this.teamIdFor(userId);
    const existing = await this.watchRepo.findOneBy({ teamId, auctionId: auctionId as Uuid });
    if (existing) return this.toDto(existing);

    const count = await this.watchRepo.countBy({ teamId });
    if (count >= TRANSFER_WATCH_MAX) {
      throw new BadRequestException(`Interest list is full (${TRANSFER_WATCH_MAX})`);
    }
    const auction = await this.auctionRepo.findOne({
      where: { id: auctionId as Uuid },
      relations: ['player', 'team'],
    });
    if (!auction) throw new NotFoundException('Auction not found');
    if (auction.teamId === teamId) {
      throw new BadRequestException('Cannot add your own listing');
    }
    const p = auction.player;
    const [age, ageDays] = p.getExactAge();
    const row = await this.watchRepo.save(
      new TransferWatchEntity({
        teamId,
        auctionId: auction.id as Uuid,
        playerId: p.id,
        playerName: p.name,
        age,
        ageDays,
        position: p.position ?? null,
        isGoalkeeper: !!p.isGoalkeeper,
        sellerTeamName: auction.team?.name ?? null,
        expiresAt: auction.expiresAt,
      }),
    );
    return this.toDto(row);
  }

  async remove(userId: Uuid, auctionId: string): Promise<void> {
    const teamId = await this.teamIdFor(userId);
    await this.watchRepo.delete({ teamId, auctionId: auctionId as Uuid });
  }

  async clearEnded(userId: Uuid): Promise<number> {
    const teamId = await this.teamIdFor(userId);
    const res = await this.watchRepo.delete({ teamId, expiresAt: LessThan(new Date()) });
    return res.affected ?? 0;
  }
}
