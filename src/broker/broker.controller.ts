import {
  Body,
  Controller,
  Get,
  Patch,
  Param,
  Post,
  Query,
  Request,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard, JwtUserAuthGuard } from '../auth/jwt-auth.guard';
import { BrokerService } from './broker.service';
import { UpdateBrokerProfileDto, SubmitBrokerRatingDto } from './broker.dto';
import { RolesGuard } from '../common/roles.guard';
import { Roles } from '../common/roles.decorator';
import { Role } from '../common/roles.enum';

@Controller('broker')
export class BrokerController {
  constructor(private readonly brokerService: BrokerService) {}

  /** Public broker profile field definitions for clients (no auth). */
  @Get('profile-field-schema')
  getProfileFieldSchema() {
    return this.brokerService.getProfileFieldSchema();
  }

  @Get('me/license')
  @UseGuards(JwtUserAuthGuard)
  getMyBrokerLicense(@Request() req: { user: { _id: string } }) {
    return this.brokerService.getMyBrokerLicense(req.user._id.toString());
  }

  @Get('me/licenses')
  @UseGuards(JwtUserAuthGuard)
  listMyBrokerLicenses(@Request() req: { user: { _id: string } }) {
    return this.brokerService.listMyBrokerLicenses(req.user._id.toString());
  }

  @Get('available')
  @UseGuards(JwtUserAuthGuard)
  listAvailableBrokers(
    @Query('search') search?: string,
    @Query('city') city?: string,
    @Query('commodity') commodity?: string,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
  ) {
    return this.brokerService.listAvailableBrokers({
      search,
      city,
      commodity,
      page,
      limit,
    });
  }

  @Get('all')
  @UseGuards(JwtUserAuthGuard)
  listAllBrokers(
    @Query('search') search?: string,
    @Query('city') city?: string,
    @Query('commodity') commodity?: string,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
  ) {
    return this.brokerService.listAvailableBrokers({
      search,
      city,
      commodity,
      page,
      limit,
    });
  }

  @Get('ratings/deal-room/:dealRoomId/me')
  @UseGuards(JwtUserAuthGuard)
  getMyDealRoomBrokerRating(
    @Request() req: { user: { _id: string } },
    @Param('dealRoomId') dealRoomId: string,
  ) {
    return this.brokerService.getMyDealRoomBrokerRating(
      req.user._id.toString(),
      dealRoomId,
    );
  }

  @Get('ratings/deal-room/:dealRoomId')
  @UseGuards(JwtUserAuthGuard)
  getDealRoomBrokerRatings(
    @Request() req: { user: { _id: string } },
    @Param('dealRoomId') dealRoomId: string,
  ) {
    return this.brokerService.getDealRoomBrokerRatings(
      req.user._id.toString(),
      dealRoomId,
    );
  }

  @Post('ratings')
  @UseGuards(JwtUserAuthGuard)
  submitBrokerRating(
    @Request() req: { user: { _id: string } },
    @Body() dto: SubmitBrokerRatingDto,
  ) {
    return this.brokerService.submitBrokerRating(req.user._id.toString(), dto);
  }

  @Get('rating-summary/:brokerId')
  @UseGuards(JwtUserAuthGuard)
  getBrokerRatingSummary(@Param('brokerId') brokerId: string) {
    return this.brokerService.getBrokerRatingSummary(brokerId);
  }

  @Get('public-profile/:brokerId')
  @UseGuards(JwtUserAuthGuard)
  getPublicBrokerProfile(@Param('brokerId') brokerId: string) {
    return this.brokerService.getPublicBrokerProfile(brokerId);
  }

  @Get('admin/all')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  listBrokerAccounts(
    @Query('search') search?: string,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
  ) {
    return this.brokerService.listBrokerAccounts({ search, page, limit });
  }

  @Post('admin/:userId/ban')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  banBroker(
    @Param('userId') userId: string,
    @Body() body: { reason?: string },
  ) {
    return this.brokerService.banBroker(userId, body?.reason);
  }

  @Post('admin/:userId/unban')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  unbanBroker(@Param('userId') userId: string) {
    return this.brokerService.unbanBroker(userId);
  }

  @Get('me/profile')
  @UseGuards(JwtUserAuthGuard)
  getBrokerProfile(@Request() req: { user: { _id: string } }) {
    return this.brokerService.getBrokerProfile(req.user._id.toString());
  }

  @Get('me/profile-completion')
  @UseGuards(JwtUserAuthGuard)
  getBrokerProfileCompletion(@Request() req: { user: { _id: string } }) {
    return this.brokerService.getBrokerProfileCompletion(
      req.user._id.toString(),
    );
  }

  @Patch('me/profile')
  @UseGuards(JwtUserAuthGuard)
  updateBrokerProfile(
    @Request() req: { user: { _id: string } },
    @Body() dto: UpdateBrokerProfileDto,
  ) {
    return this.brokerService.updateBrokerProfile(req.user._id.toString(), dto);
  }
}
