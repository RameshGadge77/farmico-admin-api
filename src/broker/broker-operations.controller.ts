import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Request,
  UseGuards,
} from '@nestjs/common';
import { JwtUserAuthGuard } from '../auth/jwt-auth.guard';
import { DealRoomService } from '../deal-room/deal-room.service';
import { UpdateCoordinationChecklistDto } from '../deal-room/dto/deal-room.dto';
import {
  BrokerAssignedDealsQueryDto,
  BrokerChecklistUpdateDto,
  BrokerDealActionDto,
  BrokerDealHistoryQueryDto,
  BrokerOperationsOverviewQueryDto,
} from './broker-operations.dto';
import { BrokerOperationsService } from './broker-operations.service';

type UserRequest = { user: { _id: string } };

@Controller('broker/operations')
@UseGuards(JwtUserAuthGuard)
export class BrokerOperationsController {
  constructor(
    private readonly brokerOperationsService: BrokerOperationsService,
    private readonly dealRoomService: DealRoomService,
  ) {}

  @Get('overview')
  getOverview(
    @Request() req: UserRequest,
    @Query() query: BrokerOperationsOverviewQueryDto,
  ) {
    return this.brokerOperationsService.getOverview(
      req.user._id.toString(),
      query,
    );
  }

  @Get('assigned-deals')
  getAssignedDeals(
    @Request() req: UserRequest,
    @Query() query: BrokerAssignedDealsQueryDto,
  ) {
    return this.brokerOperationsService.getAssignedDeals(
      req.user._id.toString(),
      query,
    );
  }

  @Get('deal-history')
  getDealHistory(
    @Request() req: UserRequest,
    @Query() query: BrokerDealHistoryQueryDto,
  ) {
    return this.brokerOperationsService.getDealHistory(
      req.user._id.toString(),
      query,
    );
  }

  @Get('commission')
  getCommission(@Request() req: UserRequest) {
    return this.brokerOperationsService.getCommissionDashboard(
      req.user._id.toString(),
    );
  }

  @Get('alerts')
  getAlerts(@Request() req: UserRequest) {
    return this.brokerOperationsService.getAlerts(req.user._id.toString());
  }

  @Get('deals/:dealRoomId')
  getDealDetail(
    @Request() req: UserRequest,
    @Param('dealRoomId') dealRoomId: string,
  ) {
    return this.brokerOperationsService.getDealRoomDetail(
      req.user._id.toString(),
      dealRoomId,
    );
  }

  @Post('deals/:dealRoomId/accept')
  acceptDeal(
    @Request() req: UserRequest,
    @Param('dealRoomId') dealRoomId: string,
    @Body() dto: BrokerDealActionDto,
  ) {
    return this.brokerOperationsService.acceptDealAssignment(
      req.user._id.toString(),
      dealRoomId,
      dto.notes,
      dto.side,
    );
  }

  @Post('deals/:dealRoomId/reject')
  rejectDeal(
    @Request() req: UserRequest,
    @Param('dealRoomId') dealRoomId: string,
    @Body() dto: BrokerDealActionDto,
  ) {
    return this.brokerOperationsService.rejectDealAssignment(
      req.user._id.toString(),
      dealRoomId,
      dto.notes,
    );
  }

  @Post('orders/:orderId/accept')
  acceptOrderAssignment(
    @Request() req: UserRequest,
    @Param('orderId') orderId: string,
    @Body() dto: BrokerDealActionDto,
  ) {
    return this.brokerOperationsService.acceptOrderAssignment(
      req.user._id.toString(),
      orderId,
      dto.notes,
    );
  }

  @Post('orders/:orderId/reject')
  rejectOrderAssignment(
    @Request() req: UserRequest,
    @Param('orderId') orderId: string,
    @Body() dto: BrokerDealActionDto,
  ) {
    return this.brokerOperationsService.rejectOrderAssignment(
      req.user._id.toString(),
      orderId,
      dto.notes,
    );
  }

  @Patch('deals/:dealRoomId/coordination-complete')
  markCoordinationComplete(
    @Request() req: UserRequest,
    @Param('dealRoomId') dealRoomId: string,
    @Body() dto: BrokerDealActionDto,
  ) {
    return this.dealRoomService.markBrokerCoordinationComplete(
      req.user._id.toString(),
      dealRoomId,
      dto.notes,
    );
  }

  @Patch('deals/:dealRoomId/checklist/:itemKey')
  updateChecklistItem(
    @Request() req: UserRequest,
    @Param('dealRoomId') dealRoomId: string,
    @Param('itemKey') itemKey: string,
    @Body() dto: BrokerChecklistUpdateDto,
  ) {
    return this.dealRoomService.updateCoordinationChecklistItem(
      req.user._id.toString(),
      dealRoomId,
      itemKey,
      dto as UpdateCoordinationChecklistDto,
    );
  }
}
