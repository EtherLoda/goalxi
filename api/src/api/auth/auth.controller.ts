import { CurrentUser } from '@/decorators/current-user.decorator';
import { ApiAuth, ApiPublic } from '@/decorators/http.decorators';
import { Body, Controller, Get, HttpCode, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { AuthService } from './auth.service';
import { ForgotPasswordReqDto } from './dto/forgot-password.req.dto';
import { ForgotPasswordResDto } from './dto/forgot-password.res.dto';
import { LoginReqDto } from './dto/login.req.dto';
import { LoginResDto } from './dto/login.res.dto';
import { RefreshReqDto } from './dto/refresh.req.dto';
import { RefreshResDto } from './dto/refresh.res.dto';
import { RegisterReqDto } from './dto/register.req.dto';
import { RegisterResDto } from './dto/register.res.dto';
import { ResetPasswordReqDto } from './dto/reset-password.req.dto';
import { VerifyForgotPasswordReqDto } from './dto/verify-forgot-password.req.dto';
import { VerifyForgotPasswordResDto } from './dto/verify-forgot-password.res.dto';
import { JwtPayloadType } from './types/jwt-payload.type';

@ApiTags('auth')
@Controller({
  path: 'auth',
  version: '1',
})
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @ApiPublic({
    type: LoginResDto,
    summary: 'Sign in',
  })
    @Post('email/login')
  @Throttle({ short: { limit: 10, ttl: 60_000, blockDuration: 60_000 } })
  async signIn(@Body() userLogin: LoginReqDto): Promise<LoginResDto> {
    return await this.authService.signIn(userLogin);
  }

  @ApiPublic({
    summary: 'Check whether a username, optional email, or club name is available',
  })
  @Get('check-availability')
  @Throttle({ short: { limit: 20, ttl: 60_000, blockDuration: 60_000 } })
  async checkAvailability(
    @Query('username') username?: string,
    @Query('email') email?: string,
    @Query('teamName') teamName?: string,
  ): Promise<{
    usernameAvailable: boolean;
    emailAvailable: boolean;
    teamNameAvailable: boolean;
  }> {
    return await this.authService.checkAvailability({
      username,
      email,
      teamName,
    });
  }

  @ApiPublic()
  @Post('email/register')
  @Throttle({
    // 5/min stops form spam; the `long` window is repurposed as a daily
    // signup quota (20/24h) so a scripted bot cannot create accounts all day
    // from one IP. Both windows are per tracker (IP until P1 wires the
    // user-scoped tracker).
    short: { limit: 5, ttl: 60_000, blockDuration: 300_000 },
    long: { limit: 20, ttl: 86_400_000, blockDuration: 3_600_000 },
  })
  async register(@Body() dto: RegisterReqDto): Promise<RegisterResDto> {
    return await this.authService.register(dto);
  }

  @ApiAuth({
    summary: 'Logout',
    errorResponses: [400, 401, 403, 500],
  })
  @Post('logout')
  async logout(@CurrentUser() userToken: JwtPayloadType): Promise<void> {
    await this.authService.logout(userToken);
  }

  @ApiPublic({
    type: RefreshResDto,
    summary: 'Refresh token',
  })
    @Post('refresh')
  @Throttle({ short: { limit: 30, ttl: 60_000, blockDuration: 60_000 } })
  async refresh(@Body() dto: RefreshReqDto): Promise<RefreshResDto> {
    return await this.authService.refreshToken(dto);
  }

  @ApiPublic({
    type: ForgotPasswordResDto,
    summary: 'Request a password-reset email',
    errorResponses: [400, 500],
  })
    @Post('forgot-password')
  @Throttle({
    // One email per request: 3 per 10 min per IP keeps the SMTP relay and
    // the mail queue from being weaponised as a spam amplifier.
    short: { limit: 3, ttl: 600_000, blockDuration: 600_000 },
  })
  async forgotPassword(
    @Body() dto: ForgotPasswordReqDto,
  ): Promise<ForgotPasswordResDto> {
    return await this.authService.forgotPassword(dto);
  }

  @ApiPublic({
    type: VerifyForgotPasswordResDto,
    summary: 'Verify a forgot-password token without consuming it',
    errorResponses: [400, 401, 500],
  })
  @Post('verify/forgot-password')
  async verifyForgotPassword(
    @Body() dto: VerifyForgotPasswordReqDto,
  ): Promise<VerifyForgotPasswordResDto> {
    return await this.authService.verifyForgotPassword(dto);
  }

  @ApiPublic({
    summary: 'Commit the new password (consumes the reset token)',
    errorResponses: [400, 401, 500],
  })
  @HttpCode(204)
    @Post('reset-password')
  @Throttle({ short: { limit: 5, ttl: 600_000, blockDuration: 600_000 } })
  async resetPassword(@Body() dto: ResetPasswordReqDto): Promise<void> {
    await this.authService.resetPassword(dto);
  }

  @ApiPublic()
  @Get('verify/email')
  async verifyEmail() {
    return 'verify-email';
  }

  @ApiPublic()
    @Post('verify/email/resend')
  @Throttle({ short: { limit: 3, ttl: 600_000, blockDuration: 600_000 } })
  async resendVerifyEmail() {
    return 'resend-verify-email';
  }
}
