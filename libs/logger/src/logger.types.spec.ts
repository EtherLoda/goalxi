import { PinoLoggerOptions } from './logger.types';

/**
 * Compile-time only test — ensures LoggerModuleOptions still exposes the
 * surface callers depend on (level / service / isDevelopment). Logs go to
 * stdout only, so there is deliberately no file knob any more.
 */
describe('LoggerModuleOptions', () => {
  it('has the documented shape', () => {
    const opts: PinoLoggerOptions = {
      level: 'info',
      service: 'api',
      isDevelopment: false,
    };
    expect(opts.level).toBe('info');
    expect(opts.service).toBe('api');
    expect(opts.isDevelopment).toBe(false);
  });
});