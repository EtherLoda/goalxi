import { CurrentUser } from '@/decorators/current-user.decorator';
import { Roles } from '@/decorators/roles.decorator';
import { AuthGuard } from '@/guards/auth.guard';
import { RolesGuard } from '@/guards/roles.guard';
import { UserRole, Uuid } from '@goalxi/database';
import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { SendSystemMailResponseDto } from './dto/mail.res.dto';
import { SendSystemMailReqDto } from './dto/send-system-mail.req.dto';
import { MailSystemService } from './mail-system.service';

@ApiTags('Mail Admin')
@ApiBearerAuth()
@Controller({ path: 'mail/admin', version: '1' })
@UseGuards(AuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class MailAdminController {
  constructor(private readonly systemService: MailSystemService) {}

  @Post('system')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Send a system notice to a batch of users' })
  async sendSystem(
    @CurrentUser('id') adminId: Uuid,
    @Body() dto: SendSystemMailReqDto,
  ): Promise<SendSystemMailResponseDto> {
    return this.systemService.send(adminId, dto);
  }
}
