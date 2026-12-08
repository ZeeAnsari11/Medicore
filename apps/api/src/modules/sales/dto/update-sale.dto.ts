import { Type } from 'class-transformer';
import { IsArray, IsDateString, IsOptional, IsString, ValidateNested } from 'class-validator';
import { CreateSaleItemDto } from './create-sale.dto';

/** Editable fields of an unpaid sale. The invoice number, branch and payment fields never change. */
export class UpdateSaleDto {
  @IsString()
  @IsOptional()
  customerId?: string;

  @IsDateString()
  @IsOptional()
  saleDate?: string;

  @IsString()
  @IsOptional()
  notes?: string;

  @IsString()
  @IsOptional()
  paymentTerms?: string;

  /** The lines added or edited on this sale; lines that came from a delivery challan are not sent (they stay as they are). */
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateSaleItemDto)
  items: CreateSaleItemDto[];
}
