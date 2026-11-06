import { CurrentUser } from '@/decorators/current-user.decorator';
import { Roles } from '@/decorators/roles.decorator';
import { AuthGuard } from '@/guards/auth.guard';
import { RolesGuard } from '@/guards/roles.guard';
import { Uuid } from '@/common/types/common.type';
import { UserRole } from '@goalxi/database';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AnnouncementService } from './announcement.service';
import {
  AnnouncementIdParamDto,
  AnnouncementSlugParamDto,
  ListAnnouncementsReqDto,
  MarkAnnouncementsReadReqDto,
  UpsertAnnouncementReqDto,
} from './dto/announcement.dto';

/**
 * Public read surface + admin authoring.
 *
 * Reading requires a session because the payload carries `isRead`, and
 * the archive lives behind the app shell anyway. Writing is ADMIN-only —
 * there is no editor UI yet, so these endpoints are driven from curl or
 * a script (see `docs/announcements.md`).
 *
 * Route order matters: the literal `unread-count` path is declared before
 * `:slug`, otherwise Nest would match it as a slug.
 */
@Controller({ path: 'announcements', version: '1' })
@ApiTags('Announcements')
@ApiBearerAuth()
@UseGuards(AuthGuard)
export class AnnouncementController {
  constructor(private readonly announcementService: AnnouncementService) {}

  @Get()
  @ApiOperation({ summary: 'List announcements (localised, newest first)' })
  async list(
    @CurrentUser('id') userId: Uuid,
    @Query() query: ListAnnouncementsReqDto,
  ) {
    return this.announcementService.list(userId, {
      page: query.page,
      limit: query.limit,
      type: query.type,
      locale: query.locale,
    });
  }

  @Get('unread-count')
  @ApiOperation({ summary: 'How many visible announcements this user has not read' })
  async unreadCount(@CurrentUser('id') userId: Uuid) {
    return { count: await this.announcementService.unreadCount(userId) };
  }

  @Get(':slug')
  @ApiOperation({ summary: 'One announcement by slug' })
  async detail(
    @CurrentUser('id') userId: Uuid,
    @Param() params: AnnouncementSlugParamDto,
    @Query('locale') locale?: string,
  ) {
    return this.announcementService.findBySlug(
      params.slug,
      userId,
      locale === 'en' ? 'en' : 'zh',
    );
  }

  @Post('read-all')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Mark every visible announcement as read' })
  async markAllRead(@CurrentUser('id') userId: Uuid) {
    return this.announcementService.markAllRead(userId);
  }

  @Post(':id/read')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Mark one announcement as read' })
  async markRead(
    @CurrentUser('id') userId: Uuid,
    @Param() params: AnnouncementIdParamDto,
    @Body() _body: MarkAnnouncementsReadReqDto,
  ) {
    await this.announcementService.markRead(userId, params.id);
    return { ok: true };
  }

  @Post()
  @UseGuards(RolesGuard)
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: 'ADMIN: create an announcement' })
  async create(@Body() body: UpsertAnnouncementReqDto) {
    const created = await this.announcementService.create(body);
    return { id: created.id, slug: created.slug };
  }

  @Patch(':id')
  @UseGuards(RolesGuard)
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: 'ADMIN: update an announcement' })
  async update(
    @Param() params: AnnouncementIdParamDto,
    @Body() body: UpsertAnnouncementReqDto,
  ) {
    const updated = await this.announcementService.update(params.id, body);
    return { id: updated.id, slug: updated.slug };
  }

  @Delete(':id')
  @UseGuards(RolesGuard)
  @Roles(UserRole.ADMIN)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'ADMIN: delete an announcement' })
  async remove(@Param() params: AnnouncementIdParamDto) {
    await this.announcementService.remove(params.id);
    return { ok: true };
  }
}
