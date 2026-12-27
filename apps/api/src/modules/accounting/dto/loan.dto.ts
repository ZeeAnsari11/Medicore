import { IsDateString, IsIn, IsMongoId, IsNumber, IsOptional, IsPositive, IsString, Min, MinLength } from 'class-validator';
import { Transform } from 'class-transformer';
import { toMoney } from '../../../common/money/whole-amount';

export class CreateLoanDto {
  @IsMongoId()
  @IsOptional()
  branchId?: string;

  @IsString()
  @MinLength(1)
  lender: string;

  @IsNumber()
  @IsPositive()
  @Transform(toMoney)
  principal: number;

  @IsDateString()
  @IsOptional()
  loanDate?: string;

  @IsIn(['CASH', 'BANK'])
  method: 'CASH' | 'BANK';

  @IsString()
  @IsOptional()
  notes?: string;
}

export class CreateLoanRepaymentDto {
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

/** Only the fields sent change. */
export class UpdateLoanDto {
  @IsString()
  @MinLength(1)
  @IsOptional()
  lender?: string;

  @IsNumber()
  @IsPositive()
  @IsOptional()
  @Transform(toMoney)
  principal?: number;

  @IsDateString()
  @IsOptional()
  loanDate?: string;

  @IsIn(['CASH', 'BANK'])
  @IsOptional()
  method?: 'CASH' | 'BANK';

  @IsString()
  @IsOptional()
  notes?: string;
}
