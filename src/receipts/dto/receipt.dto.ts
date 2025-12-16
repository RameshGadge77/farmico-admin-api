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
  productId: string;

  @IsNumber()
  @Min(0.01)
  @Type(() => Number)
  quantity: number;

  @IsMongoId()
  storageUnitId: string;
}

export class CreateReceiptDto {
  @IsOptional()
  @IsString()
  phoneNumber?: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ReceiptItemDto)
  items: ReceiptItemDto[];

  @IsOptional()
  @IsEnum(['draft', 'confirmed'])
  status?: 'draft' | 'confirmed';
}

export class UpdateReceiptDto {
  @IsOptional()
  @IsString()
  phoneNumber?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ReceiptItemDto)
  items?: ReceiptItemDto[];

  @IsOptional()
  @IsEnum(['draft', 'confirmed', 'cancelled'])
  status?: 'draft' | 'confirmed' | 'cancelled';
}

export class AddReceiptItemDto {
  @IsMongoId()
  productId: string;

  @IsNumber()
  @Min(0.01)
  @Type(() => Number)
  quantity: number;

  @IsMongoId()
  storageUnitId: string;
}

export class UpdateReceiptItemDto {
  @IsOptional()
  @IsMongoId()
  productId?: string;

  @IsOptional()
  @IsNumber()
  @Min(0.01)
  @Type(() => Number)
  quantity?: number;

  @IsOptional()
  @IsMongoId()
  storageUnitId?: string;
}
