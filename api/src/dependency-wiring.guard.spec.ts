import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';

const SRC_DIR = __dirname;

/**
 * Every `@InjectRepository(X)` inside a class that a module *provides* must
 * have X listed in that same module's `TypeOrmModule.forFeature([...])`.
 *
 * ## Why this test exists
 *
 * RFC 0002's weekly-report service injected `UserEntity` while the module's
 * `forFeature` array listed nine other entities. It compiled, every unit
 * spec passed (they build their own `TestingModule`), and then the API died
 * on boot with:
 *
 *   Nest can't resolve dependencies of the AcademyReportService (...).
 *   Please make sure that the argument "UserEntityRepository" at index
 *   [3] is available in the AcademyModule context.
 *
 * No module in this repo re-exports `TypeOrmModule`, so a repository is only
 * visible to the module that registers it — the scan below can therefore
 * compare one module against itself.
 */
describe('api repository registration (wiring tripwire)', () => {
  const moduleFiles = walk(SRC_DIR).filter((f) => f.endsWith('.module.ts'));
  const modules = moduleFiles.map(parseModule);

  it('found the modules and their providers (sanity check on the scan)', () => {
    expect(modules.length).toBeGreaterThan(30);
    expect(modules.some((m) => m.entities.length > 0)).toBe(true);
  });

  it('registers every injected repository in the providing module', () => {
    const missing: string[] = [];
    let checked = 0;

    for (const file of walk(SRC_DIR)) {
      if (file.endsWith('.module.ts') || file.endsWith('.spec.ts')) continue;

      const source = stripComments(readFileSync(file, 'utf8'));
      const entities = collectInjectedEntities(source);
      if (entities.length === 0) continue;

      const classNames = [...source.matchAll(/export\s+class\s+(\w+)/g)].map(
        (m) => m[1],
      );

      const owners = modules.filter((mod) =>
        mod.providers.some((name) => classNames.includes(name)),
      );
      if (owners.length === 0) continue; // provided dynamically or untracked

      checked += 1;
      for (const owner of owners) {
        for (const entity of entities) {
          if (!owner.entities.includes(entity)) {
            missing.push(
              relative(file) + ' -> ' + entity + ' (' + relative(owner.file) + ')',
            );
          }
        }
      }
    }

    expect(missing.sort()).toEqual([]);
    expect(checked).toBeGreaterThan(10);
  });
});

interface ModuleInfo {
  file: string;
  entities: string[];
  providers: string[];
}

function parseModule(file: string): ModuleInfo {
  const source = stripComments(readFileSync(file, 'utf8'));
  const entities: string[] = [];

  for (const match of source.matchAll(/forFeature\(\s*\[([\s\S]*?)\]\s*\)/g)) {
    for (const name of identifiers(match[1])) entities.push(name);
  }

  return {
    file,
    entities,
    providers: identifiers(readArray(source, 'providers')),
  };
}

function collectInjectedEntities(source: string): string[] {
  return [...source.matchAll(/@InjectRepository\(\s*([A-Za-z_$][\w$]*)\s*\)/g)].map(
    (m) => m[1],
  );
}

/** Reads a top-level `key: [ ... ]` array body with bracket matching. */
function readArray(source: string, key: string): string {
  const at = source.search(new RegExp('\\b' + key + '\\s*:\\s*\\['));
  if (at === -1) return '';

  const open = source.indexOf('[', at);
  let depth = 0;
  for (let i = open; i < source.length; i += 1) {
    if (source[i] === '[') depth += 1;
    else if (source[i] === ']') {
      depth -= 1;
      if (depth === 0) return source.slice(open + 1, i);
    }
  }
  return '';
}

function identifiers(body: string): string[] {
  return body
    .split(',')
    .map((part) => part.trim().replace(/\.\.\..*$/, '').trim())
    .filter((part) => /^[A-Za-z_$][\w$]*$/.test(part));
}

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist' || name.startsWith('.')) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else if (name.endsWith('.ts')) out.push(full);
  }
  return out;
}

function relative(file: string): string {
  return file.slice(SRC_DIR.length + 1).split('\\').join('/');
}

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
}
