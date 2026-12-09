import {
  IsDateString,
  IsIn,
  IsMongoId,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  IsUUID,
  Min,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { toWhole } from '../../../common/money/whole-amount';

export class CreateBatchAdjustmentDto {
  @IsMongoId()
  productId: string;

  @IsMongoId()
  @IsOptional()
  branchId?: string;

  @IsString()
  batchNumber: string;

  @IsDateString()
  expiryDate: string;

  @IsIn(['add', 'subtract', 'set'])
  operation: 'add' | 'subtract' | 'set';

  @IsNumber()
  @IsPositive()
  quantity: number;

  @IsNumber()
  @Min(0)
  @IsOptional()
  @Transform(toWhole)
  purchasePrice?: number;

  @IsNumber()
  @Min(0)
  @IsOptional()
  @Transform(toWhole)
  sellingPrice?: number;

  @IsString()
  @IsOptional()
  reason?: string;

  /** Lets the offline PWA replay this request safely: the same value returns the batch already adjusted, once. */
  @IsUUID()
  @IsOptional()
  clientOpId?: string;
}
