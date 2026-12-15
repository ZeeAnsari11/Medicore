import { Type, Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsInt,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';
import { toWhole } from '../../../common/money/whole-amount';

export class UpdateCashPaymentTransactionRowDto {
  /** Present for an existing entry of the transaction; absent for a new row. */
  @IsOptional()
  @IsString()
  entryId?: string;

  @IsString()
  invoiceId: string;

  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  @Transform(toWhole)
  amount: number;

  /** Difference written off with this entry. Omitted on an existing entry = keep the stored one; 0 takes it off. */
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Transform(toWhole)
  difference?: number;
}

export class UpdateCashPaymentTransactionDto {
  /** The version the client loaded; a newer stored version means someone else edited it (409). */
  @IsInt()
  @Min(1)
  expectedVersion: number;

  @IsOptional()
  @IsDateString()
  date?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => UpdateCashPaymentTransactionRowDto)
  rows: UpdateCashPaymentTransactionRowDto[];
}

export class UpdateLumpEntryDto {
  @IsString()
  vendorId: string;

  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  @Transform(toWhole)
  amount: number;

  @IsOptional()
  @IsString()
  reference?: string;
}

/** Edit of a lump-sum transaction: the full list of vendors and amounts it should now hold. */
export class UpdateLumpTransactionDto {
  @IsInt()
  @Min(1)
  expectedVersion: number;

  @IsOptional()
  @IsDateString()
  date?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => UpdateLumpEntryDto)
  entries: UpdateLumpEntryDto[];
}
