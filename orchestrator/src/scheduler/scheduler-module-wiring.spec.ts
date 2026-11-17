import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';

const SCHEDULER_DIR = __dirname;
const SCHEDULER_MODULE = join(__dirname, 'scheduler.module.ts');

/**
 * Every queue a scheduler service *injects* must also be registered on the
 * producer side (`SchedulerModule`).
 *
 * ## Why this test exists
 *
 * `WeeklySettlementService` gained `@InjectQueue('youth-settlement')` when
 * RFC 0002 added the academy tick, but `youth-settlement` was only
 * registered by `YouthModule` — the *consumer* module that hosts the
 * `@Processor`. Nest does not share `BullModule.registerQueue` providers
 * across modules, so the app died on boot with:
 *
 *   Nest can't resolve dependencies of the WeeklySettlementService (...).
 *   Please make sure that the argument "BullQueue_youth-settlement" at
 *   index [5] is available in the SchedulerModule context.
 *
 * Unit specs never catch this: each one builds its own `TestingModule`
 * with the queue mocked. Only a real boot (or this scan) sees the missing
 * registration.
 */
describe('scheduler queue registration (wiring tripwire)', () => {
  const sources = collectSchedulerSources();
  const moduleSource = stripComments(readFileSync(SCHEDULER_MODULE, 'utf8'));

  it('found scheduler sources and their @InjectQueue calls (sanity check)', () => {
    expect(sources.length).toBeGreaterThan(5);
    const injected = collectInjectedQueues(sources);
    expect(injected.size).toBeGreaterThanOrEqual(8);
  });

  it('registers every injected queue in SchedulerModule', () => {
    const injected = collectInjectedQueues(sources);
    const registered = collectRegisteredQueues(moduleSource);

    const missing = [...injected].filter((name) => !registered.has(name));
    expect(missing.sort()).toEqual([]);
  });

  it('does not leave a registered queue unused by any scheduler (dead registration)', () => {
    const injected = collectInjectedQueues(sources);
    const registered = collectRegisteredQueues(moduleSource);

    const unused = [...registered].filter((name) => !injected.has(name));
    expect(unused.sort()).toEqual([]);
  });
});

function collectSchedulerSources(): { file: string; source: string }[] {
  return readdirSync(SCHEDULER_DIR)
    .filter((name) => name.endsWith('.ts') && !name.endsWith('.spec.ts'))
    .map((name) => name)
    .filter((name) => name !== 'scheduler.module.ts')
    .map((name) => ({
      file: name,
      source: stripComments(readFileSync(join(SCHEDULER_DIR, name), 'utf8')),
    }));
}

function collectInjectedQueues(
  sources: { file: string; source: string }[],
): Set<string> {
  const out = new Set<string>();
  for (const { source } of sources) {
    const pattern = /@InjectQueue\(\s*'([^']+)'\s*\)/g;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(source)) !== null) {
      out.add(match[1]);
    }
  }
  return out;
}

function collectRegisteredQueues(moduleSource: string): Set<string> {
  const out = new Set<string>();
  const pattern = /registerQueue\(\s*\{[\s\S]*?name:\s*'([^']+)'/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(moduleSource)) !== null) {
    out.add(match[1]);
  }
  return out;
}

/**
 * Comments are stripped before scanning so a doc block that *mentions*
 * `@InjectQueue('x')` (this file's own header, for one) never counts as a
 * real call. String literals are left alone: the decorators live in code.
 */
function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
}
