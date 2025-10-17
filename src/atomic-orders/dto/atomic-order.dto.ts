import {
  IsMongoId,
  IsString,
  IsNumber,
  IsEnum,
  IsOptional,
  Min,
} from 'class-validator';
import { AtomicOrderStatus } from '../schemas/atomic-order.schema';

export class CreateAtomicOrderDto {
  @IsMongoId()
  tradeId: string;

  @IsMongoId()
  buyOrderId: string;

  @IsMongoId()
  sellOrderId: string;

  @IsMongoId()
  buyer: string;

  @IsEnum(['User', 'Admin'])
  buyerModel: string;

  @IsMongoId()
  seller: string;

  @IsEnum(['User', 'Admin'])
  sellerModel: string;

  @IsString()
  symbol: string;

  @IsNumber()
  @Min(0)
  quantity: number;

  @IsNumber()
  @Min(0)
  price: number;

  @IsString()
  storageUnit: string;

  @IsString()
  warehouseLocation: string;

  @IsOptional()
  @IsString()
  sellerWarehouse?: string;

  @IsOptional()
  @IsString()
  sellerStorageUnit?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  consolidatedFrom?: any[]; // Array of original allocation data for consolidated orders
}

export class UpdateAtomicOrderDto {
  @IsOptional()
  @IsEnum(AtomicOrderStatus)
  status?: AtomicOrderStatus;

  @IsOptional()
  @IsMongoId()
  dispatchId?: string;

  @IsOptional()
  @IsString()
  dispatchGroupId?: string;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class AtomicOrderFilterDto {
  @IsOptional()
  @IsEnum(AtomicOrderStatus)
  status?: AtomicOrderStatus;

  @IsOptional()
  @IsMongoId()
  seller?: string;

  @IsOptional()
  @IsMongoId()
  buyer?: string;

  @IsOptional()
  @IsString()
  symbol?: string;

  @IsOptional()
  @IsString()
  storageUnit?: string;

  @IsOptional()
  @IsString()
  warehouseLocation?: string;

  @IsOptional()
  @IsString()
  dispatchGroupId?: string;

  @IsOptional()
  @IsMongoId()
  tradeId?: string;
}

export class DispatchGroupDto {
  @IsString()
  warehouseLocation: string;

  @IsString()
  storageUnit: string;

  @IsOptional()
  @IsString()
  notes?: string;
}