import {
  IsMongoId,
  IsString,
  IsNotEmpty,
  IsNumber,
  Min,
  IsEnum,
  IsObject,
  IsOptional,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

class AddressDto {
  @IsString()
  @IsNotEmpty()
  line1: string;

  @IsString()
  @IsOptional()
  line2?: string;

  @IsString()
  @IsNotEmpty()
  city: string;

  @IsString()
  @IsOptional()
  state?: string;

  @IsString()
  @IsNotEmpty()
  country: string;

  @IsString()
  @IsOptional()
  postalCode?: string;
}

export class CreateDispatchDto {
  @IsMongoId()
  orderId: string;

  @IsMongoId()
  buyer: string;

  @IsEnum(['User', 'Admin'])
  buyerModel: string;

  @IsMongoId()
  seller: string;

  @IsEnum(['User', 'Admin'])
  sellerModel: string;

  @IsObject()
  @ValidateNested()
  @Type(() => AddressDto)
  deliveryAddress: AddressDto;

  @IsString()
  @IsNotEmpty()
  sku: string;

  @IsNumber()
  @Min(1)
  quantity: number;

  @IsNumber()
  price: number;
}

export class UpdateDispatchDto {
  @IsEnum(['pending', 'dispatched', 'delivered', 'cancelled'])
  @IsOptional()
  status?: string;

  @IsOptional()
  @IsNumber()
  price?: number;

  @IsOptional()
  @IsNumber()
  quantity?: number;

  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => AddressDto)
  deliveryAddress?: AddressDto;
}

export class DispatchFilterDto {
  @IsOptional()
  @IsMongoId()
  orderId?: string;

  @IsOptional()
  @IsMongoId()
  buyer?: string;

  @IsOptional()
  @IsMongoId()
  seller?: string;

  @IsOptional()
  @IsEnum(['pending', 'dispatched', 'delivered', 'cancelled'])
  status?: string;
}
