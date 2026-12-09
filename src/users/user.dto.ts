import {
  IsEmail,
  IsEnum,
  IsNotEmpty,
  IsString,
  IsOptional,
  MinLength,
  IsDateString,
  IsNumber,
  ValidateIf,
} from 'class-validator';
import { PaginationDto } from '../common/pagination.dto';

export class RegisterUserDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsString()
  @IsOptional()
  fullName?: string;

  @IsDateString()
  @IsOptional()
  dateOfBirth?: Date;

  @IsString()
  @IsOptional()
  designation?: string;

  @IsString()
  @IsOptional()
  panNumber?: string;

  @IsString()
  @IsOptional()
  gstNumber?: string;

  @IsEmail()
  @IsNotEmpty()
  email: string;

  @IsString()
  @MinLength(6)
  password: string;

  @IsString()
  @IsOptional()
  companyName?: string;

  @IsString()
  @IsOptional()
  companyType?: string;

  @IsOptional()
  address?: {
    line1?: string;
    line2?: string;
    city?: string;
    state?: string;
    country?: string;
    postalCode?: string;
  };

  @IsString({ each: true })
  @IsOptional()
  documents?: string[];
}

export class UpdateInfoDto {
  @IsString()
  @IsOptional()
  name?: string;

  @IsString()
  @IsOptional()
  fullName?: string;

  @IsOptional()
  dateOfBirth?: Date;

  @IsString()
  @IsOptional()
  designation?: string;

  @IsString()
  @IsOptional()
  panNumber?: string;

  @IsString()
  @IsOptional()
  gstNumber?: string;

  @IsNumber()
  @IsOptional()
  aadharNumber?: number;

  @IsEmail()
  @IsOptional()
  email?: string;

  @IsString()
  @IsOptional()
  companyName?: string;

  @IsString()
  @IsOptional()
  companyType?: string;

  @IsOptional()
  address?: {
    line1?: string;
    line2?: string;
    city?: string;
    state?: string;
    country?: string;
    postalCode?: string;
  };

  @IsString({ each: true })
  @IsOptional()
  documents?: string[];
}

export class CreateUserDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsString()
  @IsOptional()
  fullName?: string;

  @IsDateString()
  @IsOptional()
  dateOfBirth?: Date;

  @IsString()
  @IsOptional()
  designation?: string;

  @IsString()
  @IsOptional()
  panNumber?: string;

  @IsString()
  @IsOptional()
  gstNumber?: string;

  @IsString()
  @IsOptional()
  companyName?: string;

  @IsString()
  @IsOptional()
  companyType?: string;

  @IsOptional()
  address?: {
    line1?: string;
    line2?: string;
    city?: string;
    state?: string;
    country?: string;
    postalCode?: string;
  };

  @IsString({ each: true })
  @IsOptional()
  documents?: string[];

  @IsEmail()
  @IsNotEmpty()
  email: string;

  @IsString()
  @IsOptional()
  phone?: string;

  @IsString()
  @MinLength(6)
  password: string;

  @IsEnum(['user', 'admin', 'super_admin'])
  role: string;

  @IsEnum(['basic', 'premium', 'enterprise', 'broker'])
  @IsOptional()
  licenseType?: string;
}

export class UpdateUserDto {
  @IsString()
  @IsOptional()
  name?: string;

  @IsString()
  @IsOptional()
  fullName?: string;

  @IsDateString()
  @IsOptional()
  dateOfBirth?: Date;

  @IsString()
  @IsOptional()
  designation?: string;

  @IsString()
  @IsOptional()
  panNumber?: string;

  @IsString()
  @IsOptional()
  gstNumber?: string;

  @ValidateIf((_, value) => value !== '' && value != null)
  @IsEmail()
  @IsOptional()
  email?: string;

  @IsString()
  @IsOptional()
  phone?: string;

  @ValidateIf((_, value) => value !== '' && value != null)
  @IsString()
  @MinLength(6)
  @IsOptional()
  password?: string;

  @IsEnum(['user', 'admin', 'super_admin'])
  @IsOptional()
  role?: string;

  /** Marketplace role via license: basic=Buyer, premium=Seller, enterprise=Buyer+Seller, broker=Broker */
  @IsEnum(['basic', 'premium', 'enterprise', 'broker'])
  @IsOptional()
  licenseType?: string;

  @IsString()
  @IsOptional()
  companyName?: string;

  @IsString()
  @IsOptional()
  companyType?: string;

  @IsOptional()
  address?: {
    line1?: string;
    line2?: string;
    city?: string;
    state?: string;
    country?: string;
    postalCode?: string;
  };

  @IsString({ each: true })
  @IsOptional()
  documents?: string[];
}

export class ApproveUserDto {
  @IsEnum(['approved', 'rejected'])
  status: 'approved' | 'rejected';

  @IsString()
  @IsOptional()
  rejectionReason?: string;
}

export class UserFilterDto extends PaginationDto {
  @IsString()
  @IsOptional()
  search?: string;

  @IsString()
  @IsOptional()
  @IsEnum(['admin', 'user', 'super_admin'], { each: true })
  role?: string;

  @IsString()
  @IsOptional()
  @IsEnum(['pending', 'approved', 'rejected', 'active', 'inactive'], {
    each: true,
  })
  status?: string;
}

export class BulkUploadResponseDto {
  totalProcessed: number;
  successful: number;
  failed: number;
  errors: {
    row: number;
    email: string;
    error: string;
  }[];
  createdUsers: {
    name: string;
    email: string;
    role: string;
    companyName?: string;
  }[];
}

export class ResetPasswordDto {
  @IsString()
  @IsNotEmpty()
  target: string;

  @IsString()
  @IsNotEmpty()
  type: string;

  @IsString()
  @MinLength(6)
  password: string;
}

export class DeleteAccountDto {
  @IsString()
  @IsNotEmpty()
  otp: string;

  @IsOptional()
  @IsString()
  actualOtp?: string;

  @IsOptional()
  @IsString()
  target?: string;

  @IsOptional()
  @IsEnum(['email', 'phone'])
  type?: 'email' | 'phone';
}
