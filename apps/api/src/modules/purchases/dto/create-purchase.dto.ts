import { Type, Transform } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsIn,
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
import { PaymentStatus } from '@medicore/shared-types';
import { toPrice, toMoney, toWhole } from '../../../common/money/whole-amount';

export class CreatePurchaseItemDto {
  @IsMongoId()
  productId: string;

  @IsString()
  batchNumber: string;

  @IsDateString()
  expiryDate: string;

  @IsNumber()
  @IsPositive()
  quantity: number;

  /** Free units from the vendor: received into stock, not paid for. */
  @IsNumber()
  @Min(0)
  @IsOptional()
  bonusQuantity?: number;

  @IsNumber()
  @Min(0)
  @Transform(toPrice)
  purchasePrice: number;

  @IsNumber()
  @Min(0)
  @Transform(toPrice)
  sellingPrice: number;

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

  /** Edit only: the batch this line sits on today, so a changed batch number can move just the units still in stock. */
  // Batch ids are UUID strings, not Mongo ObjectIds.
  @IsString()
  @IsOptional()
  sourceBatchId?: string;
}

/** The purchase form's price popup: `updatePrices: false` keeps that product's current TP and CP; a product not listed is updated as usual. */
export class PurchasePriceUpdateDto {
  @IsMongoId()
  productId: string;

  @IsBoolean()
  updatePrices: boolean;
}

export class CreatePurchaseDto {
  @IsMongoId()
  @IsOptional()
  branchId?: string;

  @IsMongoId()
  vendorId: string;

  /** What the lines' rate is: TP (default) or CP. */
  @IsIn(['TP', 'CP'])
  @IsOptional()
  rateBasis?: 'TP' | 'CP';

  /** Both the CP and the TP were entered on each line (the Disc % is worked out from them): the invoice shows both. */
  @IsBoolean()
  @IsOptional()
  cpTpEntry?: boolean;

  @IsString()
  @IsOptional()
  vendorInvoiceNumber?: string;

  @IsDateString()
  @IsOptional()
  purchaseDate?: string;

  @IsString()
  @IsOptional()
  notes?: string;

  @IsString()
  @IsOptional()
  paymentTerms?: string;

  @IsEnum(PaymentStatus)
  @IsOptional()
  paymentStatus?: PaymentStatus;

  @IsNumber()
  @Min(0)
  @IsOptional()
  @Transform(toWhole)
  amountPaid?: number;

  /** Spend the vendor's unspent advance on this bill first (the form asks before saving). */
  @IsBoolean()
  @IsOptional()
  applyAdvance?: boolean;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => CreatePurchaseItemDto)
  items: CreatePurchaseItemDto[];

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PurchasePriceUpdateDto)
  @IsOptional()
  priceUpdates?: PurchasePriceUpdateDto[];

  /** Lets the offline PWA replay this request safely: the same value returns the purchase already created. */
  @IsUUID()
  @IsOptional()
  clientOpId?: string;
}
