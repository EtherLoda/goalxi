/**
 * Retention policy for every BullMQ queue in the monorepo.
 *
 * BullMQ keeps a finished job in Redis until something removes it, and
 * `removeOnComplete` is not set by default. A single round of the world
 * enqueues ~680 simulation jobs plus a completion job per match, so an
 * unbounded `completed` set grows forever: the dev box had ~60k keys /
 * 228 MB of Redis before this constant existed.
 *
 * - completed jobs only matter for a short debugging window, so an hour
 *   (capped at 2000 entries for bursty queues) is plenty;
 * - failed jobs are the ones worth keeping, so they live for a day.
 *
 * Applied as `defaultJobOptions` on every `BullModule.registerQueue`, which
 * means producers and workers agree without every `queue.add` repeating it.
 * Per-job options still win when a caller passes them (email queue does).
 */
export const DEFAULT_JOB_OPTIONS = {
  removeOnComplete: { age: 3600, count: 2000 },
  removeOnFail: { age: 86400 },
} as const;
