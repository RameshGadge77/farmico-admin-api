import {
  IsString,
  IsNotEmpty,
  IsMongoId,
  IsNumber,
  Min,
  Max,
  IsOptional,
  IsEnum,
  IsArray,
  IsUrl,
  IsDateString,
  IsBoolean,
  ValidateNested,
  IsIn,
  MaxLength,
} from 'class-validator';
import { PaginationDto } from '../../common/pagination.dto';
import { Transform, Type } from 'class-transformer';
import {
  ListingBrokerSource,
  ListingTradeAssistanceMode,
  LotMetricVerificationStatus,
} from '../schemas/product-listing.schema';
import { ALL_LOT_ATTRIBUTE_KEYS } from '../lot-attributes.config';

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

/** External cold-storage listing create (skips Farmico/partner receipt flow). */
export class CreateListingExternalStage1Dto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  brandName: string;

  @Transform(({ value }) => {
    if (value === undefined || value === null || value === '') return undefined;
    const parsed = parseFloat(value as string);
    return Number.isFinite(parsed) ? parsed : undefined;
  })
  @IsNumber()
  @Min(1)
  quantity: number;

  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  facilityName: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  facilityAddress: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  facilityContact: string;
}

/** Seller-declared lot metric values (nested declared/verified preserved server-side). */
export class LotAttributeDeclaredValueDto {
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim() || undefined : value,
  )
  @IsString()
  @IsOptional()
  cropSeason?: string;

  @Transform(({ value }) => {
    if (value === undefined || value === null || value === '') return undefined;
    const parsed = parseFloat(value as string);
    return Number.isFinite(parsed) ? parsed : value;
  })
  @IsNumber()
  @Min(0)
  @Max(100)
  @IsOptional()
  moisturePercentage?: number;

  @Transform(({ value }) => {
    if (value === undefined || value === null || value === '') return undefined;
    const parsed = parseFloat(value as string);
    return Number.isFinite(parsed) ? parsed : value;
  })
  @IsNumber()
  @Min(0)
  @Max(100)
  @IsOptional()
  brokenDamagedPercentage?: number;

  @Transform(({ value }) => {
    if (typeof value !== 'string') return value;
    const normalized = value.trim().toUpperCase().replace(/[\s-]+/g, '_');
    if (normalized === 'IN_SHELL' || normalized === 'INSHELL') return 'IN_SHELL';
    if (normalized === 'KERNEL') return 'KERNEL';
    return value.trim() || undefined;
  })
  @IsIn(['KERNEL', 'IN_SHELL'])
  @IsOptional()
  kernelInShell?: 'KERNEL' | 'IN_SHELL';

  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim() || undefined : value,
  )
  @IsString()
  @IsOptional()
  sizeCount?: string;

  @Transform(({ value }) => {
    if (value === undefined || value === null || value === '') return undefined;
    const parsed = parseFloat(value as string);
    return Number.isFinite(parsed) ? parsed : value;
  })
  @IsNumber()
  @Min(0)
  @Max(100)
  @IsOptional()
  foreignMaterialPercentage?: number;
}

export class UpdateListingLotAttributesDto extends LotAttributeDeclaredValueDto {}

export class VerifyLotAttributeItemDto {
  @IsIn(ALL_LOT_ATTRIBUTE_KEYS)
  key: (typeof ALL_LOT_ATTRIBUTE_KEYS)[number];

  @Transform(({ value }) => {
    if (value === undefined || value === null || value === '') return undefined;
    if (typeof value === 'string') {
      const trimmed = value.trim();
      const asNumber = parseFloat(trimmed);
      if (Number.isFinite(asNumber) && /^-?\d+(\.\d+)?$/.test(trimmed)) {
        return asNumber;
      }
      return trimmed || undefined;
    }
    return value;
  })
  @IsOptional()
  value?: string | number;

  @IsEnum(LotMetricVerificationStatus)
  @IsOptional()
  status?: LotMetricVerificationStatus;

  @IsString()
  @IsOptional()
  note?: string;
}

export class VerifyListingLotAttributesDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => VerifyLotAttributeItemDto)
  attributes: VerifyLotAttributeItemDto[];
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
  /** Optional; path param is the listing id. Kept for older clients. */
  @IsMongoId()
  @IsOptional()
  listingId?: string;

  /** Required for external cold-storage listings: catalog product to allot. */
  @IsMongoId()
  @IsOptional()
  productId?: string;

  /** Required for external cold-storage listings: allotted quantity. */
  @Transform(({ value }) => {
    if (value === undefined || value === null || value === '') return undefined;
    const parsed = parseFloat(value as string);
    return Number.isFinite(parsed) ? parsed : undefined;
  })
  @IsNumber()
  @Min(1)
  @IsOptional()
  quantity?: number;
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
