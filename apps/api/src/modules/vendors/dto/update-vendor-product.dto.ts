import { IsBoolean, IsNumber, IsOptional, IsString, Min } from 'class-validator';
import { Transform } from 'class-transformer';
import { toWhole } from '../../../common/money/whole-amount';

export class UpdateVendorProductDto {
  @IsString()
  @IsOptional()
  vendorSku?: string;

  @IsNumber()
  @Min(0)
  @IsOptional()
  @Transform(toWhole)
  purchasePrice?: number;

  @IsBoolean()
  @IsOptional()
  isPreferred?: boolean;

  @IsBoolean()
  @IsOptional()
  isActive?: boolean;
}
