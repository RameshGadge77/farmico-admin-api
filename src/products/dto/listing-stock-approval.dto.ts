import { IsBoolean } from 'class-validator';

export class ListingStockApprovalDto {
  @IsBoolean()
  stockApproved: boolean;
}
