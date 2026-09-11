import { IsOptional, IsNumber, IsPositive, Min } from 'class-validator';
import { Transform } from 'class-transformer';

export class UpdateOrderDto {
  @IsOptional()
  @Transform(({ value }) => {
    if (value === undefined || value === null || value === '') return undefined;
    const parsed = typeof value === 'number' ? value : parseFloat(`${value}`);
    return Number.isFinite(parsed) ? parsed : value;
  })
  @IsNumber()
  @IsPositive()
  @Min(0.01)
  price?: number;

  /**
   * Legacy total order quantity (filled + remaining). Prefer availableQuantity
   * when editing remaining sellable stock from the deals UI.
   */
  @IsOptional()
  @Transform(({ value }) => {
    if (value === undefined || value === null || value === '') return undefined;
    const parsed = typeof value === 'number' ? value : parseFloat(`${value}`);
    return Number.isFinite(parsed) ? parsed : value;
  })
  @IsNumber()
  @IsPositive()
  @Min(0.01)
  quantity?: number;

  /**
   * Remaining sellable / available quantity (not original posted total).
   * Backend converts to total quantity = filledQuantity + availableQuantity.
   */
  @IsOptional()
  @Transform(({ value }) => {
    if (value === undefined || value === null || value === '') return undefined;
    const parsed = typeof value === 'number' ? value : parseFloat(`${value}`);
    return Number.isFinite(parsed) ? parsed : value;
  })
  @IsNumber()
  @Min(0)
  availableQuantity?: number;
}
