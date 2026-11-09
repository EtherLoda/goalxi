import { BankruptcyEventKind } from '@goalxi/database';

export interface BankruptcyMailContext {
  teamName: string;
  season: number;
  week: number;
  balance: number;
  debt: number;
  expensesDue: number;
  expensesPaid: number;
  cooldownUntil?: Date | null;
}

function money(value: number): string {
  return value.toLocaleString('en-US');
}

function dateOnly(date: Date | null | undefined): string {
  return date ? date.toISOString().slice(0, 10) : '—';
}

function isZh(locale: string): boolean {
  return locale.toLowerCase().startsWith('zh');
}

export function buildBankruptcyMail(
  kind: BankruptcyEventKind,
  context: BankruptcyMailContext,
  locale: string,
): { subject: string; body: string } {
  const zh = isZh(locale);
  const base = {
    teamName: context.teamName,
    balance: money(context.balance),
    debt: money(context.debt),
    season: context.season,
    week: context.week,
    due: money(context.expensesDue),
    paid: money(context.expensesPaid),
    cooldown: dateOnly(context.cooldownUntil),
  };

  if (kind === BankruptcyEventKind.WARNING) {
    return zh
      ? {
          subject: `财务警告：${base.teamName}`,
          body: [
            `你的球队「${base.teamName}」在第 ${base.season} 赛季第 ${base.week} 周的余额为 ${base.balance}。`,
            `本周应发支出 ${base.due}，实际支付 ${base.paid}。`,
            '',
            '请通过减少支出、出售球员或争取收入来避免继续恶化。',
            '如果余额继续下降，球队将收到严重警告；连续两周触及债务下限会被强制转为 BOT 球队。',
          ].join('\n'),
        }
      : {
          subject: `Financial warning: ${base.teamName}`,
          body: [
            `Your club "${base.teamName}" finished season ${base.season}, week ${base.week} with a balance of ${base.balance}.`,
            `Expenses due: ${base.due}; paid: ${base.paid}.`,
            '',
            'Reduce spending, sell players, or generate income to stop the decline.',
            'A further decline triggers a critical warning; two consecutive weeks at the debt floor will convert the club to a BOT team.',
          ].join('\n'),
        };
  }

  if (kind === BankruptcyEventKind.CRITICAL) {
    return zh
      ? {
          subject: `严重财务警告：${base.teamName}`,
          body: [
            `你的球队「${base.teamName}」在第 ${base.season} 赛季第 ${base.week} 周的余额为 ${base.balance}，债务为 ${base.debt}。`,
            `本周应发支出 ${base.due}，实际支付 ${base.paid}。`,
            '',
            '球队已经进入严重财务危机。如果下一次周结算仍然触及债务下限，球队将立即破产并转为 BOT 球队。',
            '请立刻处理高薪球员、取消不必要的支出，或通过转会获得资金。',
          ].join('\n'),
        }
      : {
          subject: `Critical financial warning: ${base.teamName}`,
          body: [
            `Your club "${base.teamName}" finished season ${base.season}, week ${base.week} with a balance of ${base.balance} and debt of ${base.debt}.`,
            `Expenses due: ${base.due}; paid: ${base.paid}.`,
            '',
            'The club is in critical financial distress. If the next weekly settlement again hits the debt floor, it will be declared bankrupt and converted to a BOT team immediately.',
            'Act now: move high earners, cancel avoidable spending, or raise funds through transfers.',
          ].join('\n'),
        };
  }

  return zh
    ? {
        subject: `球队破产通知：${base.teamName}`,
        body: [
          `你的球队「${base.teamName}」在第 ${base.season} 赛季第 ${base.week} 周被判定破产。`,
          `最终余额 ${base.balance}，债务 ${base.debt}。`,
          `本周应发支出 ${base.due}，实际支付 ${base.paid}。`,
          '',
          '球队已原地转为 BOT 球队：保留队名、联赛、历史与当前积分榜，阵容、工作人员、财务、球迷和球场已重置。',
          `你可以在 ${base.cooldown} 之后重新认领一支球队。`,
          '在冷却结束前，你仍可以查看邮箱。',
        ].join('\n'),
      }
    : {
        subject: `Bankruptcy notice: ${base.teamName}`,
        body: [
          `Your club "${base.teamName}" was declared bankrupt after season ${base.season}, week ${base.week}.`,
          `Final balance: ${base.balance}; debt: ${base.debt}.`,
          `Expenses due: ${base.due}; paid: ${base.paid}.`,
          '',
          'The club has been converted to a BOT team in place: the name, league, history, and current standings are preserved; the squad, staff, finances, fans, and stadium have been reset.',
          `You may claim a new club after ${base.cooldown}.`,
          'Until then you can still use your mailbox.',
        ].join('\n'),
      };
}
