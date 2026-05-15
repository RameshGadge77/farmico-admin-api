import {
  IsArray,
  ArrayMinSize,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  Matches,
} from 'class-validator';

export class CreateListingInputDto {
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{2,20}$/)
  commodityCode: string;

  @IsString()
  @IsNotEmpty()
  listingTitle: string;

  @IsArray()
  @ArrayMinSize(1)
  images: string[];

  @IsObject()
  observedParameters: Record<string, number>;

  @IsOptional()
  @IsObject()
  metadata?: Record<string, unknown>;
}
