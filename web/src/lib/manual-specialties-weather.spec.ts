import fs from 'node:fs';
import path from 'node:path';
import indexJson from '../data/manual/index.json';
import { parseFrontmatter, parseMarkdown } from './manual-parse';

const MANUAL_ROOT = path.resolve(__dirname, '../data/manual');

const RETIRED_V2_CODES = [
  'SAVING_MASTER',
  'SWEEPER_KEEPER',
  'CROSSER',
];

const INTERNAL_ENGINE_LEAKS = [
  'HALF_SAT_K',
  'E_MAX_PROACTIVE',
  'E_MAX_NEGATIVE',
  'OVERRIDE_DELTAS',
  'ROLE_FIT_MATRIX',
  'WEATHER_ATTACK_WEIGHTS',
  'Track A',
  'Track B',
  'Track C',
  'Michaelis-Menten',
];

describe('Manual chapters 30 (specialties) & 31 (weather)', () => {
  it('registers chapters 30 and 31 in index.json with status=full and both locale files', () => {
    const ch30 = indexJson.chapters.find((c) => c.slug === 'specialties');
    const ch31 = indexJson.chapters.find((c) => c.slug === 'weather');

    expect(ch30).toBeDefined();
    expect(ch30?.order).toBe(30);
    expect(ch30?.status).toBe('full');
    expect(ch30?.file).toEqual({ zh: '30-specialties.md', en: '30-specialties.md' });

    expect(ch31).toBeDefined();
    expect(ch31?.order).toBe(31);
    expect(ch31?.status).toBe('full');
    expect(ch31?.file).toEqual({ zh: '31-weather.md', en: '31-weather.md' });
  });

  it.each([
    ['zh', '30-specialties.md', 30, 'specialties'],
    ['en', '30-specialties.md', 30, 'specialties'],
    ['zh', '31-weather.md', 31, 'weather'],
    ['en', '31-weather.md', 31, 'weather'],
  ] as const)(
    '%s/%s parses cleanly and leaks no retired v2 codes or internal engine symbols',
    (locale, filename, order, slug) => {
      const fullPath = path.join(MANUAL_ROOT, locale, filename);
      const raw = fs.readFileSync(fullPath, 'utf8');

      const { fm, body } = parseFrontmatter(raw);
      expect(fm.order).toBe(order);
      expect(fm.slug).toBe(slug);
      expect(fm.status).toBe('full');

      const { blocks, toc } = parseMarkdown(body);
      expect(blocks.length).toBeGreaterThan(10);
      expect(toc.length).toBeGreaterThanOrEqual(4);

      for (const retired of RETIRED_V2_CODES) {
        expect(raw).not.toContain(retired);
      }
      for (const internal of INTERNAL_ENGINE_LEAKS) {
        expect(raw).not.toContain(internal);
      }
      expect(raw).not.toMatch(/[+-]\d+(?:\.\d+)?%/);
      expect(raw).not.toMatch(/×\s*\d+\.\d+/);
    },
  );
});
