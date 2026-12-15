import { IsOptional, IsString, MaxLength } from 'class-validator';

export class UpdateBranchInvoiceNotesDto {
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  invoiceNotes?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  invoiceRemarks?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  invoiceNotes2?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  stampTitle?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  stampName?: string;
}
