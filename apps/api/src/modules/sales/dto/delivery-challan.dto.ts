import { Type } from 'class-transformer';
import { ArrayMinSize, IsArray, IsIn, IsMongoId, IsOptional, IsString, MaxLength, ValidateNested } from 'class-validator';
import { CreateSaleItemDto } from './create-sale.dto';

export class CreateDeliveryChallanDto {
  @IsMongoId()
  @IsOptional()
  branchId?: string;

  /** Book for another Order Booker (admins only); defaults to the caller. */
  @IsMongoId()
  @IsOptional()
  orderBookerId?: string;

  @IsString()
  customerId: string;

  @IsString()
  @MaxLength(500)
  @IsOptional()
  notes?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => CreateSaleItemDto)
  items: CreateSaleItemDto[];
}

export class ListDeliveryChallansQueryDto {
  @IsMongoId() @IsOptional() branchId?: string;
  @IsString() @IsOptional() customerId?: string;
  @IsIn(['OPEN', 'INVOICED', 'CANCELLED', 'ALL']) @IsOptional() status?: 'OPEN' | 'INVOICED' | 'CANCELLED' | 'ALL';
  @IsString() @IsOptional() @MaxLength(60) search?: string;
}

export class OpenChallansQueryDto {
  @IsMongoId() @IsOptional() branchId?: string;
  @IsString() customerId: string;
}
