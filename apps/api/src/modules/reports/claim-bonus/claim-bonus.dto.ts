import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsMongoId, IsOptional, IsString, Matches, MaxLength } from 'class-validator';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export class ClaimBonusQueryDto {
  /** Business-time-zone calendar days, yyyy-mm-dd. */
  @Matches(DAY) from: string;
  @Matches(DAY) to: string;

  @IsOptional() @IsMongoId() branchId?: string;
  @IsOptional() @IsMongoId() manufacturerId?: string;
  @IsOptional() @IsMongoId() productId?: string;
  @IsOptional() @IsIn(['unclaimed', 'claimed', 'all']) status?: 'unclaimed' | 'claimed' | 'all';
}

export class ClaimBonusExportQueryDto extends ClaimBonusQueryDto {
  @IsIn(['pdf', 'xlsx']) format: 'pdf' | 'xlsx';
}

export class ClaimExportQueryDto {
  @IsIn(['pdf', 'xlsx']) format: 'pdf' | 'xlsx';
  @IsOptional() @IsMongoId() branchId?: string;
}

export class CreateBonusClaimDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(2000) @IsString({ each: true }) keys: string[];

  @IsOptional() @IsString() @MaxLength(300) note?: string;
}
