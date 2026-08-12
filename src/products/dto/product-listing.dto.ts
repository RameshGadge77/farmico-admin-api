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
import {
  ListingBrokerSource,
  ListingTradeAssistanceMode,
} from '../schemas/product-listing.schema';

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
  @IsOptional()
  receiptId?: string;

  @IsString()
  @IsNotEmpty()
  skuId: string;

  @Transform(({ value }) => {
    if (value === undefined || value === null || value === '') return undefined
    const parsed = parseFloat(value as string)
    return Number.isFinite(parsed) ? parsed : undefined
  })
  @IsNumber()
  @Min(1)
  quantity: number; // Amount to be listed

  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim() || undefined : value,
  )
  @IsString()
  @IsOptional()
  origin?: string;

  @Transform(({ value }) => {
    if (value === undefined || value === null || value === '') return undefined
    const parsed = parseFloat(value as string)
    return Number.isFinite(parsed) ? parsed : undefined
  })
  @IsNumber()
  @Min(0)
  @IsOptional()
  grossWeightPerUnit?: number;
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

  @IsDateString()
  @IsOptional()
  bestBefore?: string;

  @IsArray()
  @IsOptional()
  @IsString({ each: true })
  documents?: string[];
}

export class UpdateListingTradeAssistanceDto {
  @IsEnum(ListingTradeAssistanceMode)
  tradeAssistanceMode: ListingTradeAssistanceMode;

  @IsEnum(ListingBrokerSource)
  @IsOptional()
  brokerSource?: ListingBrokerSource;

  @IsMongoId()
  @IsOptional()
  preferredBrokerId?: string;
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

  @IsString()
  @IsOptional()
  grade?: string;

  @IsString()
  @IsOptional()
  qualityGrade?: string;

  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  @IsOptional()
  certificateGenerated?: boolean;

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
}

export class ApproveListingDto {
  @IsMongoId()
  @IsNotEmpty()
  listingId: string;
}

export class RejectListingDto {
  @IsMongoId()
  @IsOptional()
  listingId?: string;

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
  @IsOptional()
  listingId?: string;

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
  @IsOptional()
  listingId?: string;

  @IsString()
  @IsNotEmpty()
  rejectionReason: string;
}

export class RemoveListingMediaDto {
  @IsEnum(['image', 'video', 'document'])
  @IsNotEmpty()
  mediaType: 'image' | 'video' | 'document';

  @IsString()
  @IsNotEmpty()
  mediaUrl: string;
}

export class BulkReplaceMediaItemResultDto {
  listingId: string;
  success: boolean;
  imagesReplaced?: number;
  videosReplaced?: number;
  error?: string;
}

export class BulkReplaceMediaResponseDto {
  totalProcessed: number;
  successful: number;
  failed: number;
  results: BulkReplaceMediaItemResultDto[];
}
