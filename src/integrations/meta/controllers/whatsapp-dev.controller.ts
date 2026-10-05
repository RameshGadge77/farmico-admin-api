import {
  Body,
  Controller,
  ForbiddenException,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtAuthGuard } from '../../../auth/jwt-auth.guard';
import { Roles } from '../../../common/roles.decorator';
import { Role } from '../../../common/roles.enum';
import { RolesGuard } from '../../../common/roles.guard';
import { SimulateIncomingWebhookDto } from '../dto/whatsapp.dto';
import { WhatsAppWebhookService } from '../services/whatsapp-webhook.service';

/**
 * Development-only helpers for mock webhook simulation.
 * Disabled unless META_MOCK_MODE=true and NODE_ENV !== production.
 */
@Controller('integrations/whatsapp/dev')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN, Role.SUPER_ADMIN)
export class WhatsAppDevController {
  constructor(
    private readonly webhookService: WhatsAppWebhookService,
    private readonly configService: ConfigService,
  ) {}

  private assertDevMockEnabled() {
    const mock =
      String(this.configService.get('META_MOCK_MODE') ?? 'true').toLowerCase() !==
      'false';
    const isProd =
      String(this.configService.get('NODE_ENV') || process.env.NODE_ENV || '')
        .toLowerCase() === 'production';

    if (!mock || isProd) {
      throw new ForbiddenException(
        'WhatsApp mock simulation endpoints are disabled outside mock/non-production environments',
      );
    }
  }

  @Post('simulate-webhook')
  async simulateWebhook(@Body() body: SimulateIncomingWebhookDto) {
    this.assertDevMockEnabled();

    const payload = body.statusWamid
      ? this.webhookService.buildMockStatusPayload({
          wamid: body.statusWamid,
          status: body.status,
          recipientId: body.from,
        })
      : this.webhookService.buildMockInboundPayload({
          from: body.from,
          text: body.text,
          phoneNumberId: body.phoneNumberId,
          customerName: body.customerName,
        });

    return this.webhookService.handleEvent(payload);
  }
}
