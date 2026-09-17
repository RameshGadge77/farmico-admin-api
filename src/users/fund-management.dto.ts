import { Transform, Type } from 'class-transformer';
import {
  IsNumber,
  IsString,
  IsOptional,
  Min,
  IsIn,
  IsPositive,
  MaxLength,
  IsEmail,
  IsBoolean,
  IsArray,
} from 'class-validator';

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

  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  @Min(0.01, { message: 'Allotted amount must be greater than 0' })
  allottedAmount?: number;

  @IsString()
  @IsOptional()
  @MaxLength(500)
  adminComments?: string;
}

export class UpsertFundLeadFormDto {
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsOptional()
  @IsString()
  @MaxLength(150)
  name?: string;

  @Transform(({ value }) =>
    typeof value === 'string' && value.trim() ? value.trim() : undefined,
  )
  @IsOptional()
  @IsString()
  @MaxLength(32)
  phoneNumber?: string;

  @Transform(({ value }) =>
    typeof value === 'string' && value.trim()
      ? value.trim().toLowerCase()
      : undefined,
  )
  @IsOptional()
  @IsEmail({}, { message: 'Please provide a valid email address.' })
  @MaxLength(200)
  email?: string;

  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim() : '',
  )
  @IsOptional()
  @IsString()
  @MaxLength(120)
  city?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @MaxLength(200, { each: true })
  productsInterested?: string[];

  @IsOptional()
  @IsBoolean()
  interestedInTradeFinance?: boolean | null;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  /** When true, create an in-app/push acknowledgment for a marketplace enquiry. */
  @IsOptional()
  @IsBoolean()
  acknowledgeEnquiry?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  enquiryRequestType?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  enquiryProduct?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  enquiryLocation?: string;

  /** Canonical enquiry intent for duplicate checks. */
  @IsOptional()
  @IsIn(['buy', 'sell', 'inquire'])
  enquiryRequestIntent?: 'buy' | 'sell' | 'inquire';

  @IsOptional()
  @IsString()
  @MaxLength(64)
  enquiryProductId?: string;
}
