import {
  CN_DOUBLE_LEAD_CHARS,
  CN_DOUBLE_TAIL_CHARS,
  CN_SINGLE_GIVEN_NAMES,
  CN_SURNAME_TIERS,
  generateChinesePlayerName,
  joinChineseGivenPinyin,
} from './cn-name-database';
import {
  getNationalityCodes,
  getRandomNameByNationality,
  NAME_DATABASE,
  resolveGeneratedPlayerName,
} from './name-database';

function seededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

describe('CN Chinese + Pinyin name database', () => {
  it('has no duplicate surnames across all tiers and every entry has valid ASCII Pinyin', () => {
    const allSurnames = CN_SURNAME_TIERS.flatMap((t) => t.entries);
    const seen = new Set<string>();
    for (const entry of allSurnames) {
      expect(seen.has(entry.zh)).toBe(false);
      seen.add(entry.zh);
      expect(entry.zh).toMatch(/^[\u4e00-\u9fff]{1,2}$/);
      expect(entry.py).toMatch(/^[A-Z][a-z]+$/);
    }
    expect(allSurnames.length).toBeGreaterThanOrEqual(140);
  });

  it('has no duplicate characters inside single, double-lead, or double-tail pools', () => {
    const checkUnique = (
      entries: readonly { readonly zh: string; readonly py: string }[],
    ) => {
      const seen = new Set<string>();
      for (const e of entries) {
        expect(seen.has(e.zh)).toBe(false);
        seen.add(e.zh);
        expect(e.zh).toMatch(/^[\u4e00-\u9fff]$/);
        expect(e.py).toMatch(/^[A-Z][a-z]+$/);
      }
    };

    checkUnique(CN_SINGLE_GIVEN_NAMES);
    checkUnique(CN_DOUBLE_LEAD_CHARS);
    checkUnique(CN_DOUBLE_TAIL_CHARS);
  });

  it('joins double-name pinyin with apostrophe only before a/o/e', () => {
    expect(joinChineseGivenPinyin('Wei', 'Hao')).toBe('Weihao');
    expect(joinChineseGivenPinyin('Yu', 'Ning')).toBe('Yuning');
    expect(joinChineseGivenPinyin('Zi', 'An')).toBe("Zi'an");
    expect(joinChineseGivenPinyin('Qi', 'Ao')).toBe("Qi'ao");
    expect(joinChineseGivenPinyin('Ming', 'En')).toBe("Ming'en");
  });

  it('generates realistic single (~25%) and double (~75%) Chinese names with paired Pinyin', () => {
    const rand = seededRng(42);
    let singleCount = 0;
    let doubleCount = 0;
    let compoundSurnameCount = 0;
    const uniqueFullNames = new Set<string>();

    const N = 4000;
    for (let i = 0; i < N; i++) {
      const n = generateChinesePlayerName({ random: rand });
      uniqueFullNames.add(n.fullName);

      expect(n.fullName).toBe(`${n.lastName}${n.firstName}`);
      expect(n.latinName).toBe(`${n.lastNameLatin} ${n.firstNameLatin}`);
      // Latin name always has exactly 2 space-separated tokens for clean 2-letter avatar initials
      const tokens = n.latinName.split(' ');
      expect(tokens).toHaveLength(2);
      expect(tokens[0]).toMatch(/^[A-Z][a-z]+$/);
      expect(tokens[1]).toMatch(/^[A-Z][a-z']+$/);

      if (n.lastName.length === 2) compoundSurnameCount++;
      if (n.firstName.length === 1) {
        singleCount++;
        // No surname char echoed in given name
        expect(n.lastName.includes(n.firstName)).toBe(false);
      } else {
        doubleCount++;
        expect(n.firstName.length).toBe(2);
        // No reduplicated character in double given name
        expect(n.firstName[0]).not.toBe(n.firstName[1]);
        expect(n.lastName.includes(n.firstName[0])).toBe(false);
        expect(n.lastName.includes(n.firstName[1])).toBe(false);
      }
    }

    // ~25% single, ~75% double
    expect(singleCount / N).toBeGreaterThan(0.2);
    expect(singleCount / N).toBeLessThan(0.3);
    expect(doubleCount / N).toBeGreaterThan(0.7);
    // Compound surnames around ~1%
    expect(compoundSurnameCount / N).toBeGreaterThan(0.003);
    expect(compoundSurnameCount / N).toBeLessThan(0.025);
    // Very high uniqueness across 4,000 generated players (>97%)
    expect(uniqueFullNames.size / N).toBeGreaterThan(0.97);
  });

  it('weights Tier-1 surnames much more heavily than Tier-3 and Tier-4', () => {
    const rand = seededRng(99);
    const tier1 = new Set(CN_SURNAME_TIERS[0].entries.map((e) => e.zh));
    const tier4 = new Set(CN_SURNAME_TIERS[3].entries.map((e) => e.zh));
    let t1 = 0;
    let t4 = 0;
    const N = 3000;
    for (let i = 0; i < N; i++) {
      const n = generateChinesePlayerName({ random: rand });
      if (tier1.has(n.lastName)) t1++;
      if (tier4.has(n.lastName)) t4++;
    }
    expect(t1 / N).toBeGreaterThan(0.42);
    expect(t1 / N).toBeLessThan(0.54);
    expect(t4 / N).toBeLessThan(0.025);
  });
});

describe('NAME_DATABASE & getRandomNameByNationality', () => {
  it('has expanded, deduplicated pools for all 14 nationalities', () => {
    const codes = getNationalityCodes();
    expect(codes).toHaveLength(14);

    for (const code of codes) {
      const pool = NAME_DATABASE[code];
      expect(pool.firstNames.length).toBeGreaterThanOrEqual(50);
      expect(pool.lastNames.length).toBeGreaterThanOrEqual(55);
      expect(new Set(pool.firstNames).size).toBe(pool.firstNames.length);
      expect(new Set(pool.lastNames).size).toBe(pool.lastNames.length);
    }
  });

  it('returns Han fullName + Pinyin latinName for CN and Latin fullName + null latinName for others', () => {
    const rand = seededRng(7);
    const cn = getRandomNameByNationality('CN', { random: rand });
    expect(cn.fullName).toMatch(/^[\u4e00-\u9fff]{2,4}$/);
    expect(cn.latinName).toMatch(/^[A-Z][a-z]+ [A-Z][a-z']+$/);

    const gb = getRandomNameByNationality('GB', { random: rand });
    expect(gb.fullName).toBe(`${gb.firstName} ${gb.lastName}`);
    expect(gb.latinName).toBeNull();

    // KR uses family-first formatting ("Kim Min-jun") with actual Korean surnames in lastNames
    const kr = getRandomNameByNationality('KR', { random: rand });
    expect(kr.fullName).toBe(`${kr.lastName} ${kr.firstName}`);
    expect(NAME_DATABASE.KR.lastNames).toContain(kr.lastName);
    expect(kr.firstName).toContain('-');
    expect(kr.latinName).toBeNull();
  });

  it('falls back to GB for unknown nationalities and resolves legacy stubs cleanly', () => {
    const fallback = getRandomNameByNationality('XX', { random: seededRng(1) });
    expect(NAME_DATABASE.GB.firstNames).toContain(fallback.firstName);
    expect(NAME_DATABASE.GB.lastNames).toContain(fallback.lastName);
    expect(fallback.latinName).toBeNull();

    expect(
      resolveGeneratedPlayerName({ firstName: 'Test', lastName: 'Player' }),
    ).toEqual({ name: 'Test Player', latinName: null });
    expect(
      resolveGeneratedPlayerName({
        firstName: '伟豪',
        lastName: '张',
        fullName: '张伟豪',
        latinName: 'Zhang Weihao',
      }),
    ).toEqual({ name: '张伟豪', latinName: 'Zhang Weihao' });
  });
});
