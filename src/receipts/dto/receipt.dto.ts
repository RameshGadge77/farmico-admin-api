import {
  IsString,
  IsNumber,
  IsOptional,
  IsArray,
  ValidateNested,
  IsEnum,
  Min,
  IsMongoId,
} from 'class-validator';
import { Type } from 'class-transformer';

export class ReceiptItemDto {
  @IsMongoId()
  productListingId: string;

  @IsNumber()
  @Min(0.01)
  @Type(() => Number)
  quantity: number;

  @IsNumber()
  @Min(0.01)
  @Type(() => Number)
  pricePerUnit: number;

  @IsOptional()
  @IsString()
  description?: string;
}

export class CreateReceiptDto {
  @IsMongoId()
  userId: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ReceiptItemDto)
  items: ReceiptItemDto[];

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsEnum(['draft', 'confirmed'])
  status?: 'draft' | 'confirmed';
}

export class UpdateReceiptDto {
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ReceiptItemDto)
  items?: ReceiptItemDto[];

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsEnum(['draft', 'confirmed', 'cancelled'])
  status?: 'draft' | 'confirmed' | 'cancelled';
}

export class AddReceiptItemDto {
  @IsMongoId()
  productListingId: string;

  @IsNumber()
  @Min(0.01)
  @Type(() => Number)
  quantity: number;

  @IsNumber()
  @Min(0.01)
  @Type(() => Number)
  pricePerUnit: number;

  @IsOptional()
  @IsString()
  description?: string;
}

export class UpdateReceiptItemDto {
  @IsOptional()
  @IsNumber()
  @Min(0.01)
  @Type(() => Number)
  quantity?: number;

  @IsOptional()
  @IsNumber()
  @Min(0.01)
  @Type(() => Number)
  pricePerUnit?: number;

  @IsOptional()
  @IsString()
  description?: string;
}
