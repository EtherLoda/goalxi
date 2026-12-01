import {
  displayPlayerName,
  playerInitials,
  playerShortName,
} from './player-name';

describe('displayPlayerName', () => {
  it('shows Chinese name in zh locale and latinName in en locale', () => {
    const p = { name: '张伟豪', latinName: 'Zhang Weihao' };
    expect(displayPlayerName(p, 'zh')).toBe('张伟豪');
    expect(displayPlayerName(p, 'en')).toBe('Zhang Weihao');
    expect(displayPlayerName(p)).toBe('张伟豪');
  });

  it('falls back to name when latinName is null or absent', () => {
    expect(displayPlayerName({ name: 'Wei Wang', latinName: null }, 'en')).toBe(
      'Wei Wang',
    );
    expect(displayPlayerName({ name: 'Lucas Silva' }, 'zh')).toBe('Lucas Silva');
  });
});

describe('playerInitials', () => {
  it('uses latinName directly when provided', () => {
    expect(playerInitials('张伟豪', 'Zhang Weihao')).toBe('ZW');
    expect(playerInitials('武磊', 'Wu Lei')).toBe('WL');
    expect(playerInitials('欧阳致远', 'Ouyang Zhiyuan')).toBe('OZ');
    expect(playerInitials('林子安', "Lin Zi'an")).toBe('LZ');
  });

  it('handles Latin names (Western & legacy CN)', () => {
    expect(playerInitials('Wei Wang')).toBe('WW');
    expect(playerInitials('Lucas Silva')).toBe('LS');
    expect(playerInitials('Kim Min-jun')).toBe('KM');
    expect(playerInitials('Neymar')).toBe('NE');
  });

  it('derives Pinyin initials cleanly when only bare Chinese name is passed', () => {
    expect(playerInitials('张伟豪')).toBe('ZW');
    expect(playerInitials('武磊')).toBe('WL');
    expect(playerInitials('欧阳致远')).toBe('OZ');
    expect(playerInitials('司徒浩然')).toBe('SH');
    // Polyphonic surnames
    expect(playerInitials('解宇轩')).toBe('XY');
    expect(playerInitials('单子航')).toBe('SZ');
    expect(playerInitials('仇铭轩')).toBe('QM');
    expect(playerInitials('曾泽霖')).toBe('ZZ');
    expect(playerInitials('查凯文')).toBe('ZK');
    expect(playerInitials('吕浩然')).toBe('LH');
  });

  it('handles empty / nullish input gracefully', () => {
    expect(playerInitials('')).toBe('');
    expect(playerInitials(null)).toBe('');
    expect(playerInitials(undefined)).toBe('');
  });
});

describe('playerShortName', () => {
  it('keeps full Chinese name when displaying Han characters', () => {
    expect(playerShortName('张伟豪', 'Zhang Weihao', 'zh')).toBe('张伟豪');
    expect(playerShortName('武磊', 'Wu Lei', 'zh')).toBe('武磊');
    expect(playerShortName('欧阳致远', 'Ouyang Zhiyuan', 'zh')).toBe('欧阳致远');
  });

  it('uses surname for romanized CN names in en locale', () => {
    expect(playerShortName('张伟豪', 'Zhang Weihao', 'en')).toBe('Zhang');
    expect(playerShortName('欧阳致远', 'Ouyang Zhiyuan', 'en')).toBe('Ouyang');
  });

  it('uses family name (last token) for Western & legacy Latin names', () => {
    expect(playerShortName('Lucas Silva', null, 'zh')).toBe('Silva');
    expect(playerShortName('Lucas Silva', null, 'en')).toBe('Silva');
    expect(playerShortName('Wei Wang', null, 'zh')).toBe('Wang');
  });
});
