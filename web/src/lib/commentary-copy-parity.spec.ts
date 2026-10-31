// Copy parity: the commentary bank is authored twice (zh + en), and every
// section is picked by the same formatter in both languages. If a section
// grows a variant in one locale only, the other locale silently falls back to
// tpl_0 — the feed reads "same line every match" in one language and varied in
// the other. These guards keep the two trees the same shape and stop a
// translation from dropping a placeholder (which would render the raw `{team}`).
import en from '../../messages/en.json';
import zh from '../../messages/zh.json';

const PLACEHOLDER = /\{(\w+)\}/g;

type Tree = Record<string, unknown>;

const commentaryOf = (messages: Tree): Tree => messages.commentary as Tree;

const placeholders = (text: string): string[] =>
  [...new Set([...text.matchAll(PLACEHOLDER)].map((match) => match[1]))].sort();

/** Sections whose tpl_N are interchangeable variants of the same moment. */
const VARIANT_SECTIONS = [
  'clearance',
  'corner_saved',
  'free_kick_direct_saved',
  'free_kick_indirect_saved',
  'foul',
  'goal.corner',
  'goal.corner_direct',
  'goal.free_kick_direct',
  'goal.free_kick_indirect',
  'injury',
  'injury_minor',
  'interception',
  'offside',
  'red_card',
  'shot_off_target',
  'substitution',
  'turnover_counter',
  'turnover_stopped',
  'yellow_card',
];

/** Lines that only happen once a match; three readings is plenty. */
const ONE_OFF_SECTIONS = [
  'extra_time_start',
  'kickoff',
  'injury_send_off',
  'penalty_start',
  'player_introduction',
];

const nested = (tree: Tree, dotted: string): Tree => {
  const parts = dotted.split('.');
  return parts.reduce<Tree>((acc, key) => (acc?.[key] ?? {}) as Tree, tree);
};

describe('commentary copy parity (zh vs en)', () => {
  const zhTree = commentaryOf(zh as Tree);
  const enTree = commentaryOf(en as Tree);

  it('has the same sections in both locales', () => {
    expect(Object.keys(enTree).sort()).toEqual(Object.keys(zhTree).sort());
  });

  it('has the same variants in every section', () => {
    const mismatches: string[] = [];
    for (const section of Object.keys(zhTree)) {
      const zhKeys = Object.keys(zhTree[section] as Tree).sort();
      const enKeys = Object.keys(enTree[section] as Tree).sort();
      if (JSON.stringify(zhKeys) !== JSON.stringify(enKeys)) {
        mismatches.push(`${section}: zh=[${zhKeys}] en=[${enKeys}]`);
      }
    }
    expect(mismatches).toEqual([]);
  });

  it('uses the same placeholders on both sides of a translation', () => {
    const mismatches: string[] = [];
    for (const section of Object.keys(zhTree)) {
      const zhSection = zhTree[section] as Tree;
      const enSection = (enTree[section] ?? {}) as Tree;
      for (const key of Object.keys(zhSection)) {
        const zhText = String(zhSection[key]);
        const enText = String(enSection[key] ?? '');
        const zhSlots = placeholders(zhText);
        const enSlots = placeholders(enText);
        if (JSON.stringify(zhSlots) !== JSON.stringify(enSlots)) {
          mismatches.push(
            `${section}.${key}: zh=[${zhSlots}] en=[${enSlots}]`,
          );
        }
      }
    }
    expect(mismatches).toEqual([]);
  });

  it('names every set-piece finish in both locales', () => {
    // `getFinishText` looks these up by the engine's `finish` enum value, so a
    // missing key would leak the literal `finish.header` into the feed.
    for (const locale of [zhTree, enTree]) {
      for (const finish of ['header', 'volley', 'tap_in', 'direct']) {
        expect(String((locale.finish as Tree)[finish])).not.toBe('undefined');
      }
    }
  });

  it('never repeats the same line inside a section', () => {    const duplicates: string[] = [];

    const walk = (locale: string, path: string, node: Tree): void => {
      const entries = Object.entries(node);
      const leaves = entries.filter(([, value]) => typeof value === 'string');
      if (leaves.length >= 2) {
        const texts = leaves.map(([, value]) => String(value).trim());
        if (new Set(texts).size !== texts.length) {
          duplicates.push(`${locale}.${path}`);
        }
      }
      for (const [key, value] of entries) {
        if (value && typeof value === 'object') {
          walk(locale, path ? `${path}.${key}` : key, value as Tree);
        }
      }
    };

    walk('zh', '', zhTree);
    walk('en', '', enTree);
    expect(duplicates).toEqual([]);
  });

  it.each(VARIANT_SECTIONS)('%s offers at least four readings', (section) => {
    for (const tree of [zhTree, enTree]) {
      expect(
        Object.keys(nested(tree, section)).length,
      ).toBeGreaterThanOrEqual(4);
    }
  });

  it.each(ONE_OFF_SECTIONS)('%s offers at least three readings', (section) => {
    for (const tree of [zhTree, enTree]) {
      expect(
        Object.keys(nested(tree, section)).length,
      ).toBeGreaterThanOrEqual(3);
    }
  });

  it('leaves the score-bucketed lines at their semantic counts', () => {
    // half_time / second_half_start are indexed by score situation, not by
    // taste: three buckets. full_time has five. Adding a variant here would
    // shift every bucket, so the counts are pinned rather than generous.
    for (const tree of [zhTree, enTree]) {
      expect(Object.keys(nested(tree, 'half_time'))).toHaveLength(3);
      expect(Object.keys(nested(tree, 'second_half_start'))).toHaveLength(3);
      expect(Object.keys(nested(tree, 'full_time'))).toHaveLength(5);
    }
  });
});
