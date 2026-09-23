import {
  IsString,
  IsEnum,
  IsOptional,
  IsObject,
  IsArray,
  IsNumber,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

class GeoLocationDto {
  @IsEnum(['Point'])
  type: string = 'Point';

  @IsArray()
  @IsNumber({}, { each: true })
  coordinates: number[]; // [longitude, latitude]
}

class ManagerDto {
  @IsString()
  name: string;

  @IsOptional()
  @IsString()
  contactEmail?: string;

  @IsOptional()
  @IsString()
  contactNumber?: string;
}

class DispatchPartnerDto {
  @IsString()
  name: string;

  @IsOptional()
  @IsString()
  contactEmail?: string;

  @IsOptional()
  @IsString()
  contactNumber?: string;

  @IsOptional()
  @IsString()
  partnerId?: string;
}

class AddressDto {
  @IsString()
  line1: string;

  @IsOptional()
  @IsString()
  line2?: string;

  @IsString()
  city: string;

  @IsOptional()
  @IsString()
  state?: string;

  @IsString()
  country: string;

  @IsOptional()
  @IsString()
  postalCode?: string;
}

class CapacityDto {
  @IsEnum(['kg', 'liters', 'cubic_meters', 'units'])
  unit: string = 'units';

  @IsNumber()
  total: number;
}

class UtilizedStorageDto {
  @IsEnum(['kg', 'liters', 'cubic_meters', 'units'])
  unit: string = 'units';

  @IsNumber()
  @IsOptional()
  amount?: number = 0;
}

class SupportedSkuDto {
  @IsString()
  skuId: string;

  @IsOptional()
  @IsNumber()
  maxQuantity?: number;
}

export class CreateStorageUnitDto {
  @IsOptional()
  @IsString()
  storeId?: string;

  @IsString()
  name: string;

  @IsEnum(['warehouse', 'cold_storage'])
  type: string;

  @IsObject()
  @ValidateNested()
  @Type(() => AddressDto)
  address: AddressDto;

  @IsOptional()
  @IsString()
  contactEmail?: string;

  @IsOptional()
  @IsString()
  contactNumber?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => GeoLocationDto)
  geoLocation?: GeoLocationDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => ManagerDto)
  manager?: ManagerDto;

  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => CapacityDto)
  capacity?: CapacityDto;

  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => UtilizedStorageDto)
  utilizedStorage?: UtilizedStorageDto;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SupportedSkuDto)
  supportedSkus?: SupportedSkuDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => DispatchPartnerDto)
  dispatchPartners?: DispatchPartnerDto[];
}

export class UpdateStorageUnitDto {
  @IsOptional()
  @IsString()
  storeId?: string;

  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsEnum(['warehouse', 'cold_storage'])
  type?: string;

  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => AddressDto)
  address?: AddressDto;

  @IsOptional()
  @IsString()
  contactEmail?: string;

  @IsOptional()
  @IsString()
  contactNumber?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => GeoLocationDto)
  geoLocation?: GeoLocationDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => ManagerDto)
  manager?: ManagerDto;

  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => CapacityDto)
  capacity?: CapacityDto;

  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => UtilizedStorageDto)
  utilizedStorage?: UtilizedStorageDto;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SupportedSkuDto)
  supportedSkus?: SupportedSkuDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => DispatchPartnerDto)
  dispatchPartners?: DispatchPartnerDto[];
}
