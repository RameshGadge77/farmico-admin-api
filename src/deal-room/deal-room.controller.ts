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
import {
  AddDealRoomDocumentDto,
  AddDealRoomMessageDto,
  AssignDealRoomBrokersDto,
  CreateDealRoomDto,
  DealRoomCommissionDto,
  DealRoomQueryDto,
  RespondToDealRoomInviteDto,
  UpdateBrokerCommissionPaymentDto,
  UpdateCoordinationChecklistDto,
  UpdateDealRoomStatusDto,
} from './dto/deal-room.dto';
import { DealRoomService } from './deal-room.service';

type UserRequest = { user: { _id: string } };

@Controller('deal-rooms')
@UseGuards(JwtUserAuthGuard)
export class DealRoomController {
  constructor(private readonly dealRoomService: DealRoomService) {}

  @Post()
  create(@Request() req: UserRequest, @Body() dto: CreateDealRoomDto) {
    return this.dealRoomService.create(req.user._id.toString(), dto);
  }

  @Get('buyer')
  listBuyerRooms(
    @Request() req: UserRequest,
    @Query() query: DealRoomQueryDto,
  ) {
    return this.dealRoomService.listForRole(
      req.user._id.toString(),
      'buyer',
      query,
    );
  }

  @Get('seller')
  listSellerRooms(
    @Request() req: UserRequest,
    @Query() query: DealRoomQueryDto,
  ) {
    return this.dealRoomService.listForRole(
      req.user._id.toString(),
      'seller',
      query,
    );
  }

  @Get('broker')
  listBrokerRooms(
    @Request() req: UserRequest,
    @Query() query: DealRoomQueryDto,
  ) {
    return this.dealRoomService.listForRole(
      req.user._id.toString(),
      'broker',
      query,
    );
  }

  @Get('my/broker-commission-paid')
  getMyBrokerCommissionPaidSummary(@Request() req: UserRequest) {
    return this.dealRoomService.getMyBrokerCommissionPaidSummary(
      req.user._id.toString(),
    );
  }

  @Get(':id')
  findOne(@Request() req: UserRequest, @Param('id') id: string) {
    return this.dealRoomService.findOne(id, req.user._id.toString());
  }

  @Patch(':id/brokers')
  assignBrokers(
    @Request() req: UserRequest,
    @Param('id') id: string,
    @Body() dto: AssignDealRoomBrokersDto,
  ) {
    return this.dealRoomService.assignBrokers(req.user._id.toString(), id, dto);
  }

  @Patch(':id/commission/payment')
  updateBrokerCommissionPayment(
    @Request() req: UserRequest,
    @Param('id') id: string,
    @Body() dto: UpdateBrokerCommissionPaymentDto,
  ) {
    return this.dealRoomService.updateBrokerCommissionPayment(
      req.user._id.toString(),
      id,
      dto,
    );
  }

  @Patch(':id/commission')
  updateCommission(
    @Request() req: UserRequest,
    @Param('id') id: string,
    @Body() dto: DealRoomCommissionDto,
  ) {
    return this.dealRoomService.updateCommission(
      req.user._id.toString(),
      id,
      dto,
    );
  }

  @Patch(':id/checklist/sync-defaults')
  syncChecklistDefaults(@Request() req: UserRequest, @Param('id') id: string) {
    return this.dealRoomService.syncCoordinationChecklistDefaults(
      req.user._id.toString(),
      id,
    );
  }

  @Patch(':id/checklist/:itemKey')
  updateChecklistItem(
    @Request() req: UserRequest,
    @Param('id') id: string,
    @Param('itemKey') itemKey: string,
    @Body() dto: UpdateCoordinationChecklistDto,
  ) {
    return this.dealRoomService.updateCoordinationChecklistItem(
      req.user._id.toString(),
      id,
      itemKey,
      dto,
    );
  }

  @Patch(':id/status')
  updateStatus(
    @Request() req: UserRequest,
    @Param('id') id: string,
    @Body() dto: UpdateDealRoomStatusDto,
  ) {
    return this.dealRoomService.updateStatus(req.user._id.toString(), id, dto);
  }

  @Patch(':id/invite-response')
  respondToInvite(
    @Request() req: UserRequest,
    @Param('id') id: string,
    @Body() dto: RespondToDealRoomInviteDto,
  ) {
    return this.dealRoomService.respondToInvite(
      req.user._id.toString(),
      id,
      dto,
    );
  }

  @Post(':id/messages')
  addMessage(
    @Request() req: UserRequest,
    @Param('id') id: string,
    @Body() dto: AddDealRoomMessageDto,
  ) {
    return this.dealRoomService.addMessage(req.user._id.toString(), id, dto);
  }

  @Post(':id/documents')
  addDocument(
    @Request() req: UserRequest,
    @Param('id') id: string,
    @Body() dto: AddDealRoomDocumentDto,
  ) {
    return this.dealRoomService.addDocument(req.user._id.toString(), id, dto);
  }
}
