import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  Matches,
} from 'class-validator';
import { BusinessVerificationType } from '../schemas/business-verification.schema';

export class BusinessProfileDto {
  @IsString() @IsNotEmpty() entityType: string;
  @IsString() @IsNotEmpty() businessRole: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(20) @IsString({ each: true }) productCategories: string[];
  @IsString() @IsNotEmpty() tradeIntent: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(30) @IsString({ each: true }) primaryMarkets: string[];
  @IsString() @IsNotEmpty() tradeScope: string;
  @IsObject() registeredAddress: Record<string, string>;
  @IsObject() operatingAddress: Record<string, string>;
  @IsString() @IsOptional() warehouseStockDetails?: string;
  @IsString() @IsOptional() typicalMonthlyVolume?: string;
  @IsString() @IsOptional() companyWebsite?: string;
  @IsString() @IsOptional() yearEstablished?: string;
  @IsBoolean() whatsappConsent: boolean;
  @IsBoolean() @IsOptional() marketingConsent?: boolean;
  @IsBoolean() @IsOptional() requiresGstin?: boolean;
  @IsBoolean() @IsOptional() requiresFssai?: boolean;
  @IsBoolean() @IsOptional() requiresBankVerification?: boolean;
  @IsBoolean() @IsOptional() requiresTradingLicense?: boolean;
  @IsBoolean() @IsOptional() requiresApmcLicense?: boolean;
  @IsBoolean() @IsOptional() requiresBrokerLicense?: boolean;
  @IsArray() @ArrayMaxSize(12) @IsString({ each: true }) @IsOptional() licenceDocuments?: string[];
}

export class VerifyBusinessDocumentDto {
  @IsEnum(BusinessVerificationType) type: BusinessVerificationType;
  @IsString() @IsNotEmpty() idNumber: string;
  @IsString() @IsOptional() ifsc?: string;
}

export class SendUdyamOtpDto {
  @Matches(/^UDYAM-[A-Z]{2}-\d{2}-\d{7}$/i, { message: 'registrationNumber must be a valid Udyam number' })
  registrationNumber: string;
  @Matches(/^\d{10}$/, { message: 'mobileNumber must be a 10 digit mobile number' })
  mobileNumber: string;
}

export class SubmitUdyamOtpDto {
  @IsString() @IsNotEmpty() clientId: string;
  @Matches(/^\d{4,8}$/, { message: 'otp must contain only digits' }) otp: string;
}
