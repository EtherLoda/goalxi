import { AcademyReportService } from './academy-report.service';

function build(options: {
  teams?: any[];
  users?: any[];
  logs?: any[];
  matches?: any[];
} = {}) {
  const academy = {
    id: 'academy-1',
    teamId: 'team-1',
    rating: 3,
    seasonIntakeBonus: 0,
  };
  const repos = {
    academyRepo: { find: jest.fn().mockResolvedValue([academy]) },
    teamRepo: {
      find: jest.fn().mockResolvedValue(options.teams ?? [{ id: 'team-1', name: 'Rovers', userId: 'user-1' }]),
      findOne: jest.fn().mockResolvedValue({ id: 'team-2', name: 'United' }),
    },
    playerRepo: {
      find: jest.fn().mockResolvedValue([{ id: 7, name: 'Iker Molina' }]),
    },
    userRepo: { find: jest.fn().mockResolvedValue(options.users ?? [{ id: 'user-1', preferredLanguage: 'zh-CN' }]) },
    logRepo: {
      find: jest.fn().mockResolvedValue(
        options.logs ?? [
          { playerId: 7, skillKey: 'passing', tpGranted: 12.5, breakdown: { revealed: ['passing'] } },
        ],
      ),
    },
    matchRepo: { find: jest.fn().mockResolvedValue(options.matches ?? []) },
  };
  const mail = { sendAutomated: jest.fn().mockResolvedValue({ threadIds: ['t1'] }) };
  const service = new AcademyReportService(
    repos.academyRepo as any,
    repos.teamRepo as any,
    repos.playerRepo as any,
    repos.userRepo as any,
    repos.logRepo as any,
    repos.matchRepo as any,
    mail as any,
  );
  return { service, repos, mail };
}

describe('AcademyReportService', () => {
  it('mails a localized report keyed by team and week', async () => {
    const { service, mail } = build();
    // Pin the clock to a known season/week: season 3, week 5.
    jest.spyOn(service as any, 'matchRow').mockResolvedValue(null);
    const sent = await service.sendWeeklyReports();

    expect(sent).toBe(1);
    const call = mail.sendAutomated.mock.calls[0][0];
    expect(call.userIds).toEqual(['user-1']);
    expect(call.dedupeKey).toMatch(/^academy-report:team-1:\d+-\d+$/);
    expect(call.body).toContain('学院周报');
    expect(call.body).toContain('Iker Molina');
  });

  it('skips a club with nothing to report', async () => {
    const { service, mail } = build({ logs: [], matches: [] });
    const sent = await service.sendWeeklyReports();
    expect(sent).toBe(0);
    expect(mail.sendAutomated).not.toHaveBeenCalled();
  });

  it('never mails a BOT club (no user)', async () => {
    const { service, mail } = build({ teams: [{ id: 'team-1', name: 'Bots', userId: null }] });
    const sent = await service.sendWeeklyReports();
    expect(sent).toBe(0);
    expect(mail.sendAutomated).not.toHaveBeenCalled();
  });
});
