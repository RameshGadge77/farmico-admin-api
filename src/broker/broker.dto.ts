import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

export class BrokerReferenceDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(256)
  name: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  phone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(256)
  relationshipOrContext?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  city?: string;
}

export class UpdateBrokerProfileDto {
  @IsOptional()
  @IsBoolean()
  kycCompleted?: boolean;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @MaxLength(128, { each: true })
  taggedCities?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @MaxLength(128, { each: true })
  commoditySpecializations?: string[];

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(120)
  yearsInMarket?: number;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  businessDetailsSummary?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  gstNumber?: string;

  @IsOptional()
  @IsBoolean()
  noGstDeclaration?: boolean;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => BrokerReferenceDto)
  references?: BrokerReferenceDto[];

  @IsOptional()
  @IsString()
  @MaxLength(256)
  bankName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  bankAccountNumber?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  bankIfsc?: string;

  @IsOptional()
  @IsBoolean()
  reputationCheckCompleted?: boolean;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  languagesHandled?: string[];

  @IsOptional()
  @IsBoolean()
  disputeHistoryReviewAcknowledged?: boolean;

  /** When true, server sets brokerOnboardingAgreementAcceptedAt to now */
  @IsOptional()
  @IsBoolean()
  brokerOnboardingAgreementAccepted?: boolean;

  @IsOptional()
  @IsBoolean()
  isAvailable?: boolean;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  defaultCommissionRatePercent?: number;
}

export class SubmitBrokerRatingDto {
  @IsString()
  @IsNotEmpty()
  brokerId: string;

  @IsString()
  @IsNotEmpty()
  dealRoomId: string;

  @IsString()
  @IsNotEmpty()
  @IsIn(['buyer', 'seller'])
  side: 'buyer' | 'seller';

  @IsInt()
  @Min(1)
  @Max(5)
  rating: number;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  comment?: string;
}
