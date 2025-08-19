import { IsBoolean } from 'class-validator';

export class StockApprovalDto {
  @IsBoolean()
  stockApproved: boolean;
}
