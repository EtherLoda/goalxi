import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';
import { GAME_SETTINGS } from '@goalxi/database';
import { SCHEDULED_TICKS } from '../scheduler/scheduled-ticks.constants';
import { SCHEDULED_TICK_IDS_HANDLED } from './scheduled-ticks.processor';

const PROCESSORS_DIR = join(__dirname, '..', 'processors');

/**
 * Every `@Processor('<queue>')` class in settlement must be registered as a
 * provider in some `@Module` — otherwise it never becomes a live BullMQ
 * worker.
 *
 * ## Why this test exists
 *
 * `ConditionProcessor` was decorated `@Processor('condition-settlement')`,
 * had a passing spec, and its queue was registered — but the class was in
 * NO module's `providers` array. It was therefore dead code: a job was
 * enqueued every Thursday and sat in Redis `wait` forever.
 *
 * The blast radius was invisible from unit tests because
 * `condition.processor.spec.ts` builds its own `TestingModule`, so the
 * app-level wiring was never exercised. Two real consequences:
 *
 *   - `player.form` never converged. Not cosmetic — the simulator reads
 *     it in five places (`engine/src/engine/classes/Team.ts`,
 *     `match.engine.ts`), so every player's form was frozen at its seeded
 *     value.
 *   - `player.matchMinutes` was never reset, so it grew without bound
 *     (incremented per match in `match-completion.service.ts`).
 *
 * A missing provider is invisible at compile time and to any spec that
 * doesn't boot `AppModule`. This test closes that gap.
 */
describe('settlement processor registration (wiring tripwire)', () => {
  const moduleFiles = collectFiles(join(__dirname, '..'), '.module.ts');

  it('found the module files to scan (sanity check on the glob)', () => {
    expect(moduleFiles.length).toBeGreaterThan(5);
  });

  it('every @Processor class is registered in some module providers array', () => {
    const processorClasses = findProcessorClasses(PROCESSORS_DIR);
    expect(processorClasses.length).toBeGreaterThan(0);

    const moduleSources = moduleFiles.map((f) =>
      stripComments(readFileSync(f, 'utf8')),
    );

    const unregistered = processorClasses.filter(
      ({ className }) =>
        !moduleSources.some((src) =>
          new RegExp(`providers:\\s*\\[[^\\]]*\\b${className}\\b`, 's').test(
            src,
          ),
        ),
    );

    expect(
      unregistered.map((u) => `${u.className} (queue: ${u.queue})`),
    ).toEqual([]);
  });

  it('no two processors declare the same queue (BullMQ workers compete, not broadcast)', () => {
    // Two `@Processor` decorators on one queue means each job is handled
    // by exactly ONE of them. The `match-completion` collision between
    // orchestrator's `CupProgressProcessor` and the API's
    // `MatchCompletionProcessor` meant roughly half of all matches were
    // either bracket-advanced-without-settlement or
    // settled-without-bracket-advance. Cup progression now lives on its
    // own `cup-progress` queue.
    //
    // Cross-service consumers (the API owns `match-completion`) are out
    // of scope for this file-level scan; the ones we can see are here.
    const processors = findProcessorClasses(PROCESSORS_DIR);

    const byQueue = new Map<string, string[]>();
    for (const { className, queue } of processors) {
      const list = byQueue.get(queue) ?? [];
      list.push(className);
      byQueue.set(queue, list);
    }

    const collisions = [...byQueue.entries()]
      .filter(([, classes]) => classes.length > 1)
      .map(([queue, classes]) => `${queue}: ${classes.join(', ')}`);

    expect(collisions).toEqual([]);
  });
});

