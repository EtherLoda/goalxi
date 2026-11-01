import {
  MANAGER_VARIANTS,
  MOVE_VARIANTS,
  managerCopy,
  moveCopy,
  TRANSFER_VARIANTS,
  transferCopy,
  variantIndex,
} from './league-news-copy';
import type { LeagueNewsItem } from './api';

const FALLBACKS = {
  player: '某位球员',
  team: '某支球队',
  amount: '未披露的费用',
};

function transfer(overrides: Partial<LeagueNewsItem> = {}): LeagueNewsItem {
  return {
    id: 'tx-1',
    type: 'TRANSFER',
    date: '2026-10-30T10:00:00Z',
    season: 1,
    playerId: 42,
    playerName: 'Israel Allberry',
    fromTeam: { id: 't-1', name: '山东泰山' } as LeagueNewsItem['fromTeam'],
    toTeam: { id: 't-2', name: '苏州麒麟' } as LeagueNewsItem['toTeam'],
    amount: 420_000,
    transferKind: 'buyout',
    ...overrides,
  };
}

describe('variantIndex', () => {
  it('is stable for the same id', () => {
    expect(variantIndex('tx-abc', 4)).toBe(variantIndex('tx-abc', 4));
  });

  it('stays inside the variant range', () => {
    const seen = new Set<number>();
    for (let i = 0; i < 200; i += 1) {
      const index = variantIndex(`tx-${i}`, TRANSFER_VARIANTS);
      expect(index).toBeGreaterThanOrEqual(0);
      expect(index).toBeLessThan(TRANSFER_VARIANTS);
      seen.add(index);
    }
    // A hash that collapses to one bucket would make every item read alike.
    expect(seen.size).toBe(TRANSFER_VARIANTS);
  });
});

describe('transferCopy', () => {
  it('links the player and both clubs', () => {
    const copy = transferCopy(transfer(), 'zh', FALLBACKS);

    expect(copy.playerHref).toBe('/zh/players/42');
    expect(copy.fromHref).toBe('/zh/teams/t-1');
    expect(copy.toHref).toBe('/zh/teams/t-2');
  });

  it('formats the fee in the reader’s locale', () => {
    expect(transferCopy(transfer(), 'zh', FALLBACKS).amount).toBe('£420,000');
  });

  it('switches to a fee-less sentence when the amount is missing', () => {
    const copy = transferCopy(transfer({ amount: undefined }), 'zh', FALLBACKS);

    expect(copy.templateKey).toBe('transfer.tpl_undisclosed');
    expect(copy.amount).toBe('未披露的费用');
  });

  it('drops the link instead of inventing an id', () => {
    const copy = transferCopy(
      transfer({ playerId: undefined, fromTeam: { name: '山东泰山' } as never }),
      'en',
      FALLBACKS,
    );

    expect(copy.playerHref).toBeUndefined();
    expect(copy.fromHref).toBeUndefined();
    // The sentence still has a name to print.
    expect(copy.playerName).toBe('Israel Allberry');
    expect(copy.fromName).toBe('山东泰山');
  });

  it('picks a template key from the item id', () => {
    const copy = transferCopy(transfer(), 'en', FALLBACKS);

    expect(copy.templateKey).toMatch(/^transfer\.tpl_[0-3]$/);
  });
});

describe('managerCopy', () => {
  const appointment = (
    overrides: Partial<LeagueNewsItem> = {},
  ): LeagueNewsItem =>
    ({
      id: 'manager-t-1',
      type: 'MANAGER_CHANGE',
      date: '2026-10-20T10:00:00Z',
      team: { id: 't-1', name: '山东泰山' },
      managerId: 'u-1',
      managerName: 'McGrady',
      ...overrides,
    }) as LeagueNewsItem;

  it('links the club and the new manager', () => {
    const copy = managerCopy(appointment(), 'zh', {
      team: '某支球队',
      manager: '某位经理',
    });

    expect(copy.teamHref).toBe('/zh/teams/t-1');
    expect(copy.managerHref).toBe('/zh/managers/u-1');
    expect(copy.teamName).toBe('山东泰山');
    expect(copy.managerName).toBe('McGrady');
  });

  it('picks one of the manager templates', () => {
    const copy = managerCopy(appointment(), 'en', {
      team: 'a club',
      manager: 'a new manager',
    });

    expect(copy.templateKey).toMatch(/^manager\.tpl_[0-2]$/);
    expect(MANAGER_VARIANTS).toBe(3);
  });

  it('drops the manager link when the id is missing', () => {
    const copy = managerCopy(appointment({ managerId: undefined }), 'en', {
      team: 'a club',
      manager: 'a new manager',
    });

    expect(copy.managerHref).toBeUndefined();
    expect(copy.managerName).toBe('McGrady');
  });
});

describe('moveCopy', () => {
  const move = (overrides: Partial<LeagueNewsItem> = {}): LeagueNewsItem =>
    ({
      id: 'promoted-sr-1',
      type: 'PROMOTION',
      date: '2026-06-01T10:00:00Z',
      season: 1,
      team: { id: 't-1', name: '山东泰山' },
      fromLeagueId: 'l-old',
      fromLeagueName: 'China L3 · Group 1',
      fromLeagueTier: 3,
      ...overrides,
    }) as LeagueNewsItem;

  it('reads the sentence from the direction the club moved', () => {
    const fallbacks = { team: '球队', league: '联赛' };

    expect(moveCopy(move(), 'zh', fallbacks).templateKey).toMatch(
      /^move\.promotion\.tpl_[0-1]$/,
    );
    expect(
      moveCopy(move({ type: 'RELEGATION' }), 'zh', fallbacks).templateKey,
    ).toMatch(/^move\.relegation\.tpl_[0-1]$/);
    expect(MOVE_VARIANTS).toBe(2);
  });

  it('links the club and the division it left', () => {
    const copy = moveCopy(move(), 'en', {
      team: 'a club',
      league: 'the division',
    });

    expect(copy.teamHref).toBe('/en/teams/t-1');
    expect(copy.leagueHref).toBe('/en/league/l-old');
    expect(copy.fromLeagueName).toBe('China L3 · Group 1');
  });

  it('falls back to text when the league id is gone', () => {
    const copy = moveCopy(move({ fromLeagueId: undefined }), 'en', {
      team: 'a club',
      league: 'the division',
    });

    expect(copy.leagueHref).toBeUndefined();
    expect(copy.fromLeagueName).toBe('China L3 · Group 1');
  });
});
