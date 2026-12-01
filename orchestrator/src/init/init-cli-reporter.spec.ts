import {
  estimateEtaMs,
  formatDuration,
  renderProgressBar,
} from './init-cli-reporter';

describe('init-cli-reporter helpers', () => {
  describe('renderProgressBar', () => {
    it('renders 0%, 50%, and 100% progress bars accurately', () => {
      expect(renderProgressBar(0, 100, 10)).toBe('[░░░░░░░░░░]   0%');
      expect(renderProgressBar(50, 100, 10)).toBe('[█████░░░░░]  50%');
      expect(renderProgressBar(100, 100, 10)).toBe('[██████████] 100%');
    });

    it('clamps out-of-range values gracefully', () => {
      expect(renderProgressBar(-5, 10, 10)).toBe('[░░░░░░░░░░]   0%');
      expect(renderProgressBar(20, 10, 10)).toBe('[██████████] 100%');
    });
  });

  describe('formatDuration', () => {
    it('formats ms, seconds, and minutes cleanly', () => {
      expect(formatDuration(245)).toBe('245ms');
      expect(formatDuration(4250)).toBe('4.3s');
      expect(formatDuration(78000)).toBe('1m 18s');
    });
  });

  describe('estimateEtaMs', () => {
    it('estimates linear remaining time when enough progress has elapsed', () => {
      // 25% done in 10s → 30s remaining
      expect(estimateEtaMs(250, 1000, 10_000)).toBe(30_000);
    });

    it('returns null when completed, at 0, or too early', () => {
      expect(estimateEtaMs(0, 100, 2000)).toBeNull();
      expect(estimateEtaMs(100, 100, 2000)).toBeNull();
      expect(estimateEtaMs(1, 100, 200)).toBeNull();
    });
  });
});
