import { NumberField } from '@/decorators/field.decorators';

export class PlaceBidReqDto {
  @NumberField({ int: true, min: 1 })
  amount: number;
}
