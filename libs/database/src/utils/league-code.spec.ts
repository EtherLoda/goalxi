import { formatLeagueCode, parseLeagueCodeQuery } from './league-code';

describe('league-code', () => {
  describe('formatLeagueCode', () => {
    it('formats Tier 1 as I without division suffix', () => {
      expect(formatLeagueCode(1, 1)).toBe('I');
    });

    it('formats lower tiers as ROMAN.division', () => {
      expect(formatLeagueCode(2, 3)).toBe('II.3');
      expect(formatLeagueCode(3, 16)).toBe('III.16');
      expect(formatLeagueCode(4, 26)).toBe('IV.26');
    });
  });

  describe('parseLeagueCodeQuery', () => {
    it('parses Roman tier and division queries case-insensitively', () => {
      expect(parseLeagueCodeQuery('I')).toEqual({ tier: 1 });
      expect(parseLeagueCodeQuery('II')).toEqual({ tier: 2 });
      expect(parseLeagueCodeQuery('II.3')).toEqual({ tier: 2, tierDivision: 3 });
      expect(parseLeagueCodeQuery('iv.26')).toEqual({ tier: 4, tierDivision: 26 });
      expect(parseLeagueCodeQuery('III-12')).toEqual({ tier: 3, tierDivision: 12 });
    });

    it('parses numeric shorthand like 4.26 and L4-26', () => {
      expect(parseLeagueCodeQuery('4.26')).toEqual({ tier: 4, tierDivision: 26 });
      expect(parseLeagueCodeQuery('L4-26')).toEqual({ tier: 4, tierDivision: 26 });
      expect(parseLeagueCodeQuery('L2')).toEqual({ tier: 2 });
    });

    it('ignores unrelated text and bare numbers', () => {
      expect(parseLeagueCodeQuery('北京FC')).toBeNull();
      expect(parseLeagueCodeQuery('26')).toBeNull();
      expect(parseLeagueCodeQuery('')).toBeNull();
    });
  });
});
