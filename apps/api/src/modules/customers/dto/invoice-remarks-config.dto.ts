import { IsBoolean, IsMongoId } from 'class-validator';

export class InvoiceRemarksConfigDto {
  @IsMongoId()
  branchId!: string;

  @IsBoolean()
  enabled!: boolean;
}
