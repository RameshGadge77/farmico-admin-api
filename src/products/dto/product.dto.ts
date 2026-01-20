import {
  IsNotEmpty,
  IsOptional,
  IsString,
  IsNumber,
  Min,
  IsMongoId,
  IsArray,
  IsUrl,
  Matches,
} from 'class-validator';
import { PaginationDto } from '../../common/pagination.dto';
import { Transform } from 'class-transformer';

export class ProductDto {
  @IsString()
  @IsOptional()
  @Transform(({ value }) => {
    // If value is empty string or null/undefined, return undefined
    if (!value || value.trim() === '') {
      return undefined;
    }
    return value;
  })
  @Matches(/^[A-Z]{2,4}-\d{3,6}$/, {
    message:
      'SKU must be in format: XX-000 to XXXX-000000 (e.g., PR-001, RICE-100)',
    each: false,
  })
  sku?: string;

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
}

export class ProductFilterDto extends PaginationDto {
  @IsString()
  @IsOptional()
  search?: string;

  @IsString()
  @IsOptional()
  sku?: string;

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
}
