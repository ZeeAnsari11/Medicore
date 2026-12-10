import { Type, Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsEnum,
  IsMongoId,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { PaymentMethod } from '@medicore/shared-types';
import { toMoney } from '../../../common/money/whole-amount';

export class CashPaymentRowDto {
  @IsString()
  invoiceId: string;

  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  @Transform(toMoney)
  amount: number;

  /** Written off with the customer's agreement so the invoice is settled. */
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Transform(toMoney)
  difference?: number;

  @IsOptional()
  @IsEnum(PaymentMethod)
  method?: PaymentMethod;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  reference?: string;
}

export class CreateCashPaymentDto {
  @IsOptional()
  @IsMongoId()
  branchId?: string;

  @IsUUID()
  batchId: string;

  @IsOptional()
  @IsDateString()
  date?: string;

  @IsEnum(PaymentMethod)
  method: PaymentMethod;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => CashPaymentRowDto)
  rows: CashPaymentRowDto[];
}
