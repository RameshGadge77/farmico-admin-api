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
} from 'class-validator';
import { PaginationDto } from '../../common/pagination.dto';
import { Transform } from 'class-transformer';

export class CreateProductListingDto {
  @IsMongoId()
  @IsNotEmpty()
  productId: string;

  @Transform(({ value }) => parseInt(value, 10))
  @IsNumber()
  @Min(0)
  availableUnits: number;

  @Transform(({ value }) => parseFloat(value))
  @IsNumber()
  @Min(0)
  pricePerUnit: number;

  @IsString()
  @IsOptional()
  description?: string;

  @IsArray()
  @IsOptional()
  @IsUrl({}, { each: true })
  images?: string[];
}

export class UpdateProductListingDto {
  @IsNumber()
  @Min(0)
  @IsOptional()
  availableUnits?: number;

  @Transform(({ value }) => parseFloat(value))
  @IsNumber()
  @Min(0)
  @IsOptional()
  pricePerUnit?: number;

  @IsString()
  @IsOptional()
  description?: string;

  @IsArray()
  @IsOptional()
  @IsUrl({}, { each: true })
  images?: string[];

  @IsEnum(['active', 'inactive'])
  @IsOptional()
  status?: string;
}

export class ProductListingFilterDto extends PaginationDto {
  @IsMongoId()
  @IsOptional()
  productId?: string;

  @IsMongoId()
  @IsOptional()
  seller?: string;

  @IsEnum(['active', 'inactive'])
  @IsOptional()
  status?: string;
}
