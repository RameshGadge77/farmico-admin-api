import {
  IsEnum,
  IsNotEmpty,
  IsString,
  IsOptional,
  IsNumber,
  Min,
} from 'class-validator';
import { LicenseType, LicenseStatus } from './license.schema';
import { PaginationDto } from '../common/pagination.dto';

export class CreateLicenseDto {
  @IsEnum(LicenseType)
  @IsNotEmpty()
  type: LicenseType;

  @IsNumber()
  @Min(0)
  price: number;

  @IsNumber()
  @Min(1)
  durationInMonths: number;

  @IsString()
  @IsOptional()
  documentUrl?: string;

  @IsString()
  @IsOptional()
  notes?: string;
}

export class UpdateLicenseDto {
  @IsEnum(LicenseType)
  @IsOptional()
  type?: LicenseType;

  @IsNumber()
  @Min(0)
  @IsOptional()
  price?: number;

  @IsNumber()
  @Min(1)
  @IsOptional()
  durationInMonths?: number;

  @IsString()
  @IsOptional()
  documentUrl?: string;

  @IsString()
  @IsOptional()
  notes?: string;

  @IsEnum(LicenseStatus)
  @IsOptional()
  status?: LicenseStatus;
}

export class LicenseFilterDto extends PaginationDto {
  @IsEnum(LicenseType)
  @IsOptional()
  type?: LicenseType;

  @IsEnum(LicenseStatus)
  @IsOptional()
  status?: LicenseStatus;

  @IsString()
  @IsOptional()
  userId?: string;
}

export class RenewLicenseDto {
  @IsNumber()
  @Min(1)
  newDurationInMonths: number;

  @IsString()
  @IsOptional()
  notes?: string;
}

export class AdminGrantLicenseDto {
  @IsString()
  @IsNotEmpty()
  userId: string;

  @IsEnum(LicenseType)
  @IsNotEmpty()
  type: LicenseType;

  @IsNumber()
  @Min(0)
  price: number;

  @IsNumber()
  @Min(1)
  durationInMonths: number;

  @IsString()
  @IsOptional()
  documentUrl?: string;

  @IsString()
  @IsOptional()
  notes?: string;
}

export class UpgradeLicenseDto {
  @IsEnum(LicenseType)
  @IsNotEmpty()
  type: LicenseType;

  @IsNumber()
  @Min(0)
  price: number;

  @IsNumber()
  @Min(1)
  durationInMonths: number;

  @IsString()
  @IsOptional()
  documentUrl?: string;

  @IsString()
  @IsOptional()
  notes?: string;
}
