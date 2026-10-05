import {
  Controller,
  Get,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../../../auth/jwt-auth.guard';
import { Roles } from '../../../common/roles.decorator';
import { Role } from '../../../common/roles.enum';
import { RolesGuard } from '../../../common/roles.guard';
import { MetaOAuthCallbackQueryDto } from '../dto/whatsapp.dto';
import { MetaOAuthService } from '../services/meta-oauth.service';

@Controller('integrations/meta')
export class MetaOAuthController {
  constructor(private readonly oauthService: MetaOAuthService) {}

  @Get('connect')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  connect(@Req() req: any) {
    const ownerId = String(req.user?._id || req.user?.id || req.user?.sub);
    return this.oauthService.buildConnectUrl({
      ownerId,
      ownerModel: 'Admin',
    });
  }

  /**
   * Meta OAuth redirect target. Public by design (browser redirect),
   * secured by one-time state token issued by /connect.
   */
  @Get('callback')
  async callback(@Query() query: MetaOAuthCallbackQueryDto) {
    const result = await this.oauthService.handleCallback(query);
    return {
      success: true,
      message: result.simulatedConnection
        ? 'Mock Meta connection established (not a real Meta authorization).'
        : 'Meta connection established.',
      ...result,
    };
  }
}
