/**
 * Unified player name helpers for display, 2-letter avatar initials, and
 * compact pitch/bench short names.
 *
 * Chinese players carry both `name` (Han, e.g. "张伟豪") and `latinName`
 * (verified Pinyin, e.g. "Zhang Weihao"). Western players and legacy CN rows
 * have `latinName: null` and keep their Latin string in `name`.
 */

const HAN_CHAR = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;

/** Known 2-character Chinese compound surnames (used only when `latinName` is absent). */
const COMPOUND_SURNAME_INITIAL: Record<string, string> = {
  欧阳: 'O',
  上官: 'S',
  司徒: 'S',
  诸葛: 'Z',
  慕容: 'M',
  夏侯: 'X',
  司马: 'S',
  端木: 'D',
  皇甫: 'H',
  尉迟: 'Y',
  公孙: 'G',
  令狐: 'L',
  宇文: 'Y',
  长孙: 'Z',
  轩辕: 'X',
  东方: 'D',
  南宫: 'N',
};

/**
 * Polyphonic Chinese surname overrides so bare-string fallback (when a screen
 * only receives `playerName` without `latinName`) still resolves the right
 * surname initial (e.g. 解 -> X, 单 -> S, 仇 -> Q, 曾 -> Z, 查 -> Z).
 */
const SURNAME_POLYPHONE_INITIAL: Record<string, string> = {
  解: 'X',
  单: 'S',
  仇: 'Q',
  曾: 'Z',
  任: 'R',
  查: 'Z',
  乐: 'Y',
  区: 'O',
  柏: 'B',
  盖: 'G',
  缪: 'M',
  覃: 'Q',
  朴: 'P',
  繁: 'P',
  纪: 'J',
  宁: 'N',
  尉: 'Y',
  折: 'S',
  宿: 'S',
  翟: 'Z',
  种: 'C',
  秘: 'B',
  冼: 'X',
  召: 'S',
  华: 'H',
  阚: 'K',
  吕: 'L',
  沈: 'S',
  贾: 'J',
  俞: 'Y',
  殷: 'Y',
  盛: 'S',
  石: 'S',
  陆: 'L',
  汤: 'T',
  丁: 'D',
  叶: 'Y',
  万: 'W',
  钱: 'Q',
  艾: 'A',
};

/**
 * Boundary characters for Pinyin initials under `zh-Hans-CN-u-co-pinyin`
 * collation (omitting I, U, V which never start a Mandarin syllable).
 */
const PINYIN_BOUNDARIES: readonly (readonly [string, string])[] = [
  ['A', '阿'],
  ['B', '八'],
  ['C', '擦'],
  ['D', '搭'],
  ['E', '蛾'],
  ['F', '发'],
  ['G', '噶'],
  ['H', '哈'],
  ['J', '击'],
  ['K', '喀'],
  ['L', '垃'],
  ['M', '妈'],
  ['N', '拿'],
  ['O', '哦'],
  ['P', '啪'],
  ['Q', '期'],
  ['R', '然'],
  ['S', '撒'],
  ['T', '塌'],
  ['W', '挖'],
  ['X', '昔'],
  ['Y', '压'],
  ['Z', '匝'],
];

let pinyinCollator: Intl.Collator | null | undefined;

function getPinyinCollator(): Intl.Collator | null {
  if (pinyinCollator !== undefined) return pinyinCollator;
  try {
    pinyinCollator = new Intl.Collator('zh-Hans-CN-u-co-pinyin', {
      sensitivity: 'base',
    });
  } catch {
    pinyinCollator = null;
  }
  return pinyinCollator;
}

