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

  /** Headline numbers for the academy dashboard. `academy: null` means
   * the club has not founded one yet. */
  @Get()
  overview(@CurrentUser('id') userId: Uuid) {
    return this.academyService.overview(userId);
  }

  /** Found the academy: creates the row and seeds an ordinary eleven. */
  @Post('found')
  found(@CurrentUser('id') userId: Uuid) {
    return this.academyService.found(userId);
  }

  /** Rename the academy (blank name falls back to the club name). */
  @Patch('name')
  rename(
    @CurrentUser('id') userId: Uuid,
    @Body() body: { name?: string },
  ) {
    return this.academyService.rename(userId, body?.name ?? '');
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

  /** Promises made to academy players (open + history). */
  @Get('promises')
  promises(@CurrentUser('id') userId: Uuid) {
    return this.academyService.promises(userId);
  }

  /** Make a promise: N starts this season, or promotion by season end. */
  @Post('players/:id/promise')
  createPromise(
    @CurrentUser('id') userId: Uuid,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { type?: string; target?: number },
  ) {
    if (body?.type !== 'appearances' && body?.type !== 'promotion') {
      throw new BadRequestException("type must be 'appearances' or 'promotion'");
    }
    return this.academyService.createPromise(userId, id, body.type, body.target);
  }

  @Delete('promises/:id')
  cancelPromise(
    @CurrentUser('id') userId: Uuid,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.academyService.cancelPromise(userId, id);
  }

  /** Graduates inducted into the club's hall of fame. */
  @Get('hall-of-fame')
  hallOfFame(@CurrentUser('id') userId: Uuid) {
    return this.academyService.hallOfFame(userId);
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
