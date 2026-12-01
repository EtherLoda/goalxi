import ora, { type Ora } from 'ora';
import { InitProgressReporter } from './init.types';

/** Render a fixed-width Unicode progress bar, e.g. `[████████░░░░░░░░░░░░] 40%`. */
export function renderProgressBar(
  current: number,
  total: number,
  width = 20,
): string {
  const safeTotal = Math.max(1, total);
  const ratio = Math.min(1, Math.max(0, current / safeTotal));
  const filled = Math.round(ratio * width);
  const empty = Math.max(0, width - filled);
  const pct = Math.round(ratio * 100);
  return `[${'█'.repeat(filled)}${'░'.repeat(empty)}] ${String(pct).padStart(3, ' ')}%`;
}

/** Human-readable elapsed / ETA duration (`120ms`, `4.2s`, `1m 18s`). */
export function formatDuration(ms: number): string {
  const clamped = Math.max(0, Math.round(ms));
  if (clamped < 1000) {
    return `${clamped}ms`;
  }
  const totalSec = clamped / 1000;
  if (totalSec < 60) {
    return `${totalSec.toFixed(1)}s`;
  }
  const mins = Math.floor(totalSec / 60);
  const secs = Math.round(totalSec % 60);
  return `${mins}m ${String(secs).padStart(2, '0')}s`;
}

/** Estimate remaining milliseconds based on linear throughput so far. */
export function estimateEtaMs(
  current: number,
  total: number,
  elapsedMs: number,
): number | null {
  if (current <= 0 || total <= 0 || current >= total || elapsedMs < 500) {
    return null;
  }
  const rate = current / elapsedMs;
  if (rate <= 0) return null;
  return (total - current) / rate;
}

export interface OraInitReporter extends InitProgressReporter {
  /** Finish any dangling spinner cleanly (e.g. on uncaught error). */
  stopIfSpinning(): void;
}

/**
 * `ora`-powered terminal reporter for `scripts/init.ts`.
 *
 * - Each init phase gets its own spinner that resolves to a green checkmark
 *   with elapsed time (`✓ ... (3.2s)`).
 * - Long-running loops (team + squad creation) render a live progress bar,
 *   team/player counts, ETA, and current item inside the active spinner.
 */
export function createOraInitReporter(): OraInitReporter {
  let activeSpinner: Ora | null = null;
  let stepStartedAt = 0;

  return {
    stepStart(_id: string, label: string) {
      if (activeSpinner?.isSpinning) {
        activeSpinner.stop();
      }
      stepStartedAt = Date.now();
      activeSpinner = ora({
        text: label,
        color: 'cyan',
      }).start();
    },

    stepProgress(
      id: string,
      current: number,
      total: number,
      detail?: string,
    ) {
      if (!activeSpinner) return;
      const bar = renderProgressBar(current, total, 20);
      const elapsed = Date.now() - stepStartedAt;
      const eta = estimateEtaMs(current, total, elapsed);
      const etaStr = eta !== null ? ` · 预计剩余 ${formatDuration(eta)}` : '';

      if (id === 'teams') {
        const players = current * 16;
        const suffix = detail ? ` · ${detail}` : '';
        activeSpinner.text =
          `创建球队与球员 ${bar} (${current}/${total} 队 · ${players.toLocaleString()} 名球员${etaStr})${suffix}`;
      } else {
        const suffix = detail ? ` · ${detail}` : '';
        activeSpinner.text = `${bar} (${current}/${total}${etaStr})${suffix}`;
      }
    },

    stepText(_id: string, text: string) {
      if (activeSpinner) {
        activeSpinner.text = text;
      }
    },

    stepSucceed(_id: string, label: string) {
      const elapsed = formatDuration(Date.now() - stepStartedAt);
      const finalText = `${label} (${elapsed})`;
      if (activeSpinner) {
        activeSpinner.succeed(finalText);
        activeSpinner = null;
      } else {
        ora().succeed(finalText);
      }
    },

    stepFail(_id: string, label: string) {
      const elapsed = formatDuration(Date.now() - stepStartedAt);
      const finalText = `${label} (${elapsed})`;
      if (activeSpinner) {
        activeSpinner.fail(finalText);
        activeSpinner = null;
      } else {
        ora().fail(finalText);
      }
    },

    stopIfSpinning() {
      if (activeSpinner?.isSpinning) {
        activeSpinner.stop();
      }
      activeSpinner = null;
    },
  };
}