function hanCharPinyinInitial(ch: string, isSurname: boolean): string {
  if (isSurname && SURNAME_POLYPHONE_INITIAL[ch]) {
    return SURNAME_POLYPHONE_INITIAL[ch];
  }
  const collator = getPinyinCollator();
  if (!collator) return ch;

  // Walk from Z down to A; first boundary <= ch gives its initial letter.
  for (let i = PINYIN_BOUNDARIES.length - 1; i >= 0; i--) {
    const [letter, boundary] = PINYIN_BOUNDARIES[i];
    if (collator.compare(ch, boundary) >= 0) {
      return letter;
    }
  }
  return 'A';
}

function latinInitials(latin: string): string {
  const parts = latin
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return '';
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return parts
    .slice(0, 2)
    .map((p) => p[0] ?? '')
    .join('')
    .toUpperCase();
}

export interface PlayerNameLike {
  name: string;
  latinName?: string | null;
}

/**
 * Display name for the active UI locale:
 * - In English (`locale === 'en'`), prefers `latinName` when present
 *   (e.g. "Zhang Weihao") so English readers do not see raw Han characters.
 * - Otherwise returns `name` (e.g. "张伟豪", "Wei Wang", "Lucas Silva").
 */
export function displayPlayerName(
  player: PlayerNameLike,
  locale?: string,
): string {
  if (locale === 'en' && player.latinName?.trim()) {
    return player.latinName.trim();
  }
  return player.name;
}

/**
 * 2-letter uppercase avatar initials for a player.
 *
 * - Prefers `latinName` when provided (e.g. "Zhang Weihao" -> "ZW",
 *   "Wu Lei" -> "WL", "Ouyang Zhiyuan" -> "OZ").
 * - For Latin `name` values (Western players or legacy CN rows), takes the
 *   first letters of the first two words (e.g. "Lucas Silva" -> "LS").
 * - For bare Han `name` strings when `latinName` is not available on a
 *   compact payload, derives Pinyin initials of surname + first given char
 *   (e.g. "张伟豪" -> "ZW", "欧阳致远" -> "OZ").
 */
export function playerInitials(
  name: string | null | undefined,
  latinName?: string | null,
): string {
  const latin = latinName?.trim();
  if (latin) {
    return latinInitials(latin);
  }

  const trimmed = (name ?? '').trim();
  if (!trimmed) return '';

  if (HAN_CHAR.test(trimmed)) {
    const compact = trimmed.replace(/\s+/g, '');
    const chars = [...compact];
    if (chars.length === 0) return '';
    if (chars.length === 1) {
      return hanCharPinyinInitial(chars[0], true);
    }

    const prefix2 = chars.slice(0, 2).join('');
    if (COMPOUND_SURNAME_INITIAL[prefix2] && chars.length >= 3) {
      const surnameInit = COMPOUND_SURNAME_INITIAL[prefix2];
      const givenInit = hanCharPinyinInitial(chars[2], false);
      return `${surnameInit}${givenInit}`;
    }

    const surnameInit = hanCharPinyinInitial(chars[0], true);
    const givenInit = hanCharPinyinInitial(chars[1], false);
    return `${surnameInit}${givenInit}`;
  }

  return latinInitials(trimmed);
}

/**
 * Compact name label for pitch markers and bench badges.
 *
 * - Chinese display names ("张伟豪", "武磊") are already 2-4 chars wide, so
 *   we show the full Chinese name instead of truncating it.
 * - Romanized CN names in EN locale ("Zhang Weihao") show the surname
 *   ("Zhang", first token).
 * - Western names ("Lucas Silva") show the family name ("Silva", last token).
 */
export function playerShortName(
  name: string,
  latinName?: string | null,
  locale?: string,
): string {
  const shown = displayPlayerName({ name, latinName }, locale).trim();
  if (!shown) return '';

  if (HAN_CHAR.test(shown)) {
    return shown;
  }

  const parts = shown.split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return shown;

  // Romanized family-first name (e.g. CN in EN locale: "Zhang Weihao" -> "Zhang")
  if (latinName?.trim() && shown === latinName.trim()) {
    return parts[0];
  }

  return parts[parts.length - 1];
}
