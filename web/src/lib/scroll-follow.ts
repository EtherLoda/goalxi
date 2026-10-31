/**
 * Scroll-follow rule for append-only lists (the live highlights rail).
 *
 * While a match runs, new moments are appended below the fold. If the reader
 * is sitting at the bottom of the list, "follow the newest row" is what they
 * expect; if they have scrolled up to re-read an earlier minute, yanking them
 * back down would lose their place. The two behaviours are separated by a
 * single predicate so the intent is testable without a browser.
 */

export interface ScrollMetrics {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
}

/**
 * `slack` absorbs sub-pixel layout rounding and the extra row that may have
 * been appended since the last scroll event — without it a reader parked
 * *almost* at the bottom would silently stop following.
 */
export function isAtBottom(metrics: ScrollMetrics, slack = 24): boolean {
  const distance = metrics.scrollHeight - metrics.scrollTop - metrics.clientHeight;
  return distance <= slack;
}
