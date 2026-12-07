import { IsBoolean, IsInt, Max, Min } from 'class-validator';

export class UpdateBranchExpiryConfigDto {
  @IsBoolean()
  enabled: boolean;

  @IsInt()
  @Min(1)
  @Max(365)
  days: number;
}
