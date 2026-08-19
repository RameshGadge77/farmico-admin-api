import {
  Body,
  Controller,
  Get,
  Patch,
  Query,
  Request,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../common/roles.decorator';
import { Role } from '../common/roles.enum';
import { RolesGuard } from '../common/roles.guard';
import { AppConfigService } from './app-config.service';
import { UpdateAppVersionsDto } from './dto/update-app-versions.dto';
import { VersionCheckQueryDto } from './dto/version-check-query.dto';

@Controller('app')
export class AppConfigController {
  constructor(private readonly appConfigService: AppConfigService) {}

  @Get('version-check')
  versionCheck(@Query() query: VersionCheckQueryDto) {
    return this.appConfigService.checkVersion(query);
  }

  @Get('admin/versions')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  getAdminVersions() {
    return this.appConfigService.getAdminVersionConfig();
  }

  @Patch('admin/versions')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  updateAdminVersions(
    @Body() payload: UpdateAppVersionsDto,
    @Request() req: { user?: { _id?: string; id?: string; sub?: string } },
  ) {
    const adminId = req.user?._id ?? req.user?.id ?? req.user?.sub;
    return this.appConfigService.updateAdminVersionConfig(payload, adminId);
  }
}
