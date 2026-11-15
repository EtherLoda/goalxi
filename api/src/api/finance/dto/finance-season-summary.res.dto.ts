import { ClassField, NumberField } from '@/decorators/field.decorators';
import { Exclude, Expose } from 'class-transformer';

/**
 * One completed season's financial totals, already reduced to positive
 * magnitudes by the orchestrator worker.
 */
@Exclude()
export class FinanceSeasonSummaryResDto {
  @NumberField()
  @Expose()
  season: number;

  @NumberField()
  @Expose()
  totalIncome: number;

  @NumberField()
  @Expose()
  totalExpense: number;

  @NumberField()
  @Expose()
  net: number;

  @NumberField()
  @Expose()
  ticketIncome: number;

  @NumberField()
  @Expose()
  sponsorship: number;

  @NumberField()
  @Expose()
  prizeMoney: number;

  @NumberField()
  @Expose()
  transferIn: number;

  @NumberField()
  @Expose()
  otherIncome: number;

  @NumberField()
  @Expose()
  wages: number;

  @NumberField()
  @Expose()
  staffExpenses: number;

  @NumberField()
  @Expose()
  youthTeam: number;

  @NumberField()
  @Expose()
  transferOut: number;

  @NumberField()
  @Expose()
  otherExpense: number;

  @ClassField(() => Date)
  @Expose()
  generatedAt: Date;
}
