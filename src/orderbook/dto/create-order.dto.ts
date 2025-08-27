import {
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsString,
  IsOptional,
} from 'class-validator';

export class CreateOrderDto {
  @IsString()
  @IsNotEmpty()
  userId: string;

  @IsString()
  @IsNotEmpty()
  productId: string;

  @IsString()
  @IsNotEmpty()
  symbol: string;

  @IsEnum(['BUY', 'SELL'])
  side: 'BUY' | 'SELL';

  @IsEnum(['MARKET', 'LIMIT'])
  orderType: 'MARKET' | 'LIMIT';

  @IsOptional()
  @IsNumber()
  price?: number; // Optional for market orders

  @IsNumber()
  quantity: number;

  // Removed timeInForce for now - will be added later
  // @IsOptional()
  // @IsEnum(['GTC', 'IOC', 'FOK'])
  // timeInForce?: 'GTC' | 'IOC' | 'FOK';
}
