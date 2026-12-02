import { IsBoolean, IsNumber, Max, Min } from 'class-validator';

export class UpdateBranchCpConfigDto {
  @IsBoolean()
  enabled: boolean;

  @IsNumber()
  @Min(0)
  @Max(100)
  percent: number;
}
