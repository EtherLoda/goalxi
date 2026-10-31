import { isAtBottom } from './scroll-follow';

describe('isAtBottom', () => {
  it('treats an exactly-bottomed list as following', () => {
    expect(isAtBottom({ scrollTop: 400, scrollHeight: 900, clientHeight: 500 })).toBe(true);
  });

  it('allows a small slack for rounding and freshly appended rows', () => {
    // 900 - 500 = 400 is the exact bottom; anything within 24px of it follows.
    expect(isAtBottom({ scrollTop: 380, scrollHeight: 900, clientHeight: 500 })).toBe(true);
    expect(isAtBottom({ scrollTop: 376, scrollHeight: 900, clientHeight: 500 })).toBe(true);
    expect(isAtBottom({ scrollTop: 375, scrollHeight: 900, clientHeight: 500 })).toBe(false);
  });

  it('stops following once the reader scrolls up', () => {
    expect(isAtBottom({ scrollTop: 120, scrollHeight: 900, clientHeight: 500 })).toBe(false);
  });

  it('treats a list shorter than its box as bottomed', () => {
    expect(isAtBottom({ scrollTop: 0, scrollHeight: 200, clientHeight: 500 })).toBe(true);
  });

  it('honours a caller-supplied slack', () => {
    expect(isAtBottom({ scrollTop: 399, scrollHeight: 900, clientHeight: 500 }, 0)).toBe(false);
    expect(isAtBottom({ scrollTop: 400, scrollHeight: 900, clientHeight: 500 }, 0)).toBe(true);
  });
});
