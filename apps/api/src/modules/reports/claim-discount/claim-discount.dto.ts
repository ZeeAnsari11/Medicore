import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsMongoId, IsOptional, IsString, Matches, MaxLength } from 'class-validator';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export class ClaimDiscountQueryDto {
  /** Business-time-zone calendar days, yyyy-mm-dd. */
  @Matches(DAY) from: string;
  @Matches(DAY) to: string;

  @IsOptional() @IsMongoId() branchId?: string;
  @IsOptional() @IsMongoId() manufacturerId?: string;
  @IsOptional() @IsMongoId() productId?: string;
  @IsOptional() @IsIn(['unclaimed', 'claimed', 'all']) status?: 'unclaimed' | 'claimed' | 'all';
}

export class ClaimDiscountExportQueryDto extends ClaimDiscountQueryDto {
  @IsIn(['pdf', 'xlsx']) format: 'pdf' | 'xlsx';
}

export class DiscountClaimExportQueryDto {
  @IsIn(['pdf', 'xlsx']) format: 'pdf' | 'xlsx';
  @IsOptional() @IsMongoId() branchId?: string;
}

export class CreateDiscountClaimDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(2000) @IsString({ each: true }) keys: string[];

  @IsOptional() @IsString() @MaxLength(300) note?: string;
}
