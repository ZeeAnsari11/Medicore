import { IsDateString, IsIn, IsMongoId, IsNumber, IsOptional, IsPositive, IsString, Min, MinLength } from 'class-validator';
import { Transform } from 'class-transformer';
import { toWhole } from '../../../common/money/whole-amount';

export class CreateLoanDto {
  @IsMongoId()
  @IsOptional()
  branchId?: string;

  @IsString()
  @MinLength(1)
  lender: string;

  @IsNumber()
  @IsPositive()
  @Transform(toWhole)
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
  @Transform(toWhole)
  principal: number;

  @IsNumber()
  @Min(0)
  @IsOptional()
  @Transform(toWhole)
  interest?: number;

  @IsIn(['CASH', 'BANK'])
  method: 'CASH' | 'BANK';

  @IsString()
  @IsOptional()
  notes?: string;
}
