import {
  IsNotEmpty,
  IsOptional,
  IsString,
  IsNumber,
  Min,
  Max,
  IsMongoId,
  IsArray,
  IsUrl,
  IsDateString,
} from 'class-validator';
import { PaginationDto } from '../../common/pagination.dto';
import { Transform } from 'class-transformer';

const optionalTrimmedString = ({ value }: { value: unknown }) => {
  if (value === undefined || value === null) return undefined;
  const trimmed = `${value}`.trim();
  return trimmed === '' ? undefined : trimmed;
};

const optionalNumber = ({ value }: { value: unknown }) => {
  if (value === undefined || value === null || value === '') return undefined;
  const parsed = typeof value === 'number' ? value : parseFloat(`${value}`);
  return Number.isFinite(parsed) ? parsed : undefined;
};

export class ProductDto {
  @IsString()
  @IsOptional()
  @Transform(optionalTrimmedString)
  description?: string;

  @IsString()
  @IsNotEmpty({ message: 'Origin is required.' })
  @Transform(({ value }) => {
    if (value === undefined || value === null) return value;
    return `${value}`.trim();
  })
  origin: string;

  @Transform(({ value }) => {
    if (value === undefined || value === null || value === '') return value;
    const parsed = typeof value === 'number' ? value : parseFloat(`${value}`);
    return Number.isFinite(parsed) ? parsed : value;
  })
  @IsNumber({}, { message: 'Gross weight per unit must be a number.' })
  @Min(0, { message: 'Gross weight per unit must be 0 or greater.' })
  grossWeightPerUnit: number;

  @IsOptional()
  @Transform(optionalNumber)
  @IsNumber()
  @Min(0)
  @Max(100)
  apiPercent?: number;

  @IsNumber()
  @Min(1)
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
  @Transform(optionalTrimmedString)
  description?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty({ message: 'Origin is required.' })
  @Transform(({ value }) => {
    if (value === undefined || value === null) return value;
    const trimmed = `${value}`.trim();
    return trimmed === '' ? value : trimmed;
  })
  origin?: string;

  @IsOptional()
  @Transform(({ value }) => {
    if (value === undefined || value === null || value === '') return value;
    const parsed = typeof value === 'number' ? value : parseFloat(`${value}`);
    return Number.isFinite(parsed) ? parsed : value;
  })
  @IsNumber({}, { message: 'Gross weight per unit must be a number.' })
  @Min(0, { message: 'Gross weight per unit must be 0 or greater.' })
  grossWeightPerUnit?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  @Transform(optionalNumber)
  apiPercent?: number;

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

  @IsString()
  @IsOptional()
  partyName?: string;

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

  @IsString()
  @IsOptional()
  partyName?: string;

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

export class BulkUploadSKUsResponseDto {
  totalProcessed: number;
  successful: number;
  failed: number;
  skipped: number;
  dryRun?: boolean;
  errors: {
    row: number;
    receiptId?: string;
    productName?: string;
    partyName?: string;
    brandName?: string;
    error: string;
  }[];
  /** Unique stock product names that could not be matched to catalog products. */
  unmatchedProducts: {
    productName: string;
    commodityHint?: string;
    packQty?: number;
    packType?: string;
    qualityHint?: string;
    skuRowCount: number;
    error: string;
    sampleReceiptIds: string[];
  }[];
  /** Every stock row that did not result in a created SKU (failed match/validation). */
  notCreatedSKUs: {
    row: number;
    receiptId?: string;
    partyName?: string;
    brandName?: string;
    productName?: string;
    reason: string;
  }[];
  /** Rows skipped because Lot No. already exists (DB or earlier CSV row). */
  skippedSKUs: {
    row: number;
    receiptId?: string;
    partyName?: string;
    brandName?: string;
    productName?: string;
    reason: string;
  }[];
  createdSKUs: {
    skuId: string;
    receiptId: string;
    productId: string;
    storageUnit: string;
    partyName?: string;
    brandName?: string;
  }[];
}
