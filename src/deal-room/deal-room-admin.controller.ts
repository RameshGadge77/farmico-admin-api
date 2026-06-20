import { Body, Controller, Patch, UseGuards } from '@nestjs/common';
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

  @Patch('checklist/sync-existing')
  syncExistingChecklists(@Body() dto: SyncExistingCoordinationChecklistsDto) {
    return this.dealRoomService.syncExistingCoordinationChecklists(dto);
  }

  @Patch('checklist/sync-existing-checkpoints')
  syncExistingCheckpoints(@Body() dto: SyncExistingCoordinationChecklistsDto) {
    return this.dealRoomService.syncExistingCoordinationChecklists(dto);
  }
}
