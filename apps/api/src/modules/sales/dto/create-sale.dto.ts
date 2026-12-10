import { Type, Transform } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsMongoId,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  IsUUID,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { PaymentMethod, PaymentStatus } from '@medicore/shared-types';
import { toPrice, toMoney, toWhole } from '../../../common/money/whole-amount';

export class ManualBatchAllocationDto {
  @IsString()
  batchId: string;

  @IsNumber()
  @IsPositive()
  quantity: number;
}

export class CreateSaleItemDto {
  @IsMongoId()
  productId: string;

  // 0 is allowed so a line can be bonus only; planItems rejects a line with neither quantity nor bonus.
  @IsNumber()
  @Min(0)
  quantity: number;

  @IsNumber()
  @Min(0)
  @IsOptional()
  bonusQuantity?: number;

  @IsNumber()
  @Min(0)
  @IsOptional()
  @Transform(toPrice)
  unitPrice?: number;

  @IsNumber()
  @Min(0)
  @Max(100)
  @IsOptional()
  discountPercent?: number;

  @IsNumber()
  @Min(0)
  @Max(100)
  @IsOptional()
  taxPercent?: number;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ManualBatchAllocationDto)
  @IsOptional()
  manualAllocations?: ManualBatchAllocationDto[];

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ManualBatchAllocationDto)
  @IsOptional()
  bonusManualAllocations?: ManualBatchAllocationDto[];
}

export class CreateSaleDto {
  @IsMongoId()
  @IsOptional()
  branchId?: string;

  /** Book the sale for another Order Booker (admins only); defaults to the caller. */
  @IsMongoId()
  @IsOptional()
  orderBookerId?: string;

  @IsString()
  @IsOptional()
  customerId?: string;

  @IsEnum(PaymentMethod)
  paymentMethod: PaymentMethod;

  @IsEnum(PaymentStatus)
  @IsOptional()
  paymentStatus?: PaymentStatus;

  @IsNumber()
  @Min(0)
  @IsOptional()
  @Transform(toWhole)
  amountPaid?: number;

  /** Pay (part of) the invoice from the customer's advance; the server works out how much. */
  @IsBoolean()
  @IsOptional()
  applyAdvance?: boolean;

  @IsDateString()
  @IsOptional()
  saleDate?: string;

  @IsString()
  @IsOptional()
  notes?: string;

  @IsString()
  @IsOptional()
  paymentTerms?: string;

  /** May be empty when delivery challans are given; the service refuses a sale with no lines at all. */
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateSaleItemDto)
  items: CreateSaleItemDto[];

  /** Open delivery challans of this customer to put into the sale (their stock is already out). */
  @IsArray()
  @IsString({ each: true })
  @IsOptional()
  deliveryChallanIds?: string[];

  /** Lets an offline client replay this request safely: the same value returns the sale already created. */
  @IsUUID()
  @IsOptional()
  clientOpId?: string;
}
