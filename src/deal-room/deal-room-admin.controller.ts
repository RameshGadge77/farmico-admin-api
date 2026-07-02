import { Body, Controller, Get, Patch, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../common/roles.guard';
import { Roles } from '../common/roles.decorator';
import { Role } from '../common/roles.enum';
import { DealRoomService } from './deal-room.service';
import { SyncExistingCoordinationChecklistsDto } from './dto/deal-room.dto';

// @UseGuards(JwtAuthGuard, RolesGuard)
// @Roles(Role.ADMIN, Role.SUPER_ADMIN)
@Controller('deal-rooms-admin')
export class DealRoomAdminController {
  constructor(private readonly dealRoomService: DealRoomService) {}

  @Get()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  listDealRoomsForAdmin(
    @Query('page') page: string = '1',
    @Query('limit') limit: string = '20',
    @Query('search') search: string = '',
    @Query('status') status: string = '',
  ) {
    return this.dealRoomService.listForAdmin({
      page: parseInt(page, 10),
      limit: parseInt(limit, 10),
      search,
      status,
    });
  }

  @Patch('checklist/sync-existing')
  syncExistingChecklists(@Body() dto: SyncExistingCoordinationChecklistsDto) {
    return this.dealRoomService.syncExistingCoordinationChecklists(dto);
  }

  @Patch('checklist/sync-existing-checkpoints')
  syncExistingCheckpoints(@Body() dto: SyncExistingCoordinationChecklistsDto) {
    return this.dealRoomService.syncExistingCoordinationChecklists(dto);
  }
}
