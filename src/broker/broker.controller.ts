import {
  Body,
  Controller,
  Get,
  Patch,
  Query,
  Request,
  UseGuards,
} from '@nestjs/common';
import { JwtUserAuthGuard } from '../auth/jwt-auth.guard';
import { LicenseStatus } from '../licenses/license.schema';
import { BrokerService } from './broker.service';
import { UpdateBrokerProfileDto } from './broker.dto';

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
    @Query('status') status?: LicenseStatus,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
  ) {
    return this.brokerService.listAllBrokers({
      search,
      status,
      page,
      limit,
    });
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
