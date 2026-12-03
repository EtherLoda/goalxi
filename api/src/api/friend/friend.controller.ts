import { CurrentUser } from '@/decorators/current-user.decorator';
import { AuthGuard } from '@/guards/auth.guard';
import { Uuid } from '@goalxi/database';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { SendFriendRequestDto } from './dto/friend.req.dto';
import {
  FriendItemResDto,
  FriendRequestsListResDto,
  FriendStatusResDto,
} from './dto/friend.res.dto';
import { FriendService } from './friend.service';

@ApiTags('Friends')
@ApiBearerAuth()
@Controller({ path: 'friends', version: '1' })
@UseGuards(AuthGuard)
export class FriendController {
  constructor(private readonly friendService: FriendService) {}

  @Get()
  @ApiOperation({ summary: 'List accepted friends with their current club' })
  async listFriends(
    @CurrentUser('id') userId: Uuid,
  ): Promise<FriendItemResDto[]> {
    return this.friendService.listFriends(userId);
  }

  @Get('requests')
  @ApiOperation({ summary: 'List incoming and outgoing pending friend requests' })
  async listRequests(
    @CurrentUser('id') userId: Uuid,
  ): Promise<FriendRequestsListResDto> {
    return this.friendService.listRequests(userId);
  }

  @Get('pending-count')
  @ApiOperation({ summary: 'Pending incoming friend request count for header badge' })
  async getPendingCount(
    @CurrentUser('id') userId: Uuid,
  ): Promise<{ count: number }> {
    return this.friendService.getPendingCount(userId);
  }

  @Get('status/:userId')
  @ApiOperation({ summary: 'Get relationship status with another manager' })
  async getStatus(
    @CurrentUser('id') viewerId: Uuid,
    @Param('userId', ParseUUIDPipe) targetUserId: Uuid,
  ): Promise<FriendStatusResDto> {
    return this.friendService.getStatus(viewerId, targetUserId);
  }

  @Post('requests')
  @ApiOperation({ summary: 'Send a friend request (auto-accepts mutual pending)' })
  async sendRequest(
    @CurrentUser('id') viewerId: Uuid,
    @Body() dto: SendFriendRequestDto,
  ): Promise<FriendStatusResDto> {
    return this.friendService.sendRequest(viewerId, dto);
  }

  @Post('requests/:id/accept')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Accept a pending incoming friend request' })
  async acceptRequest(
    @CurrentUser('id') viewerId: Uuid,
    @Param('id', ParseIntPipe) requestId: number,
  ): Promise<FriendStatusResDto> {
    return this.friendService.acceptRequest(viewerId, requestId);
  }

  @Post('requests/:id/decline')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Decline a pending incoming friend request' })
  async declineRequest(
    @CurrentUser('id') viewerId: Uuid,
    @Param('id', ParseIntPipe) requestId: number,
  ): Promise<void> {
    return this.friendService.declineRequest(viewerId, requestId);
  }

  @Delete('requests/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Cancel an outgoing pending friend request' })
  async cancelRequest(
    @CurrentUser('id') viewerId: Uuid,
    @Param('id', ParseIntPipe) requestId: number,
  ): Promise<void> {
    return this.friendService.cancelRequest(viewerId, requestId);
  }

  @Delete(':userId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Remove an existing friend' })
  async removeFriend(
    @CurrentUser('id') viewerId: Uuid,
    @Param('userId', ParseUUIDPipe) friendUserId: Uuid,
  ): Promise<void> {
    return this.friendService.removeFriend(viewerId, friendUserId);
  }
}
