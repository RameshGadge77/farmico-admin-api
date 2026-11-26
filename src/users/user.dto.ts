import {
  IsEmail,
  IsEnum,
  IsNotEmpty,
  IsString,
  IsOptional,
  MinLength,
  IsDateString,
  IsNumber,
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
  @MinLength(6)
  password: string;

  @IsEnum(['user', 'admin', 'super_admin'])
  role: string;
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

  @IsEmail()
  @IsOptional()
  email?: string;

  @IsString()
  @MinLength(6)
  @IsOptional()
  password?: string;

  @IsEnum(['user', 'admin', 'super_admin'])
  @IsOptional()
  role?: string;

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
