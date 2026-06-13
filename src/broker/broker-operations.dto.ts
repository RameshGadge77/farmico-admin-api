import {
  IsEnum,
  IsMongoId,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import {
  CoordinationChecklistStatus,
  DealRoomStatus,
} from '../deal-room/schemas/deal-room.schema';

export class BrokerDealActionDto {
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;

  /** For common-broker invites: accept for 'buyer', 'seller', or 'both' sides. */
  @IsOptional()
  @IsEnum(['buyer', 'seller', 'both'])
  side?: 'buyer' | 'seller' | 'both';
}

export class BrokerAssignedDealsQueryDto {
  @IsOptional()
  @IsEnum(['today', 'week', 'active', 'matched', 'pending_acceptance'])
  filter?: 'today' | 'week' | 'active' | 'matched' | 'pending_acceptance';

  @IsOptional()
  @IsEnum(DealRoomStatus)
  status?: DealRoomStatus;
}

export class BrokerDealHistoryQueryDto {
  @IsOptional()
  @IsEnum([
    'completed',
    'cancelled',
    'reverted',
    'commission_paid',
    'commission_pending',
    'commission_manual_approval',
  ])
  filter?:
    | 'completed'
    | 'cancelled'
    | 'reverted'
    | 'commission_paid'
    | 'commission_pending'
    | 'commission_manual_approval';

  @IsOptional()
  page?: number;

  @IsOptional()
  limit?: number;
}

export class BrokerOperationsOverviewQueryDto {
  @IsOptional()
  @IsEnum(['today', 'week'])
  period?: 'today' | 'week';
}

export class BrokerChecklistUpdateDto {
  @IsEnum(CoordinationChecklistStatus)
  status: CoordinationChecklistStatus;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  assigneeLabel?: string;
}
