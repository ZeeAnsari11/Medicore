import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsInt, IsMongoId, IsNumber, IsOptional, Min, ValidateNested } from 'class-validator';
import { toWhole } from '../../../common/money/whole-amount';

export class OrderPriceLineDto {
  /** Position of the line in the order (0 is the first line). */
  @IsInt()
  @Min(0)
  index: number;

  @Transform(toWhole)
  @IsNumber()
  @Min(0)
  unitPrice: number;
}

export class UpdateOrderPricesDto {
  @IsOptional()
  @IsMongoId()
  branchId?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => OrderPriceLineDto)
  lines: OrderPriceLineDto[];
}
