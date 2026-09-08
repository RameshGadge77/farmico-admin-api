import {
  IsNotEmpty,
  IsOptional,
  IsString,
  IsNumber,
  Min,
  IsMongoId,
  IsArray,
  IsUrl,
  IsDateString,
} from 'class-validator';
import { PaginationDto } from '../../common/pagination.dto';
import { Transform } from 'class-transformer';

export class ProductDto {
  @IsString()
  @IsOptional()
  @Transform(({ value }) => {
    if (value === undefined || value === null) {
      return undefined;
    }
    const trimmed = `${value}`.trim();
    return trimmed === '' ? undefined : trimmed;
  })
  description?: string;

  @IsNumber()
  @Min(1)
  @Transform(({ value }) => parseInt(value, 10))
  @Transform(({ value }) => parseInt(value, 10))
  lowestTradeableUnit: number;

  @IsMongoId()
  @IsNotEmpty()
  commodity: string;

  @IsMongoId()
  @IsNotEmpty()
  packagingUnit: string;

  @IsMongoId()
  @IsNotEmpty()
  category: string;

  @IsMongoId()
  @IsNotEmpty()
  qualityType: string;

  @IsArray()
  @IsOptional()
  @IsUrl({}, { each: true })
  images?: string[];

  @IsArray()
  @IsOptional()
  @IsUrl({}, { each: true })
  videos?: string[];

  @IsArray()
  @IsOptional()
  @IsUrl({}, { each: true })
  documents?: string[];
}

export class ProductFilterDto extends PaginationDto {
  @IsString()
  @IsOptional()
  search?: string;

  @IsString()
  @IsOptional()
  category?: string;

  @IsString()
  @IsOptional()
  commodity?: string;

  @IsString()
  @IsOptional()
  packagingUnit?: string;

  @IsString()
  @IsOptional()
  qualityType?: string;

  @IsString()
  @IsOptional()
  location?: string;

  @IsNumber()
  @IsOptional()
  @Transform(({ value }) => (value ? parseFloat(value) : undefined))
  @Min(0)
  minPrice?: number;

  @IsNumber()
  @IsOptional()
  @Transform(({ value }) => (value ? parseFloat(value) : undefined))
  @Min(0)
  maxPrice?: number;
}

export class UpdateProductDto {
  @IsOptional()
  @Transform(({ value }) => {
    if (value === undefined || value === null || value === '') {
      return undefined;
    }
    if (typeof value === 'string') {
      const num = parseInt(value, 10);
      if (isNaN(num)) {
        throw new Error('lowestTradeableUnit must be a valid number');
      }
      return num;
    }
    return value;
  })
  @IsNumber()
  @Min(1)
  lowestTradeableUnit?: number;

  @IsOptional()
  @IsString()
  @Transform(({ value }) => {
    if (value === undefined || value === null) {
      return undefined;
    }
    const trimmed = `${value}`.trim();
    return trimmed === '' ? undefined : trimmed;
  })
  description?: string;

  @IsOptional()
  @IsMongoId()
  commodity?: string;

  @IsOptional()
  @IsMongoId()
  packagingUnit?: string;

  @IsOptional()
  @IsMongoId()
  category?: string;

  @IsOptional()
  @IsMongoId()
  qualityType?: string;

  @IsOptional()
  @IsArray()
  @IsUrl({}, { each: true })
  images?: string[];

  @IsOptional()
  @IsArray()
  @IsUrl({}, { each: true })
  videos?: string[];

  @IsOptional()
  @IsArray()
  @IsUrl({}, { each: true })
  documents?: string[];
}

export class CreateSKUDto {
  @IsString()
  @IsNotEmpty()
  receiptId: string; // Can be any string, doesn't need to exist in receipts table

  @IsMongoId()
  @IsNotEmpty()
  productId: string;

  @IsMongoId()
  @IsNotEmpty()
  storageUnit: string; // Storage location for this SKU

  @IsString()
  @IsOptional()
  brandName?: string;

  @IsDateString()
  @IsOptional()
  bestBefore?: string;
}

export class UpdateSKUDto {
  @IsString()
  @IsOptional()
  receiptId?: string;

  @IsMongoId()
  @IsOptional()
  productId?: string;

  @IsMongoId()
  @IsOptional()
  storageUnit?: string;

  @IsString()
  @IsOptional()
  brandName?: string;

  @IsDateString()
  @IsOptional()
  bestBefore?: string;
}

export class BulkUploadProductsResponseDto {
  totalProcessed: number;
  successful: number;
  failed: number;
  errors: {
    row: number;
    commodity: string;
    error: string;
  }[];
  createdProducts: {
    id: string;
    name: string;
    commodity: string;
    category: string;
    packagingUnit: string;
    qualityType: string;
    lowestTradeableUnit: number;
  }[];
}
