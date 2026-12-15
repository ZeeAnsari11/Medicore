import { IsDateString, IsEnum, IsNumber, IsOptional, IsPositive, IsString, MinLength } from 'class-validator';
import { PaymentMethod } from '@medicore/shared-types';
import { Transform } from 'class-transformer';
import { toMoney } from '../../../common/money/whole-amount';

/** Only the fields sent change; the category and sub-category are sent together. */
export class UpdateExpenseDto {
  @IsString()
  @IsOptional()
  categoryId?: string;

  @IsString()
  @IsOptional()
  subCategoryId?: string;

  @IsNumber()
  @IsPositive()
  @Transform(toMoney)
  @IsOptional()
  amount?: number;

  @IsDateString()
  @IsOptional()
  expenseDate?: string;

  @IsEnum(PaymentMethod)
  @IsOptional()
  paymentMethod?: PaymentMethod;

  @IsString()
  @IsOptional()
  paymentAccountId?: string;

  @IsString()
  @MinLength(1)
  @IsOptional()
  description?: string;

  @IsString()
  @IsOptional()
  reference?: string;
}
