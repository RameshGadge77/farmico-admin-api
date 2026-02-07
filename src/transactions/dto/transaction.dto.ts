import { IsEnum, IsOptional, IsNumber, IsString, Min } from 'class-validator';

export class CreateTransactionDto {
  @IsString()
  userId: string;

  @IsEnum(['User', 'Admin'])
  userModel: 'User' | 'Admin';

  @IsEnum(['COMMODITY_LISTING', 'ORDER_PLACED', 'ORDER_FILLED', 'FUND_APPROVED'])
  transactionType: 'COMMODITY_LISTING' | 'ORDER_PLACED' | 'ORDER_FILLED' | 'FUND_APPROVED';

  @IsEnum(['SELLER', 'BUYER'])
  userRole: 'SELLER' | 'BUYER';

  @IsNumber()
  @Min(0)
  amount: number;

  @IsOptional()
  @IsString()
  productId?: string;

  @IsOptional()
  @IsString()
  productListingId?: string;

  @IsOptional()
  @IsString()
  orderId?: string;

  @IsOptional()
  @IsString()
  tradeId?: string;

  @IsOptional()
  @IsEnum(['BUY', 'SELL'])
  orderSide?: 'BUY' | 'SELL';

  @IsOptional()
  @IsEnum(['MARKET', 'LIMIT'])
  orderType?: 'MARKET' | 'LIMIT';

  @IsOptional()
  @IsNumber()
  @Min(0)
  orderPrice?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  orderQuantity?: number;

  @IsOptional()
  @IsString()
  fundRequestId?: string;

  @IsOptional()
  @IsString()
  approvedBy?: string;

  @IsOptional()
  @IsEnum(['PENDING', 'COMPLETED', 'CANCELLED', 'FAILED'])
  status?: 'PENDING' | 'COMPLETED' | 'CANCELLED' | 'FAILED';

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  metadata?: Record<string, any>;
}

export class TransactionFilterDto {
  @IsOptional()
  @IsString()
  userId?: string;

  @IsOptional()
  @IsEnum(['COMMODITY_LISTING', 'ORDER_PLACED', 'ORDER_FILLED', 'FUND_APPROVED'])
  transactionType?: 'COMMODITY_LISTING' | 'ORDER_PLACED' | 'ORDER_FILLED' | 'FUND_APPROVED';

  @IsOptional()
  @IsEnum(['SELLER', 'BUYER'])
  userRole?: 'SELLER' | 'BUYER';

  @IsOptional()
  @IsEnum(['PENDING', 'COMPLETED', 'CANCELLED', 'FAILED'])
  status?: 'PENDING' | 'COMPLETED' | 'CANCELLED' | 'FAILED';

  @IsOptional()
  @IsString()
  startDate?: string;

  @IsOptional()
  @IsString()
  endDate?: string;

  @IsOptional()
  @IsNumber()
  @Min(1)
  page?: number;

  @IsOptional()
  @IsNumber()
  @Min(1)
  limit?: number;
}
