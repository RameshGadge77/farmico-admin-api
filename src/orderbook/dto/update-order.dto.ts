import { IsOptional, IsNumber, IsPositive, Min } from 'class-validator';

export class UpdateOrderDto {
  @IsOptional()
  @IsNumber()
  @IsPositive()
  @Min(0.01)
  price?: number;

  @IsOptional()
  @IsNumber()
  @IsPositive()
  @Min(0.01)
  quantity?: number;
}
