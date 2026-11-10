import { LoggerService } from '@nestjs/common';
import pino, { type LevelWithSilent } from 'pino';
import { PinoLoggerService } from './pino-logger.service';

/**
 * Build a PinoLoggerService whose underlying pino writer is captured into
 * `lines` so assertions can grep the output. Avoids the pino-roll /
 * pino-pretty transports so tests stay synchronous and dependency-free.
 */
function makeLogger(level: LevelWithSilent = 'trace') {
  const lines: string[] = [];
  const stream = {
    write(s: string) {
      lines.push(s);
      return true;
    },
  };
  const captured = pino({ level, name: 'test' }, stream);
  const svc = new PinoLoggerService({
    level,
    service: 'test',
    isDevelopment: true,
  });
  (svc as unknown as { logger: pino.Logger }).logger = captured;
  return { svc, lines, stream };
}

describe('PinoLoggerService', () => {
  it('implements the NestJS LoggerService surface (excluding info, which is an alias of log)', () => {
    const { svc } = makeLogger();
    const methods: (keyof LoggerService)[] = [
      'log',
      'warn',
      'error',
      'debug',
      'fatal',
      'verbose',
    ];
    for (const m of methods) {
      expect(typeof svc[m]).toBe('function');
    }
    // info() is provided as a pino-specific convenience alias of log().
    expect(typeof (svc as unknown as { info: unknown }).info).toBe('function');
  });

  describe('formatMessage', () => {
    it('emits a string message verbatim', () => {
      const { svc, lines } = makeLogger();
      svc.info('hello world');
      const combined = lines.join('');
      expect(combined).toContain('hello world');
    });

    it('appends string params with a space separator', () => {
      const { svc, lines } = makeLogger();
      svc.info('user signed in', 'user-42', 'email=a@b.c');
      const combined = lines.join('');
      expect(combined).toContain('user signed in user-42 email=a@b.c');
    });

    it('JSON-stringifies object params', () => {
      const { svc, lines } = makeLogger();
      svc.info('tx', { amount: 100, currency: 'USD' });
      // Pino emits a JSON line. Both the message and the params land in
      // the same line, so just assert the keys appear.
      const combined = lines.join('');
      expect(combined).toContain('amount');
      expect(combined).toContain('100');
      expect(combined).toContain('currency');
      expect(combined).toContain('USD');
    });

    it('emits a JSON object when the message itself is an object', () => {
      const { svc, lines } = makeLogger();
      svc.info({ event: 'signin', userId: 'u-1' });
      const combined = lines.join('');
      expect(combined).toContain('event');
      expect(combined).toContain('signin');
      expect(combined).toContain('userId');
      expect(combined).toContain('u-1');
    });
  });

  describe('level mapping', () => {
    it.each([
      ['log', 'info'],
      ['warn', 'warn'],
      ['error', 'error'],
      ['debug', 'debug'],
      ['fatal', 'fatal'],
      ['verbose', 'trace'], // verbose maps to pino.trace
    ] as const)('%s() emits at pino level %s', (method, level) => {
      const { svc, lines } = makeLogger('trace');
      (svc[method] as (m: string) => void)(`level-test-${method}`);
      const combined = lines.join('');
      expect(combined).toContain(`"level":${level === 'trace' ? '10' : level === 'debug' ? '20' : level === 'info' ? '30' : level === 'warn' ? '40' : level === 'error' ? '50' : '60'}`);
    });
  });

  describe('child()', () => {
    it('returns a new PinoLoggerService instance', () => {
      const { svc } = makeLogger();
      const child = svc.child({ traceId: 'req-abc' });
      expect(child).toBeInstanceOf(PinoLoggerService);
      expect(child).not.toBe(svc);
    });

    it('binds traceId to every subsequent log line', () => {
      const parentLines: string[] = [];
      const parentStream = {
        write: (s: string) => {
          parentLines.push(s);
          return true;
        },
      };
      const parent = pino({ level: 'trace', name: 'test' }, parentStream);
      const svc = new PinoLoggerService({
        level: 'trace',
        service: 'test',
        isDevelopment: true,
      });
      (svc as unknown as { logger: pino.Logger }).logger = parent;

      const child = svc.child({ traceId: 'req-abc123' });
      // The child shares the parent's underlying stream (parentStream) but
      // with the traceId binding.
      child.info('hello child');

      const combined = parentLines.join('');
      expect(combined).toContain('traceId');
      expect(combined).toContain('req-abc123');
      expect(combined).toContain('hello child');
    });
  });

  describe('err field (error/warn/fatal)', () => {
    it('error(message, Error) emits a structured err field with type/message/stack', () => {
      const { svc, lines } = makeLogger();
      const e = new Error('boom');
      svc.error('failed', e);
      const combined = lines.join('');
      expect(combined).toContain('"err"');
      expect(combined).toContain('"type":"Error"');
      expect(combined).toContain('"message":"boom"');
      expect(combined).toContain('"stack"');
      expect(combined).toContain('failed');
    });

    it('error(message, stackString) emits err.stack without duplicating the stack into msg', () => {
      const { svc, lines } = makeLogger();
      svc.error('failed', 'Error: boom\n    at /x.ts:1:1');
      const combined = lines.join('');
      expect(combined).toContain('"err"');
      expect(combined).toContain('Error: boom');
      // The stack text shouldn't ALSO appear inside the human msg
      // (avoids the same info being printed twice in OpenObserve).
      // We check by counting: the stack line begins with "at " and should
      // appear exactly once.
      const matches = combined.match(/at \/x\.ts:1:1/g) ?? [];
      expect(matches.length).toBe(1);
    });

    it('error(message) without an error arg keeps the legacy formatMessage behaviour', () => {
      const { svc, lines } = makeLogger();
      svc.error('plain failure');
      const combined = lines.join('');
      expect(combined).toContain('plain failure');
      expect(combined).not.toContain('"err"');
    });

    it('warn and fatal accept the same err conventions', () => {
      const { svc, lines } = makeLogger();
      const e = new Error('warn-boom');
      svc.warn('w', e);
      svc.fatal('f', 'FatalError: kaboom');
      const combined = lines.join('');
      expect(combined).toContain('"level":40'); // warn
      expect(combined).toContain('"level":60'); // fatal
      expect(combined).toContain('warn-boom');
      expect(combined).toContain('kaboom');
    });
  });

  /**
   * Both modes log to stdout — the container runtime owns rotation, so the
   * logger must never open a file. We assert on the transport config pino
   * receives instead of spinning up worker threads (pino 9's transport
   * factory resolves `pino-pretty` from the caller stack, which jest's
   * worker can't see).
   */
  describe('stdout-only transport', () => {
    let transportSpy: jest.SpyInstance;

    beforeEach(() => {
      transportSpy = jest
        .spyOn(pino, 'transport')
        .mockReturnValue({} as unknown as ReturnType<typeof pino.transport>);
    });

    afterEach(() => {
      transportSpy.mockRestore();
    });

    it('dev mode pipes through pino-pretty and nothing else', () => {
      new PinoLoggerService({
        level: 'info',
        service: 'api',
        isDevelopment: true,
      });

      expect(transportSpy).toHaveBeenCalledTimes(1);
      const arg = transportSpy.mock.calls[0][0] as {
        target?: string;
        targets?: unknown[];
        level?: string;
      };
      expect(arg.target).toBe('pino-pretty');
      expect(arg.targets).toBeUndefined();
      expect(arg.level).toBe('info');
    });

    it('prod mode installs no transport at all (pino writes NDJSON to fd 1)', () => {
      new PinoLoggerService({
        level: 'info',
        service: 'api',
        isDevelopment: false,
      });

      expect(transportSpy).not.toHaveBeenCalled();
    });
  });
});
