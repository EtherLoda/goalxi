import { formatEventCommentary } from './commentary';
import type { MatchEvent } from './api';

function keysT(): { t: jest.Mock<string, [string, Record<string, unknown>?]>; seen: string[] } {
  const seen: string[] = [];
  const t = jest.fn((key: string, params?: Record<string, unknown>) => {
    seen.push(key);
    if (params) return `${key}|${JSON.stringify(params)}`;
    return key;
  });
  return { t, seen };
}

function injuryEvent(data: Record<string, unknown>): MatchEvent {
  return {
    id: `evt-injury-${String(data.severity ?? 'x')}`,
    matchId: 'm1',
    minute: 23,
    second: 0,
    type: 'injury',
    typeName: 'injury',
    isHome: true,
    playerId: 42,
    data: { playerName: 'Jun Guo', ...data },
  };
}

describe('injury copy splits by tier', () => {
  it('sends a knock to the play-on section', () => {
    const { t, seen } = keysT();
    const text = formatEventCommentary(
      injuryEvent({ injuryData: { severity: 'mild' } }),
      'Hello Goalxi FC',
      '潍坊化工',
      t,
    );

    expect(seen.some((key) => key.startsWith('injury_minor.tpl_'))).toBe(true);
    expect(text).toContain('Jun Guo');
    expect(text).toContain('severitySuffix.mild');
  });

  it('keeps a match-ending injury on the injury section', () => {
    const { t, seen } = keysT();
    const text = formatEventCommentary(
      injuryEvent({ injuryData: { severity: 'severe' } }),
      'Hello Goalxi FC',
      '潍坊化工',
      t,
    );

    expect(seen.some((key) => key.startsWith('injury.tpl_'))).toBe(true);
    expect(text).toContain('severitySuffix.severe');
  });

  it('omits the tier suffix when the payload has no severity', () => {
    const { t, seen } = keysT();
    formatEventCommentary(
      injuryEvent({}),
      'Hello Goalxi FC',
      '潍坊化工',
      t,
    );

    expect(seen.some((key) => key.startsWith('injury.tpl_'))).toBe(true);
    expect(seen.some((key) => key.startsWith('severitySuffix.'))).toBe(false);
  });
});
