import { Transform, Type } from 'class-transformer';
import { IsMongoId, IsDateString, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { PaymentStatus, ReturnStatus } from '@medicore/shared-types';
import { SALES_REPORT_COLUMN_KEYS } from '../sales-report-pdf';

export class ListSalesQueryDto {
  @IsOptional()
  @IsMongoId()
  branchId?: string;

  @IsOptional()
  @IsString()
  customerId?: string;

  /** Filter by Order Booker; ignored for users who can only see their own sales. */
  @IsOptional()
  @IsMongoId()
  orderBookerId?: string;

  /** A single status, or OUTSTANDING for UNPAID and PARTIAL together. */
  @IsOptional()
  @IsIn([...Object.values(PaymentStatus), 'OUTSTANDING'])
  paymentStatus?: PaymentStatus | 'OUTSTANDING';

  /** PARTIAL or FULL, or ANY for either. */
  @IsOptional()
  @IsIn([ReturnStatus.PARTIAL, ReturnStatus.FULL, 'ANY'])
  returnStatus?: ReturnStatus.PARTIAL | ReturnStatus.FULL | 'ANY';

  /** `true`: only invoices that have remarks (the sale's notes); `false`: only invoices without. */
  @IsOptional()
  @IsIn(['true', 'false'])
  hasRemarks?: 'true' | 'false';

  /** `true`: only invoices (partly) paid from the customer's advance. */
  @IsOptional()
  @IsIn(['true'])
  hasAdvance?: 'true';

  /** `true`: only invoices that contain delivery challan (DC) products. */
  @IsOptional()
  @IsIn(['true'])
  hasChallan?: 'true';

  /** Inclusive lower bound on saleDate (yyyy-mm-dd or ISO). */
  @IsOptional()
  @IsDateString()
  startDate?: string;

  /** Inclusive upper bound; a bare yyyy-mm-dd covers the whole day. */
  @IsOptional()
  @IsDateString()
  endDate?: string;

  /** Report PDF only: the columns to print (comma-separated Sales list column ids); absent = all. List-only ids (e.g. advance) are dropped. */
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.split(',').map((s) => s.trim()).filter((k) => SALES_REPORT_COLUMN_KEYS.includes(k)) : value,
  )
  @IsIn(SALES_REPORT_COLUMN_KEYS, { each: true })
  columns?: string[];

  /** Matches invoiceNumber. */
  @IsOptional()
  @IsString()
  @MaxLength(50)
  search?: string;

  /** Omit page and limit to get the unpaginated array (used by dropdowns on other pages). */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(500)
  limit?: number;
}
