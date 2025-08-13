import {
  IsNotEmpty,
  IsOptional,
  IsString,
  IsNumber,
  Min,
  IsMongoId,
  IsArray,
  IsUrl,
} from 'class-validator';
import { PaginationDto } from '../../common/pagination.dto';
import { Transform } from 'class-transformer';

export class ProductDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsNumber()
  @Min(1)
  @Transform(({ value }) => parseInt(value, 10))
  lowestTradeableUnit: number;

  @IsMongoId()
  @IsNotEmpty()
  packagingType: string;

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
  category?: string;

  @IsString()
  @IsOptional()
  packagingType?: string;

  @IsString()
  @IsOptional()
  qualityType?: string;
}

export class UpdateProductDto {
  @IsOptional()
  @IsString()
  name?: string;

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
  packagingType?: string;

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
