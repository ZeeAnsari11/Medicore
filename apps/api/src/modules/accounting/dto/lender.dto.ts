import { IsDateString, IsIn, IsNumber, IsOptional, IsString, Min, MinLength } from 'class-validator';

export class CreateLenderDto {
  @IsString()
  @MinLength(1)
  name: string;
}

export class CreateLenderPaymentDto {
  @IsString()
  @MinLength(1)
  lender: string;

  @IsDateString()
  @IsOptional()
  date?: string;

  @IsNumber()
  @Min(0)
  principal: number;

  @IsNumber()
  @Min(0)
  @IsOptional()
  interest?: number;

  @IsIn(['CASH', 'BANK'])
  method: 'CASH' | 'BANK';

  @IsString()
  @IsOptional()
  notes?: string;
}
