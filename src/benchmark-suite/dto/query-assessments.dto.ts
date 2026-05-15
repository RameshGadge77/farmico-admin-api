import { IsOptional, IsString } from 'class-validator';

export class QueryAssessmentsDto {
  @IsOptional()
  @IsString()
  commodityCode?: string;

  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @IsString()
  productListingId?: string;
}
