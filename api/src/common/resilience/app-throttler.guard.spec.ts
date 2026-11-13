import { ExecutionContext } from '@nestjs/common';
import { RateLimitException } from '@/exceptions/rate-limit.exception';
import { AppThrottlerGuard } from './app-throttler.guard';

function makeContext(
  type: 'http' | 'ws',
  request: Record<string, any> = {},
  response: Record<string, any> = { setHeader: jest.fn() },
): ExecutionContext {
  return {
    getType: () => type,
    switchToHttp: () => ({
      getRequest: () => request,
      getResponse: () => response,
    }),
  } as unknown as ExecutionContext;
}

describe('AppThrottlerGuard', () => {
  // The base class only reads these in `onModuleInit`/request handling, none
  // of which the tests below reach.
  const guard = new AppThrottlerGuard(
    { throttlers: [] } as any,
    { increment: jest.fn() } as any,
    { getAllAndOverride: jest.fn() } as any,
  );
  const shouldSkip = (context: ExecutionContext) =>
    (guard as any).shouldSkip(context);
  const getTracker = (request: Record<string, any>) =>
    (guard as any).getTracker(request);

  it('skips non-HTTP contexts (socket.io gateways)', async () => {
    await expect(shouldSkip(makeContext('ws'))).resolves.toBe(true);
  });

  it('skips the socket.io long-polling transport', async () => {
    await expect(
      shouldSkip(makeContext('http', { path: '/socket.io/?EIO=4' })),
    ).resolves.toBe(true);
  });

  it('does not skip regular API routes', async () => {
    await expect(
      shouldSkip(makeContext('http', { path: '/api/v1/auth/email/login' })),
    ).resolves.toBe(false);
  });

  it('tracks an authenticated caller by user id', async () => {
    await expect(getTracker({ user: { id: 'u1' }, ip: '1.2.3.4' })).resolves.toBe(
      'user:u1',
    );
  });

  it('falls back to the client IP', async () => {
    await expect(getTracker({ ip: '1.2.3.4' })).resolves.toBe('ip:1.2.3.4');
  });

  it('answers a throttled request with 429 + Retry-After', async () => {
    const response = { setHeader: jest.fn() };
    const detail = {
      totalHits: 11,
      timeToExpire: 42,
      isBlocked: true,
      timeToBlockExpire: 7,
      limit: 10,
      ttl: 60_000,
      key: 'k',
      tracker: 'ip:1.2.3.4',
      throttlerName: 'short',
    };

    await expect(
      (guard as any).throwThrottlingException(
        makeContext('http', {}, response),
        detail,
      ),
    ).rejects.toBeInstanceOf(RateLimitException);

    expect(response.setHeader).toHaveBeenCalledWith('Retry-After', 7);
  });
});
