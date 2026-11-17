import * as fs from 'fs';
import * as path from 'path';

/**
 * RFC 0002 (M0-8) — senior/youth match scope guard.
 *
 * Youth academy fixtures live in the same `match` table as senior fixtures
 * and reuse `type = 'friendly'`, so a query that filters by `type` (or by
 * nothing at all) silently mixes the two worlds. The reliable discriminator
 * is `is_youth`.
 *
 * This spec walks the source tree, finds every call made on a match
 * repository, and requires it to be scoped in one of three ways:
 *
 *   - `isYouth` / `is_youth` / `youthKind`  — explicit senior-or-youth scope
 *   - `leagueId` / `league_id`               — league fixtures only
 *   - `{ id }` / `id:`                        — a single-row lookup
 *
 * Deliberately agnostic queries (e.g. a sweep that must resume every
 * in-progress match) opt out by putting `senior-youth-agnostic` in a comment
 * on the call or within the three lines above it, so the choice is visible
 * instead of accidental.
 *
 * The scanner is a plain text pass, not a TS parser: it strips comments (so a
 * comment that merely *mentions* a query cannot trip it), follows
 * `createQueryBuilder` chains to the statement terminator, and ignores
 * `*.spec.ts` files.
 */
const REPO_ROOT = path.resolve(__dirname, '../..');
const SCAN_DIRS = ['api/src', 'orchestrator/src'].map((d) => path.join(REPO_ROOT, d));
const SKIP_DIRS = new Set(['node_modules', 'dist', 'coverage', '.git']);

const QUERY_CALLS = ['.find(', '.findOne(', '.findAndCount(', '.count('];
const BUILDER_CALL = '.createQueryBuilder(';

/**
 * The receiver must END at the call, so `this.findOne(...)` on the service is
 * not mistaken for a repository query just because the previous line touched
 * `matchRepository`.
 */
const MATCH_RECEIVER = /(?:match|matches)(es)?(Repo|Repository)(?:\.manager)?$/;
const RECEIVER_WINDOW = 64;

const SCOPED = [
  /isYouth/,
  /is_youth/,
  /youthKind/,
  /youth_kind/,
  /leagueId/,
  /league_id/,
  /id:/,
  /\{\s*id\s*\}/,
];

const AGNOSTIC = /senior-youth-agnostic/;

interface Site {
  file: string;
  line: number;
  args: string;
  preceding: string;
}

function walk(dir: string, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (entry.isFile() && full.endsWith('.ts') && !full.endsWith('.spec.ts')) out.push(full);
  }
  return out;
}

/** Blank out `//` and block comments while keeping every line break. */
function stripComments(source: string): string {
  let out = '';
  let i = 0;
  let inLine = false;
  let inBlock = false;
  let inString: string | null = null;
  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];
    if (inLine) {
      if (ch === '\n') {
        inLine = false;
        out += ch;
      } else out += ' ';
      i += 1;
      continue;
    }
    if (inBlock) {
      if (ch === '*' && next === '/') {
        inBlock = false;
        out += '  ';
        i += 2;
        continue;
      }
      out += ch === '\n' ? '\n' : ' ';
      i += 1;
      continue;
    }
    if (inString) {
      out += ch;
      if (ch === '\\') {
        out += source[i + 1] ?? '';
        i += 2;
        continue;
      }
      if (ch === inString) inString = null;
      i += 1;
      continue;
    }
    if (ch === '/' && next === '/') {
      inLine = true;
      out += '  ';
      i += 2;
      continue;
    }
    if (ch === '/' && next === '*') {
      inBlock = true;
      out += '  ';
      i += 2;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') inString = ch;
    out += ch;
    i += 1;
  }
  return out;
}

function callArgs(source: string, open: number): string {
  let depth = 0;
  for (let i = open; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === '(') depth += 1;
    else if (ch === ')') {
      depth -= 1;
      if (depth === 0) return source.slice(open + 1, i);
    }
  }
  return source.slice(open + 1);
}

/** Everything up to the statement terminator, so builder chains are covered. */
function chainArgs(source: string, open: number): string {
  let depth = 0;
  for (let i = open; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === '(') depth += 1;
    else if (ch === ')') depth -= 1;
    else if (ch === ';' && depth === 0) return source.slice(open + 1, i);
  }
  return source.slice(open + 1);
}

function lineOf(source: string, index: number): number {
  return source.slice(0, index).split('\n').length;
}

function collectSites(): Site[] {
  const sites: Site[] = [];
  for (const dir of SCAN_DIRS) {
    for (const file of walk(dir)) {
      const raw = fs.readFileSync(file, 'utf8');
      if (!/MatchEntity|match(es)?(Repo|Repository)/i.test(raw)) continue;
      const source = stripComments(raw);
      const calls = [
        ...QUERY_CALLS.map((call) => ({ call, chain: false })),
        { call: BUILDER_CALL, chain: true },
      ];
      for (const { call, chain } of calls) {
        let from = 0;
        for (;;) {
          const at = source.indexOf(call, from);
          if (at < 0) break;
          from = at + call.length;
          const receiver = source
            .slice(Math.max(0, at - RECEIVER_WINDOW), at)
            .trimEnd();
          if (!MATCH_RECEIVER.test(receiver)) continue;
          const open = at + call.length - 1;
          const args = chain ? chainArgs(source, open) : callArgs(source, open);
          sites.push({
            file: path.relative(REPO_ROOT, file).replace(/\\/g, '/'),
            line: lineOf(source, at),
            args,
            preceding: source.slice(Math.max(0, at - 400), at),
          });
        }
      }
    }
  }
  return sites;
}

describe('senior/youth match scope guard (RFC 0002 M0-8)', () => {
  it('finds match queries to inspect at all', () => {
    // A scanner that silently matches nothing would pass forever.
    expect(collectSites().length).toBeGreaterThan(10);
  });

  it('leaves no unscoped match query behind', () => {
    const offenders = collectSites()
      .filter((site) => !SCOPED.some((marker) => marker.test(site.args)))
      .filter((site) => !AGNOSTIC.test(site.args) && !AGNOSTIC.test(site.preceding))
      .map((site) => `${site.file}:${site.line}`);

    if (offenders.length > 0) {
      throw new Error(
        'Every match query must narrow to senior-or-youth (isYouth / leagueId), ' +
          'to a single row ({ id }), or declare itself with a "senior-youth-agnostic" ' +
          'comment plus the reason it must span both.\n\n' +
          offenders.join('\n'),
      );
    }
    expect(offenders).toEqual([]);
  });
});
