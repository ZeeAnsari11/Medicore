import { Transform } from 'class-transformer';
import { IsBoolean, IsDateString, IsMongoId, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class CreateCustomerDto {
  @IsString()
  @MinLength(2)
  name: string;

  /** Admins must name the branch; branch users are always pinned to their own. */
  @IsMongoId()
  @IsOptional()
  branchId?: string;

  @IsString()
  @IsOptional()
  phone?: string;

  /** Required with territory and city so every customer can be filtered and grouped on the supply reports. */
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  address: string;

  /** Printed on the supply summary; unique per tenant when set. */
  @IsString()
  @IsOptional()
  @MaxLength(40)
  code?: string;

  /** National Tax Number, printed on the customer's invoices when set. */
  @IsString()
  @IsOptional()
  @MaxLength(40)
  ntn?: string;

  /** Drug licence number, printed on the customer's invoices when set. */
  @IsString()
  @IsOptional()
  @MaxLength(60)
  licenseNumber?: string;

  @IsDateString()
  @IsOptional()
  licenseExpiry?: string;

  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  territory: string;

  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  city: string;

  @IsBoolean()
  @IsOptional()
  isDealer?: boolean;

  @IsBoolean()
  @IsOptional()
  showOutstandingOnInvoice?: boolean;

  @IsBoolean()
  @IsOptional()
  showRemarksOnInvoice?: boolean;

  /** Lets an offline client replay this request safely: the same value returns the customer already created. */
  @IsUUID()
  @IsOptional()
  clientOpId?: string;
}
