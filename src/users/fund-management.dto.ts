import {
  IsNumber,
  IsString,
  IsOptional,
  Min,
  IsIn,
  IsPositive,
  MaxLength,
  IsEmail,
} from 'class-validator';
import { Type } from 'class-transformer';

export class ApproveFundsDto {
  @IsString()
  userId: string;

  @IsNumber()
  @Type(() => Number)
  @Min(0.01, { message: 'Amount must be greater than 0' })
  amount: number;

  @IsOptional()
  @IsString()
  description?: string;
}

export class SetFundsDto {
  @IsString()
  userId: string;

  @IsNumber()
  @Type(() => Number)
  @Min(0, { message: 'Amount cannot be negative' })
  amount: number;

  @IsOptional()
  @IsString()
  description?: string;
}

export class DecreaseFundsDto {
  @IsString()
  userId: string;

  @IsNumber()
  @Type(() => Number)
  @Min(0.01, { message: 'Amount must be greater than 0' })
  amount: number;

  @IsOptional()
  @IsString()
  description?: string;
}

export class DecreaseMyFundsDto {
  @IsNumber()
  @Type(() => Number)
  @Min(0.01, { message: 'Amount must be greater than 0' })
  amount: number;

  @IsOptional()
  @IsString()
  description?: string;
}

export class FundTransactionDto {
  @IsString()
  userId: string;

  @IsNumber()
  @Type(() => Number)
  @Min(0.01)
  amount: number;

  @IsString()
  type: 'APPROVE' | 'RESERVE' | 'RELEASE' | 'SPEND' | 'REFUND';

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  orderId?: string;

  @IsOptional()
  @IsString()
  tradeId?: string;
}

export class RequestFundsDto {
  @IsNumber()
  @IsPositive()
  @Min(1)
  amount: number;

  @IsString()
  @IsOptional()
  @MaxLength(500)
  description?: string;

  @IsString()
  @IsOptional()
  @MaxLength(200)
  purpose?: string; // e.g., "trading", "investment", etc.
}

export class ProcessFundRequestDto {
  @IsString()
  requestId: string;

  @IsString()
  @IsIn(['APPROVED', 'REJECTED'])
  action: 'APPROVED' | 'REJECTED';

  @IsString()
  @IsOptional()
  @MaxLength(500)
  adminComments?: string;
}

export class UpsertFundLeadFormDto {
  @IsString()
  @MaxLength(150)
  name: string;

  @IsString()
  @MaxLength(32)
  phoneNumber: string;

  @IsEmail()
  @MaxLength(200)
  email: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;
}
