import { BankruptcyEventKind } from '@goalxi/database';
import { buildBankruptcyMail } from './bankruptcy-mail.templates';

const baseContext = {
  teamName: 'GoalXI FC',
  season: 3,
  week: 11,
  balance: -1_000_000,
  debt: 1_000_000,
  expensesDue: 250_000,
  expensesPaid: 100_000,
  cooldownUntil: new Date('2026-01-08T00:00:00.000Z'),
};

describe('buildBankruptcyMail', () => {
  it('builds the English warning', () => {
    const mail = buildBankruptcyMail(
      BankruptcyEventKind.WARNING,
      baseContext,
      'en',
    );
    expect(mail.subject).toContain('Financial warning');
    expect(mail.body).toContain('GoalXI FC');
    expect(mail.body).toContain('season 3, week 11');
  });

  it('builds the Chinese critical warning', () => {
    const mail = buildBankruptcyMail(
      BankruptcyEventKind.CRITICAL,
      baseContext,
      'zh-CN',
    );
    expect(mail.subject).toContain('严重财务警告');
    expect(mail.body).toContain('第 3 赛季第 11 周');
    expect(mail.body).toContain('债务为 1,000,000');
  });

  it('includes the cooldown date in the bankruptcy notice', () => {
    const mail = buildBankruptcyMail(
      BankruptcyEventKind.BANKRUPTCY,
      baseContext,
      'en',
    );
    expect(mail.subject).toContain('Bankruptcy notice');
    expect(mail.body).toContain('2026-01-08');
    expect(mail.body).toContain('converted to a BOT team in place');
  });

  it('falls back to a dash when no cooldown date exists', () => {
    const mail = buildBankruptcyMail(
      BankruptcyEventKind.BANKRUPTCY,
      { ...baseContext, cooldownUntil: null },
      'zh',
    );
    expect(mail.body).toContain('—');
  });
});
