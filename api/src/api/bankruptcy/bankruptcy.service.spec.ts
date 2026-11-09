import { ErrorCode } from '@/constants/error-code.constant';
import { TeamFinancialStatus, UserOnboardingStatus } from '@goalxi/database';
import { ForbiddenException } from '@nestjs/common';
import { BankruptcyService } from './bankruptcy.service';

describe('BankruptcyService — financial status decisions', () => {
  const service = new BankruptcyService({} as any, {} as any, {} as any);
  const decide = (balance: number, capped: boolean, floorWeeks: number) =>
    (service as any).decideStatus(balance, capped, floorWeeks);

  it('keeps a positive balance healthy', () => {
    expect(decide(10_000, false, 0)).toBe(TeamFinancialStatus.HEALTHY);
  });

  it('warns below zero', () => {
    expect(decide(-1, false, 0)).toBe(TeamFinancialStatus.WARNING);
  });

  it('escalates to critical at the critical balance', () => {
    expect(decide(-500_000, false, 0)).toBe(TeamFinancialStatus.CRITICAL);
  });

  it('escalates to critical when this week was capped', () => {
    expect(decide(0, true, 0)).toBe(TeamFinancialStatus.CRITICAL);
  });

  it('declares bankruptcy after two consecutive floor weeks', () => {
    expect(decide(-1_000_000, true, 2)).toBe(TeamFinancialStatus.BANKRUPT);
  });
});

describe('BankruptcyService — claim cooldown', () => {
  const service = new BankruptcyService({} as any, {} as any, {} as any);

  it('rejects a claim while the cooldown is active', async () => {
    const bankruptcyUntil = new Date(Date.now() + 60_000);
    await expect(
      service.claimGuard({
        id: 'user-1',
        onboardingStatus: UserOnboardingStatus.BANKRUPT,
        bankruptcyUntil,
      } as any),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('allows a claim after the cooldown', async () => {
    await expect(
      service.claimGuard({
        id: 'user-1',
        onboardingStatus: UserOnboardingStatus.BANKRUPT,
        bankruptcyUntil: new Date(Date.now() - 60_000),
      } as any),
    ).resolves.toBeUndefined();
  });
});

describe('BankruptcyService — cooldown error code', () => {
  const service = new BankruptcyService({} as any, {} as any, {} as any);

  it('returns the E004 error code and deadline', async () => {
    const bankruptcyUntil = new Date(Date.now() + 60_000);
    try {
      await service.claimGuard({
        bankruptcyUntil,
      } as any);
      throw new Error('expected claimGuard to throw');
    } catch (error) {
      expect(error).toBeInstanceOf(ForbiddenException);
      expect((error as ForbiddenException).getResponse()).toEqual(
        expect.objectContaining({
          code: ErrorCode.E004,
          bankruptcyUntil,
        }),
      );
    }
  });
});
