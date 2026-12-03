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
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CreateThreadReqDto } from './dto/create-thread.req.dto';
import { GetThreadReqDto } from './dto/get-thread.req.dto';
import { ListThreadsReqDto } from './dto/list-threads.req.dto';
import {
  CreateThreadResponseDto,
  MailBlockResponseDto,
  MailBlocksResponseDto,
  MailMarkAllReadResponseDto,
  MailMarkReadResponseDto,
  MailPermissionResponseDto,
  MailThreadDetailResponseDto,
  MailThreadListResponseDto,
  MailUnreadCountResponseDto,
  SendMessageResponseDto,
} from './dto/mail.res.dto';
import { SendMessageReqDto } from './dto/send-message.req.dto';
import { MailMessageService } from './mail-message.service';
import { MailPermissionService } from './mail-permission.service';
import { MailThreadService } from './mail-thread.service';

@ApiTags('Mail')
@ApiBearerAuth()
@Controller({ path: 'mail', version: '1' })
@UseGuards(AuthGuard)
export class MailController {
  constructor(
    private readonly threadService: MailThreadService,
    private readonly messageService: MailMessageService,
    private readonly permissionService: MailPermissionService,
  ) {}

  @Get('threads')
  @ApiOperation({ summary: 'List the current user’s mail threads' })
  async listThreads(
    @CurrentUser('id') userId: Uuid,
    @Query() query: ListThreadsReqDto,
  ): Promise<MailThreadListResponseDto> {
    return this.threadService.listThreads(userId, query);
  }

  @Get('unread-count')
  @ApiOperation({ summary: 'Total unread mail count for the header badge' })
  async unreadCount(
    @CurrentUser('id') userId: Uuid,
  ): Promise<MailUnreadCountResponseDto> {
    return { count: await this.messageService.unreadCount(userId) };
  }

  @Post('read-all')
  @HttpCode(HttpStatus.OK)
  async markAllRead(
    @CurrentUser('id') userId: Uuid,
  ): Promise<MailMarkAllReadResponseDto> {
    return this.messageService.markAllRead(userId);
  }

  @Get('blocks')
  async listBlocks(
    @CurrentUser('id') userId: Uuid,
  ): Promise<MailBlocksResponseDto> {
    return { items: await this.permissionService.getBlockedUsers(userId) };
  }

  @Get('users/:userId/permission')
  async permission(
    @CurrentUser('id') userId: Uuid,
    @Param('userId', ParseUUIDPipe) targetId: Uuid,
  ): Promise<MailPermissionResponseDto> {
    return this.permissionService.getPermission(userId, targetId);
  }

  @Post('users/:userId/block')
  @HttpCode(HttpStatus.OK)
  async block(
    @CurrentUser('id') userId: Uuid,
    @Param('userId', ParseUUIDPipe) targetId: Uuid,
  ): Promise<MailBlockResponseDto> {
    await this.permissionService.blockUser(userId, targetId);
    return { blocked: true };
  }

  @Delete('users/:userId/block')
  @HttpCode(HttpStatus.OK)
  async unblock(
    @CurrentUser('id') userId: Uuid,
    @Param('userId', ParseUUIDPipe) targetId: Uuid,
  ): Promise<MailBlockResponseDto> {
    await this.permissionService.unblockUser(userId, targetId);
    return { blocked: false };
  }

  @Post('threads')
  @HttpCode(HttpStatus.OK)
  async createThread(
    @CurrentUser('id') userId: Uuid,
    @Body() dto: CreateThreadReqDto,
  ): Promise<CreateThreadResponseDto> {
    return this.threadService.createDirectThread(userId, dto);
  }

  @Get('threads/:threadId')
  async threadDetail(
    @CurrentUser('id') userId: Uuid,
    @Param('threadId', ParseIntPipe) threadId: number,
    @Query() query: GetThreadReqDto,
  ): Promise<MailThreadDetailResponseDto> {
    return this.threadService.getThreadDetail(userId, threadId, query);
  }

  @Delete('threads/:threadId')
  @HttpCode(HttpStatus.OK)
  async deleteThread(
    @CurrentUser('id') userId: Uuid,
    @Param('threadId', ParseIntPipe) threadId: number,
  ): Promise<{ ok: boolean }> {
    await this.threadService.deleteThread(userId, threadId);
    return { ok: true };
  }

  @Post('threads/:threadId/messages')
  @HttpCode(HttpStatus.OK)
  async sendMessage(
    @CurrentUser('id') userId: Uuid,
    @Param('threadId', ParseIntPipe) threadId: number,
    @Body() dto: SendMessageReqDto,
  ): Promise<SendMessageResponseDto> {
    return this.messageService.sendMessage(userId, threadId, dto);
  }

  @Post('threads/:threadId/read')
  @HttpCode(HttpStatus.OK)
  async markRead(
    @CurrentUser('id') userId: Uuid,
    @Param('threadId', ParseIntPipe) threadId: number,
  ): Promise<MailMarkReadResponseDto> {
    return this.messageService.markRead(userId, threadId);
  }
}
