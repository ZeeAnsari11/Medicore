import { IsBoolean } from 'class-validator';

export class UpdateBranchPaidPurchaseEditDto {
  @IsBoolean()
  enabled: boolean;
}
