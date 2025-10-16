import {
  IsEmail,
  IsEnum,
  IsNotEmpty,
  IsString,
  IsOptional,
  MinLength,
} from 'class-validator';
import { PaginationDto } from '../common/pagination.dto';

// export class UserFilterDto extends PaginationDto {
//   @IsString()
//   @IsOptional()
//   search?: string;

//   @IsString()
//   @IsOptional()
//   status?: string;
// }

export class RegisterUserDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsEmail()
  @IsNotEmpty()
  email: string;

  @IsString()
  @MinLength(6)
  password: string;

  @IsString()
  @IsOptional()
  companyName?: string;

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
  companyName?: string;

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
  @IsEnum(['pending', 'approved', 'rejected'], { each: true })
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
