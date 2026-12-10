import { IsEnum, IsNumber, IsPositive, IsString } from 'class-validator';
import { InvoiceType } from '@medicore/shared-types';
import { Transform } from 'class-transformer';
import { toWhole } from '../../../common/money/whole-amount';

export class AllocatePaymentDto {
  @IsEnum(InvoiceType)
  invoiceType: InvoiceType;

  @IsString()
  invoiceId: string;

  @IsNumber()
  @IsPositive()
  @Transform(toWhole)
  amount: number;
}