describe('orchestrator cron timezone (wiring tripwire)', () => {
  const schedulerFiles = collectFiles(
    join(__dirname, '..', 'scheduler'),
    '.service.ts',
  );

  it('found the scheduler services to scan (sanity check on the glob)', () => {
    expect(schedulerFiles.length).toBeGreaterThan(5);
  });

  it('every @Cron pins timeZone to GAME_SETTINGS.CRON_TIME_ZONE', () => {
    // `@nestjs/schedule` passes decorator options straight to
    // `CronJob.from`, which defaults to the SERVER's local timezone.
    // Every cron here is written and commented as UTC, and the whole
    // season/week grid (`currentSeasonWeek`) is anchored on a UTC-Monday
    // boundary — so on a non-UTC host the weekly triggers drift by up to
    // a day and can fire on the wrong weekday. It worked only because
    // `orchestrator/Dockerfile` uses node:20-alpine (UTC) and compose sets
    // no TZ, which is an undocumented load-bearing assumption.
    const offenders: string[] = [];

    for (const file of schedulerFiles) {
      const src = stripComments(readFileSync(file, 'utf8'));
      const re = /@Cron\(\s*['"`][^'"`]+['"`]\s*(\)|,)/g;
      let m: RegExpExecArray | null;
      while ((m = re.exec(src)) !== null) {
        const rest = src.slice(m.index + m[0].length - 1);
        if (
          !/^\s*,\s*\{[^}]*timeZone:\s*GAME_SETTINGS\.CRON_TIME_ZONE/.test(rest)
        ) {
          offenders.push(`${file}: ${m[0].replace(/\s+/g, ' ')}`);
        }
      }
    }

    expect(offenders).toEqual([]);
  });

  it('found at least one @Cron to scan', () => {
    const total = schedulerFiles.reduce(
      (n, f) =>
        n +
        (stripComments(readFileSync(f, 'utf8')).match(/@Cron\(/g) ?? []).length,
      0,
    );
    expect(total).toBeGreaterThanOrEqual(5);
  });
});

/**
 * Cron mutual exclusion.
 *
 * ## Why this test exists
 *
 * Until Phase 0 the api process imported orchestrator's compiled
 * `SchedulerModule` and booted these handlers too, so every settlement
 * cron fired twice in two processes. Nothing stopped the second run, and
 * the handlers with multi-step unwrapped writes had no database guard:
 *
 *   - `settlement.season.start` `checkAndProcessSeasonStart` — 5 ordered
 *     steps; its own comment notes a mid-sequence failure re-runs
 *     promotions and UN-SWAPs every pair on the next tick
 *   - `promotion-relegation` `processAllTiers` — 5+ unwrapped writes,
 *     `swapTeamLeague` is not commutative
 *   - `league-standing` `initNewSeasonStandings` — per-row saves
 *
 * Phase 0 removed the second owner. `@CronLocked` (backed by a Redis
 * `SET NX PX` with a token-checked release) closes the general case:
 * two orchestrator replicas, a restart mid-tick, or a slow tick
 * overlapping the next.
 *
 * This tripwire exists because the lock is invisible to unit tests —
 * every scheduler spec injects a pass-through runner, so a cron that
 * silently lost its `@CronLocked` would still pass all of them.
 */
describe('orchestrator cron locking (wiring tripwire)', () => {
  const schedulerFiles = collectFiles(
    join(__dirname, '..', 'scheduler'),
    '.service.ts',
  );

  it('every @Cron handler is wrapped by @CronLocked', () => {
    const offenders: string[] = [];

    for (const file of schedulerFiles) {
      const src = stripComments(readFileSync(file, 'utf8'));
      const lines = src.split('\n');
      lines.forEach((line, i) => {
        if (!/^\s*@Cron\(/.test(line)) return;
        // Decorators apply bottom-up, so `@CronLocked` MUST be the line
        // directly below `@Cron`. If it is above, `@Cron` attaches its
        // metadata to the INNER method, Nest schedules the unguarded
        // original, and the lock is decorative.
        const next = lines[i + 1] ?? '';
        if (!/@CronLocked\(/.test(next)) {
          offenders.push(
            `${relative(file)}:${i + 1} — @Cron without @CronLocked directly below it`,
          );
        }
      });
    }

    expect(offenders).toEqual([]);
  });

  it('found the @Cron handlers to scan (sanity check on the scan)', () => {
    let count = 0;
    for (const file of schedulerFiles) {
      const src = stripComments(readFileSync(file, 'utf8'));
      count += (src.match(/^\s*@Cron\(/gm) ?? []).length;
    }
    expect(count).toBeGreaterThanOrEqual(5);
  });

  it('no two crons share BOTH a cron expression and a lock name', () => {
    // A tick is dropped when, at the same instant, two handlers ask for
    // a lock one of them already holds — `CronLockService.run` returns
    // `{ executed: false }` and only logs. Sharing a lock with a
    // DIFFERENT schedule is harmless; the conjunction is the hazard.
    //
    // ## Why the previous version was not enough
    //
    // It asserted "no two crons share a lock name" and carried an
    // `INTENTIONAL_SHARED` allowlist — which muted the guard for
    // exactly the lock that needed watching. `settlement.season-transition`
    // was on that list, and two of its three crons both fire at
    // `0 0 * * 1`: on any given Monday one ran and the other was
    // silently dropped. Harmless in practice, because the loser's own
    // week-gate would have returned early — which is what made it a
    // trap rather than a bug. Nothing in the logs distinguished
    // "skipped by lock" from "returned on gate", and a real tick lost
    // that way would have deferred a season transition by a week.
    //
    // Asserting the conjunction removes the need for an allowlist at
    // all: the three season-transition steps run on different schedules
    // (Mon / Mon / Tue) and, since the lock split, different locks, so
    // they pass on the merits rather than by exemption.
    const sites = collectCronSites();

    const byScheduleAndLock = new Map<string, string[]>();
    for (const site of sites) {
      const key = `${site.cron}|${site.lock}`;
      const list = byScheduleAndLock.get(key) ?? [];
      list.push(`${relative(site.file)} (${site.handler})`);
      byScheduleAndLock.set(key, list);
    }

    const collisions = [...byScheduleAndLock.entries()]
      .filter(([, handlers]) => handlers.length > 1)
      .map(
        ([key, handlers]) =>
          `${key} claimed by ${handlers.length} crons: ${handlers.join(', ')}`,
      );

    expect(collisions).toEqual([]);
  });

  it('no two crons share a lock name at all (mutual-exclusion hygiene)', () => {
    // Stricter than the conjunction check above, and deliberately so: a
    // shared lock name is a latent hazard even when the schedules
    // differ today, because moving a cron onto an occupied slot later
    // silently starts dropping ticks. `settlement.match.preprocess` /
    // `.start` / `.complete` are the precedent — three crons on
    // `0 * * * * *`, three distinct locks.
    const sites = collectCronSites();

    const byLock = new Map<string, string[]>();
    for (const site of sites) {
      const list = byLock.get(site.lock) ?? [];
      list.push(`${relative(site.file)} (${site.handler} @ ${site.cron})`);
      byLock.set(site.lock, list);
    }

    const collisions = [...byLock.entries()]
      .filter(([, handlers]) => handlers.length > 1)
      .map(
        ([lock, handlers]) =>
          `${lock} taken by ${handlers.length} crons: ${handlers.join(', ')}`,
      );

    expect(collisions).toEqual([]);
  });

  it('every @CronLocked declares a positive ttlMs', () => {
    // A TTL of 0 or a negative value makes `SET ... PX 0` expire
    // immediately, so the lock would never actually exclude anyone.
    const offenders: string[] = [];
    const re =
      /@CronLocked\(\s*['"`]([^'"`]+)['"`]\s*,\s*\{\s*ttlMs:\s*([^}]+?)\s*\}\s*\)/g;

    for (const file of schedulerFiles) {
      const src = stripComments(readFileSync(file, 'utf8'));
      let m: RegExpExecArray | null;
      while ((m = re.exec(src)) !== null) {
        const [, name, expr] = m;
        // Every declaration is a `<n> * 60_000`-style literal; assert it
        // is a multiplication rather than a bare number so nobody writes
        // `ttlMs: 60` and silently gets a 60 ms lock.
        if (!/^\d+\s*\*\s*[\d_]+\s*$/.test(expr.trim())) {
          offenders.push(`${relative(file)} — ${name}: ttlMs: ${expr.trim()}`);
        }
      }
    }

    expect(offenders).toEqual([]);
  });
});

describe('orchestrator BullMQ job schedulers (wiring tripwire)', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { defaultRepeatStrategy } = require('bullmq/dist/cjs/classes/job-scheduler');

  it('registers all 15 low-frequency ticks with unique ids', () => {
    expect(SCHEDULED_TICKS).toHaveLength(15);
    const ids = SCHEDULED_TICKS.map((t) => t.id);
    expect(new Set(ids).size).toBe(15);
  });

  it('pins every BullMQ scheduler timezone to GAME_SETTINGS.CRON_TIME_ZONE and has valid cron patterns', () => {
    const anchorMs = Date.UTC(2026, 10, 28, 12, 0, 0);
    for (const def of SCHEDULED_TICKS) {
      expect(def.tz).toBe(GAME_SETTINGS.CRON_TIME_ZONE);
      expect(def.attempts).toBeGreaterThanOrEqual(1);
      const next = defaultRepeatStrategy(anchorMs, {
        pattern: def.pattern,
        tz: def.tz,
      });
      expect(typeof next).toBe('number');
      expect(Number.isFinite(next)).toBe(true);
      expect(next).toBeGreaterThan(anchorMs);
    }
  });

  it('handles every registered tick in ScheduledTicksProcessor', () => {
    const registered = new Set(SCHEDULED_TICKS.map((t) => t.id));
    const handled = new Set(SCHEDULED_TICK_IDS_HANDLED);
    expect([...registered].sort()).toEqual([...handled].sort());

    const processorSrc = stripComments(
      readFileSync(join(PROCESSORS_DIR, 'scheduled-ticks.processor.ts'), 'utf8'),
    );
    for (const id of registered) {
      expect(processorSrc).toContain(`'${id}'`);
    }
  });
});

/**
 * Every `@Cron` handler, paired with the `@CronLocked` directly below it.
 *
 * Pairing has to be positional: a file can declare several crons, and
 * the lock name is the first argument of the decorator rather than
 * something keyed by handler. Comments are stripped first, since several
 * handlers carry a trailing `// 每周一 00:00` on the `@Cron` line and a
 * doc comment naming the lock name.
 *
 * Scanning source text rather than reflecting over the Nest DI container
 * is deliberate — the container would need a booted `AppModule` with
 * Redis and a live database, which is exactly the wiring this tripwire
 * exists to check without booting.
 */
function collectCronSites(): {
  file: string;
  cron: string;
  lock: string;
  handler: string;
}[] {
  const out: {
    file: string;
    cron: string;
    lock: string;
    handler: string;
  }[] = [];

  const schedulerFiles = collectFiles(
    join(__dirname, '..', 'scheduler'),
    '.service.ts',
  );
  for (const file of schedulerFiles) {
    const src = stripComments(readFileSync(file, 'utf8'));
    const lines = src.split('\n');
    lines.forEach((line, i) => {
      const cron = line.match(/^\s*@Cron\(\s*['"`]([^'"`]+)['"`]/);
      if (!cron) return;

      // The existing "every @Cron is wrapped" test already asserts this
      // adjacency; bail rather than throw so a missing lock surfaces as
      // that test's failure instead of an exception here.
      const lockLine = lines[i + 1] ?? '';
      const lock = lockLine.match(/@CronLocked\(\s*['"`]([^'"`]+)['"`]/);
      if (!lock) return;

      // Handler name is the next non-empty, non-decorator line.
      const handler =
        lines.slice(i + 2).find((l) => l.trim() && !l.trim().startsWith('@')) ??
        '<unknown>';

      out.push({
        file,
        cron: cron[1],
        lock: lock[1],
        handler: handler
          .trim()
          .replace(/^(async\s+)?/, '')
          .replace(/\(.*$/, ''),
      });
    });
  }

  return out;
}

function collectFiles(dir: string, suffix: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry === 'dist') continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      out.push(...collectFiles(full, suffix));
    } else if (full.endsWith(suffix)) {
      out.push(full);
    }
  }
  return out;
}

/**
 * Find `@Processor('queue')` decorators and the class name they sit on.
 * Crude but sufficient: the codebase uses one decorator per class and a
 * consistent `export class X ... extends WorkerHost` shape.
 */
function findProcessorClasses(dir: string): {
  className: string;
  queue: string;
  file: string;
}[] {
  const out: { className: string; queue: string; file: string }[] = [];

  for (const file of collectFiles(dir, '.processor.ts')) {
    const src = stripComments(readFileSync(file, 'utf8'));
    const re = /@Processor\(\s*['"`]([^'"`]+)['"`]/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(src)) !== null) {
      const queue = m[1];
      // Find the first `export class <Name>` after the decorator.
      const tail = src.slice(m.index);
      const cls = tail.match(/export\s+class\s+(\w+)/);
      if (cls) {
        out.push({ className: cls[1], queue, file });
      }
    }
  }

  return out;
}

/**
 * Drop block and line comments so a `@Processor('...')` mentioned in a
 * doc comment isn't mistaken for a real decorator. Naive (no string
 * awareness) but adequate: these files don't embed comment-terminator
 * sequences inside string literals.
 */
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
}

/** Repo-relative path, so assertion failures are clickable. */
function relative(full: string): string {
  return full.replace(/\\/g, '/').split('/orchestrator/').slice(-1)[0];
}
