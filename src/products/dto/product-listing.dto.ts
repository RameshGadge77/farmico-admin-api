import {
  IsString,
  IsNotEmpty,
  IsMongoId,
  IsNumber,
  Min,
  IsOptional,
  IsEnum,
  IsArray,
  IsUrl,
  IsDateString,
  IsBoolean,
} from 'class-validator';
import { PaginationDto } from '../../common/pagination.dto';
import { Transform } from 'class-transformer';

export class CreateListingFromReceiptDto {
  @IsString()
  @IsNotEmpty()
  receiptNumber: string;

  @IsMongoId()
  @IsOptional()
  sellerId?: string;
}
export class CreateListingFromReceiptDto2 {
  @IsString()
  @IsNotEmpty()
  receiptNumber: string;
}

export class CreateProductListingDto {
  @IsMongoId()
  @IsNotEmpty()
  productId: string;

  @IsMongoId()
  @IsNotEmpty()
  storageUnit: string;

  @Transform(({ value }) => parseInt(value, 10))
  @IsNumber()
  @Min(0)
  availableUnits: number;

  @IsString()
  @IsOptional()
  description?: string;

  @IsArray()
  @IsOptional()
  @IsUrl({}, { each: true })
  images?: string[];

  @IsArray()
  @IsOptional()
  @IsUrl({}, { each: true })
  videos?: string[];

  @IsBoolean()
  @IsOptional()
  qualityCheck?: boolean;

  @IsDateString()
  @IsOptional()
  bestBefore?: string;

  @IsArray()
  @IsOptional()
  @IsString({ each: true })
  documents?: string[];
}

export class UpdateProductListingDto {
  @IsMongoId()
  @IsOptional()
  storageUnit?: string;

  @IsNumber()
  @Min(0)
  @IsOptional()
  availableUnits?: number;

  @IsString()
  @IsOptional()
  description?: string;

  @IsArray()
  @IsOptional()
  @IsUrl({}, { each: true })
  images?: string[];

  @IsArray()
  @IsOptional()
  @IsUrl({}, { each: true })
  videos?: string[];

  @IsEnum(['active', 'inactive'])
  @IsOptional()
  status?: string;

  @IsBoolean()
  @IsOptional()
  qualityCheck?: boolean;

  @IsDateString()
  @IsOptional()
  bestBefore?: string;

  @IsArray()
  @IsOptional()
  @IsString({ each: true })
  documents?: string[];
}

export class ProductListingFilterDto extends PaginationDto {
  @IsMongoId()
  @IsOptional()
  productId?: string;

  @IsMongoId()
  @IsOptional()
  storageUnit?: string;

  @IsMongoId()
  @IsOptional()
  seller?: string;

  @IsEnum(['active', 'inactive'])
  @IsOptional()
  status?: string;

  @IsBoolean()
  @IsOptional()
  qualityCheck?: boolean;

  @IsDateString()
  @IsOptional()
  bestBefore?: string;

  @IsArray()
  @IsOptional()
  @IsString({ each: true })
  documents?: string[];
}
