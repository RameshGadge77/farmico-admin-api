import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { WhatsAppWebhookService } from '../services/whatsapp-webhook.service';

@Controller('webhooks/meta/whatsapp')
export class MetaWebhookController {
  constructor(private readonly webhookService: WhatsAppWebhookService) {}

  @Get()
  verify(
    @Query('hub.mode') mode?: string,
    @Query('hub.verify_token') verifyToken?: string,
    @Query('hub.challenge') challenge?: string,
  ) {
    return this.webhookService.verifySubscription({
      'hub.mode': mode,
      'hub.verify_token': verifyToken,
      'hub.challenge': challenge,
    });
  }

  @Post()
  @HttpCode(200)
  async receive(
    @Body() body: Record<string, unknown>,
    @Headers('x-hub-signature-256') signature?: string,
    @Req() req?: any,
  ) {
    const rawBody = req?.rawBody || JSON.stringify(body || {});
    this.webhookService.assertSignature(rawBody, signature);
    const result = await this.webhookService.handleEvent(body || {});
    // Always 200 to Meta once validated — duplicates are ignored internally.
    return result;
  }
}
