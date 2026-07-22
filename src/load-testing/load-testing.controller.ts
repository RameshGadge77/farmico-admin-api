import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../common/roles.decorator';
import { Role } from '../common/roles.enum';
import { RolesGuard } from '../common/roles.guard';
import { GenerateTestUsersDto } from './dto/generate-test-users.dto';
import { GenerateTokensDto } from './dto/generate-tokens.dto';
import { LoadTestingEnabledGuard } from './guards/load-testing-enabled.guard';
import { LoadTestingService } from './load-testing.service';

@Controller('load-testing')
@UseGuards(JwtAuthGuard, RolesGuard, LoadTestingEnabledGuard)
@Roles(Role.ADMIN, Role.SUPER_ADMIN)
export class LoadTestingController {
  constructor(private readonly loadTestingService: LoadTestingService) {}

  @Post('generate-test-users')
  @HttpCode(HttpStatus.OK)
  generateTestUsers(@Body() body: GenerateTestUsersDto) {
    return this.loadTestingService.generateTestUsers(body.count);
  }

  @Post('generate-tokens')
  @HttpCode(HttpStatus.OK)
  generateTokens(@Body() body: GenerateTokensDto) {
    return this.loadTestingService.generateTokens(body.count);
  }

  @Get('export')
  exportTokens() {
    return this.loadTestingService.exportTokens();
  }

  @Delete('users')
  @HttpCode(HttpStatus.OK)
  deleteTestUsers() {
    return this.loadTestingService.deleteTestUsers();
  }
}
