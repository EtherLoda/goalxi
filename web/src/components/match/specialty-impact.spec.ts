import type { MatchEvent } from '@/lib/api';
import { buildSpecialtyImpact } from './specialty-impact';

const homeTeamId = 'home-uuid';
const awayTeamId = 'away-uuid';

const rosterById = new Map<string, { name: string }>([
  ['10', { name: '张三' }],
  ['11', { name: '李四' }],
  ['20', { name: '王五' }],
  ['21', { name: '赵六' }],
]);

function mkEvent(overrides: Partial<MatchEvent>): MatchEvent {
  return {
    id: 'ev-1',
    matchId: 'match-1',
    minute: 10,
    second: 0,
    type: 'goal',
    typeName: 'goal',
    teamId: homeTeamId,
    isHome: true,
    ...overrides,
  };
}

describe('buildSpecialtyImpact (post-match Specialty Impact summary)', () => {
  it('returns zeroed totals and empty highlights for empty or non-specialty events', () => {
    const res = buildSpecialtyImpact(
      [mkEvent({ id: 'plain', minute: 12 })],
      { rosterById, homeTeamId, awayTeamId, locale: 'zh' },
    );
    expect(res.highlights).toHaveLength(0);
    expect(res.home).toEqual({ total: 0, proactive: 0, decisive: 0, counter: 0, negative: 0 });
    expect(res.away).toEqual({ total: 0, proactive: 0, decisive: 0, counter: 0, negative: 0 });
  });

  it('attributes GK save and combo/counter/negative events to the right side via player roster sets', () => {
    const homePlayerIds = new Set([10, 11]);
    const awayPlayerIds = new Set([20, 21]);

    const events: MatchEvent[] = [
      mkEvent({
        id: 'ev-combo',
        minute: 18,
        type: 'goal',
        typeName: 'goal',
        teamId: homeTeamId,
        playerId: 11,
        specialtyContributions: [
          {
            playerId: 10,
            specialtyCode: 'PLAYMAKER',
            tier: 'GOLD',
            effectKey: 'combo_through_run',
            multiplier: 1.0,
            role: 'assister',
            isPrimary: true,
            kind: 'combo',
            scenarioCode: 'COMBO_THROUGH_RUN',
            partnerPlayerId: 11,
          },
          {
            playerId: 11,
            specialtyCode: 'SPEEDSTER',
            tier: 'SILVER',
            effectKey: 'combo_through_run',
            multiplier: 1.0,
            role: 'shooter',
            isPrimary: false,
            kind: 'combo',
            scenarioCode: 'COMBO_THROUGH_RUN',
          },
        ],
      }),
      mkEvent({
        // Home takes the shot (`teamId: homeTeamId`), but Away GK 20 makes the MIRACLE_SAVE!
        id: 'ev-save',
        minute: 42,
        type: 'save',
        typeName: 'save',
        teamId: homeTeamId,
        isHome: true,
        playerId: 11,
        specialtyContributions: [
          {
            playerId: 20,
            specialtyCode: 'WALL',
            tier: 'GOLD',
            effectKey: 'gk_save',
            multiplier: 1.0,
            role: 'gk',
            isPrimary: true,
            kind: 'override',
            scenarioCode: 'MIRACLE_SAVE',
            decisive: true,
          },
        ],
      }),
      mkEvent({
        id: 'ev-counter',
        minute: 61,
        type: 'turnover',
        typeName: 'turnover',
        teamId: awayTeamId,
        isHome: false,
        specialtyContributions: [
          {
            playerId: 21,
            specialtyCode: 'TACKLER',
            tier: 'SILVER',
            effectKey: 'clean_intercept_counter',
            multiplier: 1.0,
            role: 'tackler',
            isPrimary: true,
            kind: 'counter',
            scenarioCode: 'CLEAN_INTERCEPT_COUNTER',
          },
        ],
      }),
      mkEvent({
        id: 'ev-neg',
        minute: 78,
        type: 'turnover',
        typeName: 'turnover',
        teamId: homeTeamId,
        isHome: true,
        playerId: 11,
        specialtyContributions: [
          {
            playerId: 11,
            specialtyCode: 'SPEEDSTER',
            tier: 'BRONZE',
            effectKey: 'heavy_touch_slip',
            multiplier: 1.0,
            role: 'attacker',
            isPrimary: true,
            kind: 'negative',
            scenarioCode: 'HEAVY_TOUCH_SLIP',
            isNegative: true,
          },
        ],
      }),
    ];

    const res = buildSpecialtyImpact(events, {
      rosterById,
      homePlayerIds,
      awayPlayerIds,
      homeTeamId,
      awayTeamId,
      locale: 'zh',
    });

    expect(res.home).toEqual({ total: 2, proactive: 1, decisive: 0, counter: 0, negative: 1 });
    expect(res.away).toEqual({ total: 2, proactive: 0, decisive: 1, counter: 1, negative: 0 });
    expect(res.highlights).toHaveLength(4);

    expect(res.highlights[0]).toMatchObject({
      minute: 18,
      side: 'home',
      playerName: '张三',
      code: 'PLAYMAKER',
      partnerCode: 'SPEEDSTER',
      partnerName: '李四',
      badgeText: '致命连线',
    });
    expect(res.highlights[1]).toMatchObject({
      minute: 42,
      side: 'away',
      playerName: '王五',
      code: 'WALL',
      badgeText: '极限神扑',
    });
    expect(res.highlights[2]).toMatchObject({
      minute: 61,
      side: 'away',
      playerName: '赵六',
      kind: 'counter',
    });
    expect(res.highlights[3]).toMatchObject({
      minute: 78,
      side: 'home',
      isNegative: true,
      badgeText: '停球失误',
    });
  });

  it('falls back to flipping defensive role side on save events when player ID sets are omitted', () => {
    const res = buildSpecialtyImpact(
      [
        mkEvent({
          id: 'ev-save-fallback',
          minute: 55,
          type: 'save',
          typeName: 'save',
          teamId: homeTeamId,
          isHome: true,
          specialtyContributions: [
            {
              playerId: 999,
              specialtyCode: 'COMPOSED',
              tier: 'SILVER',
              effectKey: 'gk_save',
              multiplier: 1.0,
              role: 'gk',
              isPrimary: true,
              kind: 'override',
              scenarioCode: 'CLUTCH_GK_SAVE',
              decisive: true,
            },
          ],
        }),
      ],
      { rosterById, homeTeamId, awayTeamId, locale: 'en' },
    );
    expect(res.away.decisive).toBe(1);
    expect(res.highlights[0].specialtyLabel).toBe('Composed');
    expect(res.highlights[0].badgeText).toBe('Clutch Save');
  });
});
