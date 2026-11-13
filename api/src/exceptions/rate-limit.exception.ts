import { ErrorCode } from '@/constants/error-code.constant';
import { HttpException, HttpStatus } from '@nestjs/common';

/**
 * RateLimitException — thrown by AppThrottlerGuard when a request exceeds one
 * of the configured windows.
 *
 * It carries `retryAfterSeconds` (the remaining block/window time) so that:
 *   - GlobalExceptionFilter can set the `Retry-After` response header, and
 *   - the JSON body still tells body-only clients (the web app) when to retry.
 */
export class RateLimitException extends HttpException {
  constructor(public readonly retryAfterSeconds: number) {
    const retryAfter = Math.max(1, Math.ceil(retryAfterSeconds || 1));
    super(
      {
        statusCode: HttpStatus.TOO_MANY_REQUESTS,
        errorCode: ErrorCode.R000,
        retryAfterSeconds: retryAfter,
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}
