import {
  IsDateString,
  IsEnum,
  IsMongoId,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  IsUUID,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { PaymentMethod } from '@medicore/shared-types';
import { Transform } from 'class-transformer';
import { toMoney } from '../../../common/money/whole-amount';

export class CreateExpenseDto {
  @IsMongoId()
  @IsOptional()
  branchId?: string;

  /** The account to charge. Optional when `categoryId` is sent (that category's account is used). */
  @IsString({ message: 'Choose an expense category' })
  @ValidateIf((o: CreateExpenseDto) => !o.categoryId)
  expenseAccountId?: string;

  @IsString()
  @IsOptional()
  categoryId?: string;

  /** Must belong to `categoryId`. */
  @IsString()
  @IsOptional()
  subCategoryId?: string;

  @IsNumber()
  @IsPositive()
  @Transform(toMoney)
  amount: number;

  @IsDateString()
  @IsOptional()
  expenseDate?: string;

  @IsEnum(PaymentMethod)
  paymentMethod: PaymentMethod;

  @IsString()
  paymentAccountId: string;

  @IsMongoId()
  @IsOptional()
  vendorId?: string;

  @IsString()
  @MinLength(1)
  description: string;

  @IsString()
  @IsOptional()
  reference?: string;

  /** Lets the offline PWA replay this request safely: the same value returns the expense already created. */
  @IsUUID()
  @IsOptional()
  clientOpId?: string;
}
