import { IsDateString, IsIn, IsMongoId, IsNumber, IsOptional, IsString, Min, MinLength } from 'class-validator';
import { Transform } from 'class-transformer';
import { toMoney } from '../../../common/money/whole-amount';

export class CreateLenderDto {
  @IsMongoId()
  @IsOptional()
  branchId?: string;

  @IsString()
  @MinLength(1)
  name: string;
}

export class CreateLenderPaymentDto {
  /** The branch the lender belongs to (admins name it; a branch user's own branch is used). */
  @IsMongoId()
  @IsOptional()
  branchId?: string;

  @IsString()
  @MinLength(1)
  lender: string;

  @IsDateString()
  @IsOptional()
  date?: string;

  @IsNumber()
  @Min(0)
  @Transform(toMoney)
  principal: number;

  @IsNumber()
  @Min(0)
  @IsOptional()
  @Transform(toMoney)
  interest?: number;

  @IsIn(['CASH', 'BANK'])
  method: 'CASH' | 'BANK';

  @IsString()
  @IsOptional()
  notes?: string;
}

/** Edits a payment to a lender in place; only the fields sent change. */
export class UpdateLenderPaymentDto {
  @IsDateString()
  @IsOptional()
  date?: string;

  @IsNumber()
  @Min(0)
  @IsOptional()
  @Transform(toMoney)
  principal?: number;

  @IsNumber()
  @Min(0)
  @IsOptional()
  @Transform(toMoney)
  interest?: number;

  @IsIn(['CASH', 'BANK'])
  @IsOptional()
  method?: 'CASH' | 'BANK';

  @IsString()
  @IsOptional()
  notes?: string;
}
