import { IsNotEmpty, IsString } from 'class-validator';

export class GetLastTradeDto {
  @IsNotEmpty()
  @IsString()
  skuId: string;
}