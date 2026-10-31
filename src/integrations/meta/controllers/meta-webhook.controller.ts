import {
  Controller,
  Get,
  Headers,
  HttpCode,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import type { Request, Response } from 'express';
import { WhatsAppWebhookService } from '../services/whatsapp-webhook.service';

/**
 * Public Meta WhatsApp Cloud API webhook endpoints.
 *
 * Primary path (spec):   /webhooks/whatsapp
 * Legacy alias retained: /webhooks/meta/whatsapp
 */
@Controller(['webhooks/whatsapp', 'webhooks/meta/whatsapp'])
export class MetaWebhookController {
  constructor(private readonly webhookService: WhatsAppWebhookService) {}

  @Get()
  verify(
    @Query('hub.mode') mode: string | undefined,
    @Query('hub.verify_token') verifyToken: string | undefined,
    @Query('hub.challenge') challenge: string | undefined,
    @Res() res: Response,
  ) {
    const verified = this.webhookService.verifySubscription({
      'hub.mode': mode,
      'hub.verify_token': verifyToken,
      'hub.challenge': challenge,
    });

    // Meta expects the challenge as plain text, not JSON.
    return res.status(200).type('text/plain').send(verified);
  }

  @Post()
  @HttpCode(200)
  async receive(
    @Req() req: RawBodyRequest<Request>,
    @Headers('x-hub-signature-256') signature?: string,
  ) {
    const rawBody = req.rawBody;
    const body =
      req.body && typeof req.body === 'object'
        ? (req.body as Record<string, unknown>)
        : {};

    console.log('[WhatsApp webhook] POST received', {
      hasSignature: Boolean(signature),
      object: body?.object,
      entries: Array.isArray(body?.entry) ? body.entry.length : 0,
    });

    this.webhookService.assertSignature(rawBody, signature);

    // Always 200 to Meta once validated — duplicates are ignored internally.
    const result = await this.webhookService.handleEvent(body);
    console.log('[WhatsApp webhook] processed', {
      inbound: Array.isArray(result?.inbound) ? result.inbound.length : 0,
      statuses: Array.isArray(result?.statuses) ? result.statuses.length : 0,
      mockMode: result?.mockMode,
    });
    return result;
  }
}
