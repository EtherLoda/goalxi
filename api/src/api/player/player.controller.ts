import { OffsetPaginatedDto } from '@/common/dto/offset-pagination/paginated.dto';
import { ApiAuth } from '@/decorators/http.decorators';
import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { CreatePlayerReqDto } from './dto/create-player.req.dto';
import { ListPlayerReqDto } from './dto/list-player.req.dto';
import { PlayerPublicResDto, PlayerResDto } from './dto/player.res.dto';
import { UpdatePlayerReqDto } from './dto/update-player.req.dto';
import { PlayerTransferResDto } from './dto/player-transfer.res.dto';
import { PlayerService } from './player.service';

import { Public } from '@/decorators/public.decorator';
import { CurrentUser } from '@/decorators/current-user.decorator';
import { Uuid } from '@/common/types/common.type';

@ApiTags('Players')
@Controller({
  path: 'players',
  version: '1',
})
export class PlayerController {
  constructor(private readonly playerService: PlayerService) {}

  @ApiAuth({ summary: 'Create a new player' })
  @Post()
  @ApiOkResponse({ type: PlayerResDto })
  async create(
    @Body() createPlayerDto: CreatePlayerReqDto,
  ): Promise<PlayerResDto> {
    return this.playerService.create(createPlayerDto);
  }

  @Public()
  @ApiAuth({ summary: 'Get all players' })
  @Get()
  @ApiOkResponse({ type: OffsetPaginatedDto<PlayerResDto> })
  async findAll(
    @Query() query: ListPlayerReqDto,
  ): Promise<OffsetPaginatedDto<PlayerResDto | PlayerPublicResDto>> {
    return this.playerService.findMany(query);
  }

  @Public()
  @ApiAuth({ summary: "A player's transfer history, newest first" })
  @Get(':id/transfers')
  async findTransfers(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<PlayerTransferResDto[]> {
    return this.playerService.findTransfers(id);
  }

  @Public()
  @ApiAuth({ summary: 'Get a player by ID' })
  @Get(':id')
  @ApiOkResponse({ type: PlayerResDto })
  async findOne(@Param('id') id: string): Promise<PlayerResDto> {
    return this.playerService.findOne(id);
  }

  @ApiAuth({ summary: 'Update a player' })
  @Patch(':id')
  @ApiOkResponse({ type: PlayerResDto })
  async update(
    @Param('id', ParseIntPipe) id: number,
    @Body() updatePlayerDto: UpdatePlayerReqDto,
  ): Promise<PlayerResDto> {
    return this.playerService.update(id, updatePlayerDto);
  }

  @ApiAuth({ summary: "Owner-only: set or clear a player's position label and shirt number" })
  @Patch(':id/labels')
  async updateOwnerLabels(
    @CurrentUser('id') userId: Uuid,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { position?: string | null; shirtNumber?: number | null },
  ): Promise<{ id: number; position: string | null; shirtNumber: number | null }> {
    return this.playerService.updateOwnerLabels(userId, id, body ?? {});
  }

  @ApiAuth({ summary: 'Owner-only: release a senior player to free agency' })
  @Post(':id/release')
  async release(
    @CurrentUser('id') userId: Uuid,
    @Param('id', ParseIntPipe) id: number,
  ): Promise<{ id: number; released: boolean }> {
    return this.playerService.release(userId, id);
  }

  @ApiAuth({ summary: 'Delete a player' })
  @Delete(':id')
  @ApiOkResponse({ type: PlayerResDto })
  async remove(@Param('id', ParseIntPipe) id: number): Promise<void> {
    return this.playerService.delete(id);
  }
}
