import { Type } from 'class-transformer';
import { IsEnum, IsOptional, IsString } from 'class-validator';
import { PaginationDto } from '../../common/pagination.dto';

export enum SupportTicketStatusFilter {
  OPEN = 'open',
  PENDING = 'pending',
  CLOSED = 'closed',
}

export class ListSupportTicketsDto extends PaginationDto {
  @IsOptional()
  @IsEnum(SupportTicketStatusFilter)
  status?: SupportTicketStatusFilter;

  @IsOptional()
  @IsString()
  search?: string;
}
