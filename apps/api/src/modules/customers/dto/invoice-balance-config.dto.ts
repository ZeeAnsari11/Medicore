import { IsBoolean, IsMongoId } from 'class-validator';

export class InvoiceBalanceConfigDto {
  @IsMongoId()
  branchId!: string;

  @IsBoolean()
  enabled!: boolean;
}
