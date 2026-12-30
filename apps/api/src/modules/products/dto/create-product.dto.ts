import { IsMongoId, IsNotEmpty, IsNumber, IsOptional, IsString, MaxLength, Min, MinLength } from 'class-validator';
import { Transform } from 'class-transformer';
import { formatPacking } from '@medicore/shared-types';
import { toPrice, toMoney } from '../../../common/money/whole-amount';

export class CreateProductDto {
  @IsMongoId()
  @IsOptional()
  branchId?: string;

  @IsString()
  @MinLength(2)
  name: string;

  @IsString()
  @IsNotEmpty()
  genericName: string;

  @IsMongoId()
  manufacturerId: string;

  @Transform(({ value }) => (value === '' ? undefined : value))
  @IsOptional()
  @IsMongoId()
  categoryId?: string;

  @IsString()
  @IsOptional()
  barcode?: string;

  @IsString()
  unit: string;

  @IsString()
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? formatPacking(value) : value))
  packing?: string;

  @IsString()
  @IsOptional()
  @MaxLength(500)
  description?: string;

  /** Prices are optional when a product is created (they default to 0 and are set later from Edit). */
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
