import {
  buildMatchFrozenNames,
  hydrateEventNames,
  hydrateEventsNames,
  MatchFrozenNames,
  stripEventNames,
} from './match-event-names';

describe('match-event-names', () => {
  const names: MatchFrozenNames = buildMatchFrozenNames({
    homeTeamName: 'Mail Test FC B',
    awayTeamName: '惠州United',
    players: [
      [1, 'Wen Han'],
      [2, 'Giuseppe Giordano'],
      [3, 'Qing Zhao'],
      [4, 'Ming Song'],
      [5, 'Xin Xu'],
      [6, 'Bin Ye'],
    ],
    introEventData: {
      homeTeam: 'Mail Test FC B',
      awayTeam: '惠州United',
      homePlayers: [
        { id: 1, name: 'Wen Han', position: 'CFR' },
        { id: 4, name: 'Ming Song', position: 'CML' },
      ],
      awayPlayers: [
        { id: 2, name: 'Giuseppe Giordano', position: 'LB' },
        { id: 3, name: 'Qing Zhao', position: 'CML' },
      ],
    },
  });

  it('round-trips goal, save, and blocked miss events and cleans ffinalResult', () => {
    const goal = {
      typeName: 'goal',
      playerId: 2,
      relatedPlayerId: 3,
      isHome: false,
      data: {
        lane: 'left',
        playerName: 'Giuseppe Giordano',
        assistName: 'Qing Zhao',
        ffinalResult: 'goal',
        scoreAfterEvent: { home: 1, away: 3 },
        sequence: {
          attackType: 'DRIBBLE',
          midfieldBattle: {
            homeTeam: 'Mail Test FC B',
            awayTeam: '惠州United',
            winner: '惠州United',
            homeStrength: 330.97,
            awayStrength: 464.28,
          },
          attackPush: {
            success: true,
            attackingTeam: '惠州United',
            defendingTeam: 'Mail Test FC B',
            attackingPlayer: 'Giuseppe Giordano',
            attackingPlayerId: 2,
            defendingPlayer: 'Wen Han',
            defendingPlayerId: 1,
          },
          shot: {
            result: 'goal',
            shooter: 'Giuseppe Giordano',
            shooterId: 2,
            assist: 'Qing Zhao',
            assistId: 3,
            shotType: 'NORMAL',
          },
        },
      },
    };

    const strippedGoal = stripEventNames(goal, names);
    expect(strippedGoal).not.toHaveProperty('playerName');
    expect(strippedGoal).not.toHaveProperty('assistName');
    expect(strippedGoal).not.toHaveProperty('ffinalResult');
    expect(strippedGoal).not.toHaveProperty('result');
    const seq = strippedGoal.sequence as any;
    expect(seq.midfieldBattle).toEqual({
      winner: 'a',
      homeStrength: 330.97,
      awayStrength: 464.28,
    });
    expect(seq.attackPush).toEqual({
      success: true,
      attackingPlayerId: 2,
      defendingPlayerId: 1,
    });
    expect(seq.shot).toEqual({
      result: 'goal',
      shooterId: 2,
      assistId: 3,
      shotType: 'NORMAL',
    });

    const hydratedGoal = hydrateEventNames({ ...goal, data: strippedGoal }, names);
    expect((hydratedGoal.data as any).playerName).toBe('Giuseppe Giordano');
    expect((hydratedGoal.data as any).assistName).toBe('Qing Zhao');
    expect((hydratedGoal.data as any).sequence.midfieldBattle).toEqual(goal.data.sequence.midfieldBattle);
    expect((hydratedGoal.data as any).sequence.attackPush).toEqual(goal.data.sequence.attackPush);
    expect((hydratedGoal.data as any).sequence.shot).toEqual(goal.data.sequence.shot);

    // Blocked push with shot: null moves ffinalResult -> result
    const blocked = {
      typeName: 'miss',
      playerId: 1,
      isHome: true,
      data: {
        lane: 'center',
        playerName: 'Wen Han',
        ffinalResult: 'blocked',
        sequence: { shot: null },
      },
    };
    const strippedBlocked = stripEventNames(blocked, names);
    expect(strippedBlocked).not.toHaveProperty('ffinalResult');
    expect(strippedBlocked.result).toBe('blocked');
  });

  it('round-trips player_introduction, announcements, set pieces, turnover, cards, injury, and substitution', () => {
    const cases = [
      {
        typeName: 'player_introduction',
        data: {
          homeTeam: 'Mail Test FC B',
          awayTeam: '惠州United',
          homePlayers: [
            { id: 1, name: 'Wen Han', position: 'CFR' },
            { id: 4, name: 'Ming Song', position: 'CML' },
          ],
          awayPlayers: [
            { id: 2, name: 'Giuseppe Giordano', position: 'LB' },
            { id: 3, name: 'Qing Zhao', position: 'CML' },
          ],
        },
      },
      {
        typeName: 'weather_announcement',
        data: { homeTeam: 'Mail Test FC B', awayTeam: '惠州United', weather: 'Windy', weatherKey: 'windy' },
      },
      {
        typeName: 'attendance_announcement',
        data: { homeTeam: 'Mail Test FC B', awayTeam: '惠州United', attendance: 4421 },
      },
      {
        typeName: 'kickoff',
        data: { homeTeam: 'Mail Test FC B', awayTeam: '惠州United', period: 'first_half' },
      },
      {
        typeName: 'corner',
        playerId: 4,
        relatedPlayerId: 1,
        data: { takerId: 4, takerName: 'Ming Song', playerName: 'Ming Song', assistName: 'Wen Han', result: 'save', setPieceType: 'corner' },
      },
      {
        typeName: 'free_kick',
        playerId: 3,
        data: { takerId: 3, takerName: 'Qing Zhao', playerName: 'Qing Zhao', result: 'save', setPieceType: 'direct_free_kick' },
      },
      {
        typeName: 'turnover',
        relatedPlayerId: 2,
        data: { via: 'intercept', lane: 'right', assistName: 'Giuseppe Giordano', tacklerName: 'Giuseppe Giordano', defenderName: 'Giuseppe Giordano' },
      },
      {
        typeName: 'yellow_card',
        playerId: 3,
        data: { playerName: 'Qing Zhao' },
      },
      {
        typeName: 'red_card',
        playerId: 1,
        data: { reason: 'direct_red', playerName: 'Wen Han' },
      },
      {
        typeName: 'injury',
        playerId: 1,
        data: { playerName: 'Wen Han', injuryValue: 46, estimatedRecoveryDays: 6 },
      },
      {
        typeName: 'substitution',
        playerId: 6,
        data: { playerInId: 5, playerOutId: 6, playerInName: 'Xin Xu', playerOutName: 'Bin Ye', playerName: 'Bin Ye', reason: 'injury' },
      },
    ];

    for (const c of cases) {
      const stripped = stripEventNames(c, names);
      expect(stripped).not.toHaveProperty('playerName');
      expect(stripped).not.toHaveProperty('homeTeam');
      expect(stripped).not.toHaveProperty('awayTeam');
      expect(stripped).not.toHaveProperty('homePlayers');
      expect(stripped).not.toHaveProperty('awayPlayers');
      expect(stripped).not.toHaveProperty('tacklerName');
      expect(stripped).not.toHaveProperty('defenderName');
      expect(stripped).not.toHaveProperty('takerName');
      expect(stripped).not.toHaveProperty('playerInName');
      expect(stripped).not.toHaveProperty('playerOutName');

      const hydrated = hydrateEventNames({ ...c, data: stripped }, names);
      expect(hydrated.data).toEqual(c.data);
    }
  });

  it('spares unmatched names and does not touch snapshot events or null names', () => {
    const unknownPlayer = {
      typeName: 'yellow_card',
      playerId: 999999,
      data: { playerName: 'Mystery Player' },
    };
    expect(stripEventNames(unknownPlayer, names)).toEqual({ playerName: 'Mystery Player' });

    const snap = { typeName: 'snapshot', data: { h: { n: 'Mail Test FC B', ps: [] } } };
    expect(stripEventNames(snap, names)).toBe(snap.data);
    expect(hydrateEventNames(snap, names)).toBe(snap);

    const events = [{ typeName: 'kickoff', data: { period: 'first_half' } }];
    expect(hydrateEventsNames(events, null)).toBe(events);
  });
});
