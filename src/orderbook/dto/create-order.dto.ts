import {
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsString,
  IsOptional,
  Min,
} from 'class-validator';

export class CreateOrderDto {
  @IsOptional()
  @IsString()
  userId?: string; // Optional since it will be extracted from JWT

  @IsOptional()
  @IsEnum(['User', 'Admin'])
  userModel?: string; // Will be set based on JWT userType

  @IsString()
  @IsNotEmpty()
  productId: string;

  // For sell orders, specify which product listing is being sold
  @IsOptional()
  @IsString()
  productListingId?: string;

  @IsOptional()
  @IsString()
  symbol?: string; // Will be auto-generated if not provided

  @IsEnum(['BUY', 'SELL'])
  side: 'BUY' | 'SELL';

  @IsEnum(['MARKET', 'LIMIT'])
  orderType: 'MARKET' | 'LIMIT';

  @IsOptional()
  @IsNumber()
  @Min(0)
  price?: number; // Optional for market orders

  @IsNumber()
  @Min(1)
  quantity: number;

  @IsOptional()
  @IsString()
  location?: string; // Preferred location for BUY orders, or storage location for SELL orders

  // Removed timeInForce for now - will be added later
  // @IsOptional()
  // @IsEnum(['GTC', 'IOC', 'FOK'])
  // timeInForce?: 'GTC' | 'IOC' | 'FOK';
}
