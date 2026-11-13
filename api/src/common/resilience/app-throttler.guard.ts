import { ExecutionContext, Injectable } from '@nestjs/common';
import { ThrottlerGuard, ThrottlerLimitDetail } from '@nestjs/throttler';
import { RateLimitException } from '@/exceptions/rate-limit.exception';

/**
 * App-wide throttler guard.
 *
 * Ordering (see main.ts): ReadinessGuard -> AppThrottlerGuard -> AuthGuard.
 * Rate limiting must run *before* authentication, otherwise a flood of
 * requests with invalid tokens still reaches Redis (session blacklist) and
 * Postgres on every single request.
 *
 * Tracker: the authenticated user id when one is present, otherwise the
 * client IP. Today AuthGuard runs after this guard, so `req.user` is usually
 * unset and requests are tracked per IP; routes that are user-scoped add
 * their own limits once the user-scoped phase (P1) is wired.
 */
@Injectable()
export class AppThrottlerGuard extends ThrottlerGuard {
  protected async shouldSkip(context: ExecutionContext): Promise<boolean> {
    // WebSocket gateways/socket.io handlers are not HTTP requests and would
    // be mis-throttled by an HTTP-shaped tracker. They keep their own
    // connection-level limit (MatchLiveRateLimit + nginx limit_conn).
    if (context.getType<'http' | 'ws' | 'rpc'>() !== 'http') {
      return true;
    }

    // Socket.IO's HTTP long-polling transport is a steady stream of requests
    // per client, not user actions. It has its own limits (the live-match
    // rate limit in the API + nginx `limit_conn`); throttling it here would
    // drop live matches for clients stuck behind a proxy that cannot upgrade
    // to WebSocket.
    const request = context
      .switchToHttp()
      .getRequest<Record<string, any>>();
    if (
      typeof request?.path === 'string' &&
      request.path.startsWith('/socket.io')
    ) {
      return true;
    }

    return super.shouldSkip(context);
  }

  protected async getTracker(req: Record<string, any>): Promise<string> {
    const userId: unknown = req?.user?.id;
    if (typeof userId === 'string' && userId.length > 0) {
      return `user:${userId}`;
    }
    const ip: string =
      req?.ip ?? req?.socket?.remoteAddress ?? req?.connection?.remoteAddress ?? 'unknown';
    return `ip:${ip}`;
  }

  protected async throwThrottlingException(
    context: ExecutionContext,
    detail: ThrottlerLimitDetail,
  ): Promise<void> {
    const retryAfter = Math.max(
      1,
      Math.ceil(detail.timeToBlockExpire || detail.timeToExpire || 1),
    );
    const response = context.switchToHttp().getResponse<Record<string, any>>();
    this.setResponseHeader(response, 'Retry-After', retryAfter);
    throw new RateLimitException(retryAfter);
  }
}
