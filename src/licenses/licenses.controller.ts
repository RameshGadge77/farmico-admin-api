import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  Query,
  UseGuards,
  Request,
} from '@nestjs/common';
import { LicensesService } from './licenses.service';
import {
  CreateLicenseDto,
  UpdateLicenseDto,
  LicenseFilterDto,
  RenewLicenseDto,
  AdminGrantLicenseDto,
  UpgradeLicenseDto,
} from './license.dto';
import { JwtAuthGuard, JwtUserAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../common/roles.guard';
import { Roles } from '../common/roles.decorator';
import { Role } from '../common/roles.enum';

@Controller('licenses')
// @UseGuards(JwtAuthGuard)
export class LicensesController {
  constructor(private readonly licensesService: LicensesService) {}

  @Post()
  @UseGuards(JwtUserAuthGuard)
  create(@Body() createLicenseDto: CreateLicenseDto, @Request() req) {
    return this.licensesService.create(createLicenseDto, req.user._id);
  }

  @Post('upgrade')
  @UseGuards(JwtUserAuthGuard)
  upgrade(@Body() upgradeLicenseDto: UpgradeLicenseDto, @Request() req) {
    return this.licensesService.upgrade(upgradeLicenseDto, req.user._id);
  }

  @Get()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  findAll(@Query() filterDto: LicenseFilterDto) {
    return this.licensesService.findAll(filterDto);
  }

  @Get('my-licenses')
  @UseGuards(JwtUserAuthGuard)
  getMyLicenses(@Request() req) {
    return this.licensesService.findByUserId(req.user._id);
  }

  @Get('active')
  @UseGuards(JwtUserAuthGuard)
  getActiveLicenses(@Request() req) {
    return this.licensesService.getActiveLicenses(req.user._id);
  }

  @Get('expiring')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  getExpiringLicenses() {
    return this.licensesService.getExpiringLicenses();
  }

  @Post('update-expired')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  updateExpiredLicenses() {
    return this.licensesService.updateExpiredLicenses();
  }

  @Get(':id')
  @UseGuards(JwtUserAuthGuard)
  findOne(@Param('id') id: string) {
    return this.licensesService.findOne(id);
  }

  @Patch(':id')
  @UseGuards(JwtUserAuthGuard)
  update(
    @Param('id') id: string,
    @Body() updateLicenseDto: UpdateLicenseDto,
    @Request() req,
  ) {
    return this.licensesService.update(id, updateLicenseDto, req.user._id);
  }

  @Post('admin-grant')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  adminGrantLicense(
    @Body() adminGrantLicenseDto: AdminGrantLicenseDto,
    @Request() req,
  ) {
    return this.licensesService.adminGrantLicense(
      adminGrantLicenseDto,
      req.user._id,
    );
  }

  @Post(':id/renew')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  renew(@Param('id') id: string, @Body() renewLicenseDto: RenewLicenseDto) {
    return this.licensesService.renew(id, renewLicenseDto);
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  remove(@Param('id') id: string) {
    return this.licensesService.remove(id);
  }

  @Get(':id/debug')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  debugLicenseUser(@Param('id') id: string) {
    return this.licensesService.debugLicenseUser(id);
  }

  @Post('cleanup-indexes')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN)
  cleanupOldIndexes() {
    return this.licensesService.cleanupOldIndexes();
  }

  @Post('migrate-active-licenses')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN)
  migrateActiveLicenses() {
    return this.licensesService.migrateActiveLicenses();
  }

  @Post('migrate-license-types')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN)
  migrateLicenseTypes() {
    return this.licensesService.migrateLicenseTypes();
  }
}
