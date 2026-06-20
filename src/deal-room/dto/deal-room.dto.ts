import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsMongoId,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  BrokerAssignmentMode,
  BrokerCommissionPaymentStatus,
  CoordinationChecklistStatus,
  DealRoomCommissionMode,
  DealRoomCommissionStatus,
  DealRoomMessageType,
  DealRoomParticipantStatus,
  DealRoomStatus,
} from '../schemas/deal-room.schema';

export class DealRoomCommissionDto {
  @IsOptional()
  @IsEnum(DealRoomCommissionMode)
  mode?: DealRoomCommissionMode;

  @IsOptional()
  @IsNumber()
  @Min(0)
  buyerBrokerRate?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  sellerBrokerRate?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  flatAmount?: number;

  @IsOptional()
  @IsString()
  @MaxLength(8)
  currency?: string;

  @IsOptional()
  @IsEnum(DealRoomCommissionStatus)
  status?: DealRoomCommissionStatus;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}

export class CreateDealRoomDto {
  @IsOptional()
  @IsMongoId()
  tradeId?: string;

  @IsOptional()
  @IsMongoId()
  buyOrderId?: string;

  @IsOptional()
  @IsMongoId()
  sellOrderId?: string;

  @IsOptional()
  @IsMongoId()
  productId?: string;

  @IsOptional()
  @IsMongoId()
  productListingId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  symbol?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  skuId?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  quantity?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  price?: number;

  @IsOptional()
  @IsMongoId()
  buyerId?: string;

  @IsOptional()
  @IsMongoId()
  sellerId?: string;

  @IsOptional()
  @IsMongoId()
  buyerBrokerId?: string;

  @IsOptional()
  @IsMongoId()
  sellerBrokerId?: string;

  @IsOptional()
  @IsMongoId()
  commonBrokerId?: string;

  @IsEnum(BrokerAssignmentMode)
  assignmentMode: BrokerAssignmentMode;

  @IsOptional()
  @ValidateNested()
  @Type(() => DealRoomCommissionDto)
  commission?: DealRoomCommissionDto;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @MaxLength(256, { each: true })
  responsibilities?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(256)
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  notes?: string;
}

export class AssignDealRoomBrokersDto {
  @IsOptional()
  @IsMongoId()
  buyerBrokerId?: string;

  @IsOptional()
  @IsMongoId()
  sellerBrokerId?: string;

  @IsOptional()
  @IsMongoId()
  commonBrokerId?: string;

  @IsOptional()
  @IsEnum(BrokerAssignmentMode)
  assignmentMode?: BrokerAssignmentMode;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}

export class UpdateDealRoomStatusDto {
  @IsEnum(DealRoomStatus)
  status: DealRoomStatus;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}

export class RespondToDealRoomInviteDto {
  @IsEnum(DealRoomParticipantStatus)
  status: DealRoomParticipantStatus.ACCEPTED | DealRoomParticipantStatus.REJECTED;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;

  /**
   * Which side a common-broker invite is being accepted for.
   * 'both' (default) accepts the full common mandate; 'buyer'/'seller'
   * accepts only that side, leaving the other side invited.
   */
  @IsOptional()
  @IsEnum(['buyer', 'seller', 'both'])
  side?: 'buyer' | 'seller' | 'both';
}

export class AddDealRoomMessageDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(4000)
  message: string;

  @IsOptional()
  @IsEnum(DealRoomMessageType)
  type?: DealRoomMessageType;
}

export class AddDealRoomDocumentDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(256)
  name: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(2048)
  url: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  documentType?: string;
}

export class DealRoomQueryDto {
  @IsOptional()
  @IsEnum(DealRoomStatus)
  status?: DealRoomStatus;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  symbol?: string;

  @IsOptional()
  @IsMongoId()
  tradeId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  brokerInviteStatus?: 'invited' | 'accepted' | 'rejected';
}

export class UpdateBrokerCommissionPaymentDto {
  @IsEnum(['buyer_broker', 'seller_broker'])
  side: 'buyer_broker' | 'seller_broker';

  @IsEnum(BrokerCommissionPaymentStatus)
  paymentStatus: BrokerCommissionPaymentStatus;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}

export class UpdateCoordinationChecklistDto {
  @IsEnum(CoordinationChecklistStatus)
  status: CoordinationChecklistStatus;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  assigneeLabel?: string;
}

export class SyncExistingCoordinationChecklistsDto {
  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean()
  dryRun?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  limit?: number;
}
