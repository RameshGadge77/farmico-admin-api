import {
  IsNotEmpty,
  IsOptional,
  IsString,
  IsNumber,
  Min,
  IsEnum,
  IsArray,
  IsUrl,
} from 'class-validator';
import { PaginationDto } from '../../common/pagination.dto';
import {
  PackagingType,
  QualityType,
  Category,
} from '../schemas/product.schema';

export class ProductDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsNumber()
  @Min(1)
  lowestTradeableUnit: number;

  @IsEnum(PackagingType)
  @IsNotEmpty()
  packagingType: PackagingType;

  @IsEnum(Category)
  @IsNotEmpty()
  category: Category;

  @IsEnum(QualityType)
  @IsNotEmpty()
  qualityType: QualityType;

  @IsArray()
  @IsOptional()
  @IsUrl({}, { each: true })
  images?: string[];
}

export class ProductFilterDto extends PaginationDto {
  @IsString()
  @IsOptional()
  search?: string;

  @IsEnum(Category)
  @IsOptional()
  category?: Category;

  @IsEnum(PackagingType)
  @IsOptional()
  packagingType?: PackagingType;

  @IsEnum(QualityType)
  @IsOptional()
  qualityType?: QualityType;
}
