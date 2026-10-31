/**
 * Jest stub for `next-intl`.
 *
 * The web test suite is pure-function only (no jsdom, no rendering), but some
 * modules it imports pull in `next-intl` for their render bodies — importing
 * that package under ts-jest fails with `SyntaxError: Unexpected token
 * 'export'` because it ships ESM. The stub keeps the module graph loadable
 * and returns the key unchanged, which is all a non-rendering test can
 * observe anyway.
 */

export function useTranslations() {
  return (key: string) => key;
}

export function useLocale() {
  return 'zh';
}

export function useFormatter() {
  return { number: (n: number) => String(n), dateTime: (d: Date) => String(d) };
}
