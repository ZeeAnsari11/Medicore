import { IsIn } from 'class-validator';

export class UpdateBranchSaleRateDto {
  @IsIn(['HIGHEST_TP', 'BATCH_WISE'])
  mode: 'HIGHEST_TP' | 'BATCH_WISE';
}
