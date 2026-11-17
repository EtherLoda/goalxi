import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Uuid } from '@goalxi/database';
import { CurrentUser } from '../../decorators/current-user.decorator';
import { AuthGuard } from '../../guards/auth.guard';
import { AcademyService } from './academy.service';

/**
 * RFC 0002 youth academy API. Every route is scoped to the caller's
 * club — the team comes from the JWT, never from the path, so there is
 * no way to address somebody else's academy.
 */
@Controller({ path: 'academy', version: '1' })
@UseGuards(AuthGuard)
export class AcademyController {
  constructor(private readonly academyService: AcademyService) {}

  /** Headline numbers for the academy dashboard. */
  @Get()
  overview(@CurrentUser('id') userId: Uuid) {
    return this.academyService.overview(userId);
  }

  /** This week's intake candidates + remaining extra draws. */
  @Get('offers')
  offers(@CurrentUser('id') userId: Uuid) {
    return this.academyService.offers(userId);
  }

  /** Spend one extra draw (3 per week). */
  @Post('offers/refresh')
  drawOffer(@CurrentUser('id') userId: Uuid) {
    return this.academyService.drawOffer(userId);
  }

  @Post('offers/:id/sign')
  signOffer(
    @CurrentUser('id') userId: Uuid,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.academyService.signOffer(userId, id);
  }

  @Post('offers/:id/decline')
  declineOffer(
    @CurrentUser('id') userId: Uuid,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.academyService.declineOffer(userId, id);
  }

  /** Roster with fogged skills + readiness band + slot marker. */
  @Get('players')
  players(@CurrentUser('id') userId: Uuid) {
    return this.academyService.roster(userId);
  }

  /** One player, including the last eight weeks of training log. */
  @Get('players/:id')
  player(
    @CurrentUser('id') userId: Uuid,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.academyService.playerDetail(userId, id);
  }

  /** Replace the three training slots (order does not matter). */
  @Patch('slots')
  slots(
    @CurrentUser('id') userId: Uuid,
    @Body() body: { playerIds?: number[] },
  ) {
    const ids = body?.playerIds;
    if (!Array.isArray(ids) || ids.some((id) => !Number.isInteger(id))) {
      throw new BadRequestException('playerIds must be an array of integer ids');
    }
    return this.academyService.setSlots(userId, ids);
  }

  /** This week's fixture state: request, incoming invites, last results. */
  @Get('fixtures')
  fixtures(@CurrentUser('id') userId: Uuid) {
    return this.academyService.fixtures(userId);
  }

  /** Book a fixture: join the open pool, or invite a specific club. */
  @Post('fixtures')
  createFixture(
    @CurrentUser('id') userId: Uuid,
    @Body() body: { kind?: string; toTeamId?: string },
  ) {
    if (body?.kind !== 'pool' && body?.kind !== 'invite') {
      throw new BadRequestException("kind must be 'pool' or 'invite'");
    }
    return this.academyService.createRequest(userId, body.kind, body.toTeamId);
  }

  @Post('fixtures/:id/accept')
  accept(
    @CurrentUser('id') userId: Uuid,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.academyService.acceptRequest(userId, id);
  }

  @Post('fixtures/:id/decline')
  decline(
    @CurrentUser('id') userId: Uuid,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.academyService.declineRequest(userId, id);
  }

  @Delete('fixtures/:id')
  cancel(
    @CurrentUser('id') userId: Uuid,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.academyService.cancelRequest(userId, id);
  }

  /** D7: promote straight into the senior squad, no reveal gate. */
  @Post('players/:id/promote')
  promote(
    @CurrentUser('id') userId: Uuid,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.academyService.promote(userId, id);
  }

  /** Spend an observation point: fitness test or video review. */
  @Post('players/:id/observe')
  observe(
    @CurrentUser('id') userId: Uuid,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { kind?: string },
  ) {
    if (body?.kind !== 'physical' && body?.kind !== 'review') {
      throw new BadRequestException("kind must be 'physical' or 'review'");
    }
    return this.academyService.observe(userId, id, body.kind);
  }

  /** Attach a youth coach (one per academy). */
  @Post('coach')
  assignCoach(
    @CurrentUser('id') userId: Uuid,
    @Body() body: { staffId?: string },
  ) {
    if (!body?.staffId) throw new BadRequestException('staffId is required');
    return this.academyService.assignCoach(userId, body.staffId);
  }

  @Delete('coach')
  detachCoach(@CurrentUser('id') userId: Uuid) {
    return this.academyService.detachCoach(userId);
  }

  /** D12: free release — the player becomes a free agent. */
  @Post('players/:id/release')
  release(
    @CurrentUser('id') userId: Uuid,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.academyService.release(userId, id);
  }
}
