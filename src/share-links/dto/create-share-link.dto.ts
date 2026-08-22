import { IsMongoId, IsOptional } from 'class-validator';

export class CreateShareLinkDto {
  @IsMongoId()
  productId: string;

  @IsOptional()
  @IsMongoId()
  listingId?: string;

  @IsOptional()
  @IsMongoId()
  commodityId?: string;
}
