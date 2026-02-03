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

  @Transform(({ value }) => parseInt(value, 10))
  @IsNumber()
  @Min(1)
  @IsOptional()
  quantity?: number; // Optional: specify quantity for this fragment listing
}
export class CreateListingFromReceiptDto2 {
  @IsString()
  @IsNotEmpty()
  receiptNumber: string;

  @Transform(({ value }) => parseInt(value, 10))
  @IsNumber()
  @Min(1)
  @IsOptional()
  quantity?: number; // Optional: specify quantity for this fragment listing
}

// Stage 1: Basic listing request (mandatory fields only)
export class CreateListingStage1Dto {
  @IsString()
  @IsNotEmpty()
  receiptId: string;

  @IsString()
  @IsNotEmpty()
  skuId: string;

  @Transform(({ value }) => parseInt(value, 10))
  @IsNumber()
  @Min(1)
  quantity: number; // Amount to be listed
}

// Stage 2: Media upload after Stage 1 approval
export class UpdateListingStage2Dto {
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
  @IsString({ each: true })
  documents?: string[];

  @IsString()
  @IsOptional()
  description?: string;

  @IsBoolean()
  @IsOptional()
  qualityCheck?: boolean;

  @IsDateString()
  @IsOptional()
  bestBefore?: string;
}

// Full DTO for backward compatibility
export class CreateProductListingDto {
  @IsMongoId()
  @IsNotEmpty()
  productId: string;

  @IsString()
  @IsNotEmpty()
  receiptId: string;

  @IsString()
  @IsNotEmpty()
  skuId: string;

  @IsMongoId()
  @IsNotEmpty()
  storageUnit: string;

  @Transform(({ value }) => parseInt(value, 10))
  @IsNumber()
  @Min(0)
  originalQuantity: number;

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

  @IsNumber()
  @Min(0)
  @IsOptional()
  listedQuantity?: number;

  @IsNumber()
  @Min(0)
  @IsOptional()
  soldQuantity?: number;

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

  @IsEnum(['active', 'inactive', 'fully_listed'])
  @IsOptional()
  status?: string;

  @IsBoolean()
  @IsOptional()
  fullyListed?: boolean;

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
  @IsString()
  @IsOptional()
  search?: string;

  @IsMongoId()
  @IsOptional()
  commodity?: string;

  @IsMongoId()
  @IsOptional()
  category?: string;

  @IsMongoId()
  @IsOptional()
  grade?: string;

  @IsString()
  @IsOptional()
  location?: string;

  @IsMongoId()
  @IsOptional()
  packagingType?: string;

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

  @IsMongoId()
  @IsOptional()
  productId?: string;

  @IsMongoId()
  @IsOptional()
  seller?: string;

  @IsEnum(['active', 'inactive'])
  @IsOptional()
  status?: string;

  @IsEnum(['pending', 'approved', 'rejected'])
  @IsOptional()
  approvalStatus?: string;

  @IsBoolean()
  @IsOptional()
  qualityCheck?: boolean;
}

export class ApproveListingDto {
  @IsMongoId()
  @IsNotEmpty()
  listingId: string;
}

export class RejectListingDto {
  @IsMongoId()
  @IsNotEmpty()
  listingId: string;

  @IsString()
  @IsNotEmpty()
  rejectionReason: string;
}

// Two-stage approval DTOs
export class ApproveListingStage1Dto {
  @IsMongoId()
  @IsNotEmpty()
  listingId: string;
}

export class RejectListingStage1Dto {
  @IsMongoId()
  @IsNotEmpty()
  listingId: string;

  @IsString()
  @IsNotEmpty()
  rejectionReason: string;
}

export class ApproveListingStage2Dto {
  @IsMongoId()
  @IsNotEmpty()
  listingId: string;
}

export class RejectListingStage2Dto {
  @IsMongoId()
  @IsNotEmpty()
  listingId: string;

  @IsString()
  @IsNotEmpty()
  rejectionReason: string;
}
