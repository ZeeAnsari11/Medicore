import { IsMongoId, IsNumber, IsOptional, IsString, MaxLength, Min, MinLength } from 'class-validator';
import { Transform } from 'class-transformer';
import { formatPacking } from '@medicore/shared-types';
import { toPrice, toMoney } from '../../../common/money/whole-amount';

export class UpdateProductDto {
  @IsMongoId()
  @IsOptional()
  branchId?: string;

  @IsString()
  @MinLength(2)
  @IsOptional()
  name?: string;

  @IsString()
  @IsOptional()
  genericName?: string;

  @IsMongoId()
  @IsOptional()
  manufacturerId?: string;

  @Transform(({ value }) => (value === '' ? undefined : value))
  @IsOptional()
  @IsMongoId()
  categoryId?: string;

  @IsString()
  @IsOptional()
  barcode?: string;

  @IsString()
  @IsOptional()
  unit?: string;

  @IsString()
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? formatPacking(value) : value))
  packing?: string;

  @IsString()
  @IsOptional()
  @MaxLength(500)
  description?: string;

  @IsNumber()
  @Min(0)
  @IsOptional()
  @Transform(toPrice)
  tp?: number;

  @IsNumber()
  @Min(0)
  @IsOptional()
  @Transform(toPrice)
  cp?: number;

  @IsNumber()
  @Min(0)
  @IsOptional()
  @Transform(toMoney)
  rp?: number;

  @IsNumber()
  @Min(0)
  @IsOptional()
  minStockLevel?: number;
}
