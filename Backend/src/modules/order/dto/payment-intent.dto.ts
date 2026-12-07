// Backend/src/modules/order/dto/payment-intent.dto.ts
import { IsNumber, IsNotEmpty, Min } from 'class-validator';
import { Type } from 'class-transformer';

export class PaymentIntentDto {
  @IsNumber()
  @IsNotEmpty()
  @Min(175) // A Stripe minimuma HUF esetén 175 Ft
  @Type(() => Number)
  amount!: number;
}
