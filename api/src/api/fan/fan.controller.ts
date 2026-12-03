import { Public } from '@/decorators/public.decorator';
import { Controller, Get, HttpCode, HttpStatus, Param, ParseIntPipe } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { FanService } from './fan.service';

@ApiTags('Fan')
@Controller({
  path: 'teams/:teamId/fans',
  version: '1',
})
export class FanController {
  constructor(private readonly fanService: FanService) {}

  @Public()
  @Get()
  @HttpCode(HttpStatus.OK)
  async getFans(@Param('teamId', ParseIntPipe) teamId: number) {
    return this.fanService.getByTeamId(teamId);
  }
}
