import { ArrayMaxSize, ArrayMinSize, IsArray, IsInt, IsMongoId, IsOptional, Min } from 'class-validator';

export class RemoveOrderItemsDto {
  @IsOptional()
  @IsMongoId()
  branchId?: string;

  /** Positions of the lines to delete (0 is the first line). */
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @IsInt({ each: true })
  @Min(0, { each: true })
  indexes: number[];
}
