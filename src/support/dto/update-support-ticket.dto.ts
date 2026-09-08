import { IsEnum } from 'class-validator';
import { SupportTicketStatusFilter } from './list-support-tickets.dto';

export class UpdateSupportTicketDto {
  @IsEnum(SupportTicketStatusFilter, {
    message: 'Status must be open, pending, or closed',
  })
  status: SupportTicketStatusFilter;
}
