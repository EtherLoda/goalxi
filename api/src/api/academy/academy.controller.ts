import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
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

  /** Public card of any academy, by academy id. Names only, no ability. */
  @Get('public/:academyId')
  publicView(@Param('academyId', ParseIntPipe) academyId: number) {
    return this.academyService.publicView(academyId);
  }

  /** Public card addressed by the parent club; `academy: null` if none. */
  @Get('public/team/:teamId')
  publicViewByTeam(@Param('teamId', ParseIntPipe) teamId: number) {
    return this.academyService.publicViewByTeam(teamId);
  }

  /** Found the academy: creates the row and seeds an ordinary eleven. */
  @Post('found')
  found(
    @CurrentUser('id') userId: Uuid,
    @Body() body: { name?: string },
  ) {
    return this.academyService.found(userId, body?.name);
  }

  /** Close the academy: staff let go, roster removed. Irreversible. */
  @Delete()
  close(@CurrentUser('id') userId: Uuid) {
    return this.academyService.close(userId);
  }

  /** Rename the academy (blank name falls back to the club name). */
  @Patch('name')
  rename(
    @CurrentUser('id') userId: Uuid,
    @Body() body: { name?: string },
  ) {
    return this.academyService.rename(userId, body?.name ?? '');
  }

  /** This week's scouting state: calls left, live candidates, scout. */
  @Get('scouting')
  scouting(@CurrentUser('id') userId: Uuid) {
    return this.academyService.scouting(userId);
  }

  /** Spend one scouting call (1/2/3 per week at Lv1/2/3). */
  @Post('scouting/call')
  callScout(@CurrentUser('id') userId: Uuid) {
    return this.academyService.callScout(userId);
  }

  /** Sign a candidate — closes scouting until next week. */
  @Post('scouting/candidates/:id/sign')
  signCandidate(
    @CurrentUser('id') userId: Uuid,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.academyService.signCandidate(userId, id);
  }

  /** Discard a candidate (the spent call does not come back). */
  @Delete('scouting/candidates/:id')
  discardCandidate(
    @CurrentUser('id') userId: Uuid,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.academyService.discardCandidate(userId, id);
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

  /** Training board: current slots, coach and recent slot history. */
  @Get('training')
  training(@CurrentUser('id') userId: Uuid) {
    return this.academyService.training(userId);
  }

  /** Replace the three training slots and optionally update the training focus together. */
  @Patch('slots')
  slots(
    @CurrentUser('id') userId: Uuid,
    @Body() body: { playerIds?: number[]; trainingFocus?: string },
  ) {
    const ids = body?.playerIds;
    if (!Array.isArray(ids) || ids.some((id) => !Number.isInteger(id))) {
      throw new BadRequestException('playerIds must be an array of integer ids');
    }
    return this.academyService.setSlots(userId, ids, body?.trainingFocus);
  }

  /** Set the academy-wide weekly training focus category. */
  @Patch('training-focus')
  setTrainingFocus(
    @CurrentUser('id') userId: Uuid,
    @Body() body: { trainingFocus?: string },
  ) {
    return this.academyService.setTrainingFocus(userId, body?.trainingFocus);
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
    @Body() body: { kind?: string; toTeamId?: number | string },
  ) {
    if (body?.kind !== 'pool' && body?.kind !== 'invite') {
      throw new BadRequestException("kind must be 'pool' or 'invite'");
    }
    const toTeamId =
      body.toTeamId !== undefined && body.toTeamId !== null && body.toTeamId !== ''
        ? Number(body.toTeamId)
        : undefined;
    if (toTeamId !== undefined && (!Number.isInteger(toTeamId) || toTeamId <= 0)) {
      throw new BadRequestException('toTeamId must be a positive integer');
    }
    return this.academyService.createRequest(userId, body.kind, toTeamId);
  }

  @Post('fixtures/:id/accept')
  accept(
    @CurrentUser('id') userId: Uuid,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.academyService.acceptRequest(userId, id);
  }

  @Post('fixtures/:id/decline')
  decline(
    @CurrentUser('id') userId: Uuid,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.academyService.declineRequest(userId, id);
  }

  @Delete('fixtures/:id')
  cancel(
    @CurrentUser('id') userId: Uuid,
    @Param('id', ParseIntPipe) id: number,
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

  /** Academy payroll: one youth coach, one scout, both Lv1-3. */
  @Get('staff')
  staff(@CurrentUser('id') userId: Uuid) {
    return this.academyService.academyStaff(userId);
  }

  /** Hire or upgrade the youth coach (level 1-3). */
  @Post('coach/hire')
  hireCoach(
    @CurrentUser('id') userId: Uuid,
    @Body() body: { level?: number },
  ) {
    return this.academyService.hireCoach(userId, Number(body?.level));
  }

  /** Fire the youth coach — no buy-out on an academy contract. */
  @Delete('coach')
  fireCoach(@CurrentUser('id') userId: Uuid) {
    return this.academyService.fireCoach(userId);
  }

  /** Hire or upgrade the scout (level 1-3 = calls per week). */
  @Post('scout/hire')
  hireScout(
    @CurrentUser('id') userId: Uuid,
    @Body() body: { level?: number },
  ) {
    return this.academyService.hireScout(userId, Number(body?.level));
  }

  /** Fire the scout; his open candidates are discarded. */
  @Delete('scout')
  fireScout(@CurrentUser('id') userId: Uuid) {
    return this.academyService.fireScout(userId);
  }

  /** Hire or upgrade the analyst (level 1-3 → 2/3/4 observation points). */
  @Post('analyst/hire')
  hireAnalyst(
    @CurrentUser('id') userId: Uuid,
    @Body() body: { level?: number },
  ) {
    return this.academyService.hireAnalyst(userId, Number(body?.level));
  }

  /** Fire the analyst; next week's budget falls back to the base 1 point. */
  @Delete('analyst')
  fireAnalyst(@CurrentUser('id') userId: Uuid) {
    return this.academyService.fireAnalyst(userId);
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
