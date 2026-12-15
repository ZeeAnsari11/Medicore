import { IsBoolean, IsMongoId, IsNumber, IsOptional, IsString, Min } from 'class-validator';
import { Transform } from 'class-transformer';
import { toMoney } from '../../../common/money/whole-amount';

/** Body of `POST /products/:productId/vendors` (the product comes from the path). */
export class AddProductVendorDto {
  @IsMongoId()
  vendorId: string;

  @IsString()
  @IsOptional()
  vendorSku?: string;

  /** Optional: left out, it is set from the CP of the first purchase from this vendor. */
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Transform(toMoney)
  purchasePrice?: number;

  @IsBoolean()
  @IsOptional()
  isPreferred?: boolean;
}

export class CreateVendorProductDto extends AddProductVendorDto {
  @IsMongoId()
  productId: string;
}
