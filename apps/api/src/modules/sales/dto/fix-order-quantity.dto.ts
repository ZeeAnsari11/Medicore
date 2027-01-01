import { IsInt, IsMongoId, IsOptional, Min } from 'class-validator';

export class FixOrderQuantityDto {
  @IsOptional()
  @IsMongoId()
  branchId?: string;

  /** Position of the line in the order (0 is the first line). */
  @IsInt()
  @Min(0)
  index: number;

  @IsInt()
  @Min(1)
  quantity: number;
}
