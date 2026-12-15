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
  ValidateNested,
} from 'class-validator';
import { InvoiceType, PartyType, PaymentMethod } from '@medicore/shared-types';
import { toWhole } from '../../../common/money/whole-amount';

export class CreatePaymentAllocationDto {
  @IsEnum(InvoiceType)
  invoiceType: InvoiceType;

  @IsString()
  invoiceId: string;

  @IsNumber()
  @IsPositive()
  @Transform(toWhole)
  amount: number;
}

export class CreatePaymentDto {
  @IsMongoId()
  @IsOptional()
  branchId?: string;

  @IsEnum(PartyType)
  partyType: PartyType;

  @IsString()
  partyId: string;

  @IsNumber()
  @IsPositive()
  @Transform(toWhole)
  amount: number;

  @IsEnum(PaymentMethod)
  method: PaymentMethod;

  @IsString()
  accountId: string;

  /** Used by the lump-sum Bulk Purchase Receipt: apply to the vendor's open bills oldest first whatever the branch mode. */
  @IsOptional()
  @IsBoolean()
  lumpSum?: boolean;

  @IsDateString()
  @IsOptional()
  paymentDate?: string;

  @IsString()
  @IsOptional()
  reference?: string;

  @IsString()
  @IsOptional()
  notes?: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreatePaymentAllocationDto)
  @IsOptional()
  allocations?: CreatePaymentAllocationDto[];
}
