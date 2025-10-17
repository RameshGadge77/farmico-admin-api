import {
  IsMongoId,
  IsString,
  IsNotEmpty,
  IsNumber,
  IsEnum,
  IsOptional,
  Min,
  IsDateString,
  ValidateIf,
} from 'class-validator';
import { OrderStatusEnum } from '../schemas/order-status-flow.schema';

export class CreateOrderStatusFlowDto {
  @IsMongoId()
  tradeId: string;

  @IsMongoId()
  buyOrderId: string;

  @IsMongoId()
  sellOrderId: string;

  @IsString()
  @IsNotEmpty()
  symbol: string;

  @IsNumber()
  @Min(0)
  quantity: number;

  @IsNumber()
  @Min(0)
  price: number;

  @IsMongoId()
  buyer: string;

  @IsEnum(['User', 'Admin'])
  buyerModel: string;

  @IsMongoId()
  seller: string;

  @IsEnum(['User', 'Admin'])
  sellerModel: string;

  @IsOptional()
  @IsString()
  storageUnitId?: string;

  @IsOptional()
  @IsString()
  listingId?: string;
}

export class UpdateOrderStatusDto {
  @IsEnum(OrderStatusEnum)
  status: OrderStatusEnum;

  @IsOptional()
  @IsString()
  reviewNotes?: string;

  @IsOptional()
  @IsString()
  dispatchNotes?: string;

  @IsOptional()
  @IsString()
  deliveryNotes?: string;
}

export class OrderStatusFilterDto {
  @IsOptional()
  @IsEnum(OrderStatusEnum)
  status?: OrderStatusEnum;

  @IsOptional()
  @IsMongoId()
  buyer?: string;

  @IsOptional()
  @IsMongoId()
  seller?: string;

  @IsOptional()
  @IsString()
  symbol?: string;

  @IsOptional()
  @IsMongoId()
  tradeId?: string;

  @IsOptional()
  @IsDateString()
  startDate?: string;

  @IsOptional()
  @IsDateString()
  endDate?: string;
}

export class AdminApprovalDto {
  @IsOptional()
  @IsString()
  notes?: string;
}

export class AdminRejectionDto {
  @IsOptional()
  @IsString()
  reason?: string;

  @IsOptional()
  @IsString()
  notes?: string;
}
