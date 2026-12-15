import { IsIn } from 'class-validator';

export class UpdateBranchPaymentModeDto {
  @IsIn(['INVOICE_WISE', 'LUMP_SUM'])
  mode: 'INVOICE_WISE' | 'LUMP_SUM';
}
