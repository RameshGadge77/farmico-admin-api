import { Inject, Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  META_WHATSAPP_PROVIDER,
  WhatsAppMessageDirection,
  WhatsAppMessageStatus,
} from '../constants/meta.constants';
import {
  DuplicateWebhookException,
  MetaWebhookValidationException,
} from '../exceptions/meta.exceptions';
import { MetaWhatsAppProvider } from '../interfaces/meta-whatsapp.provider';
import {
  WhatsAppMessage,
  WhatsAppMessageDocument,
} from '../schemas/whatsapp-message.schema';
import { CredentialEncryptionService } from './credential-encryption.service';
import { WhatsAppService } from './whatsapp.service';

@Injectable()
export class WhatsAppWebhookService {
  private readonly logger = new Logger(WhatsAppWebhookService.name);

  constructor(
    @Inject(META_WHATSAPP_PROVIDER)
    private readonly provider: MetaWhatsAppProvider,
    private readonly whatsappService: WhatsAppService,
    private readonly encryption: CredentialEncryptionService,
    @InjectModel(WhatsAppMessage.name)
    private readonly messageModel: Model<WhatsAppMessageDocument>,
  ) {}

  verifySubscription(query: {
    'hub.mode'?: string;
    'hub.verify_token'?: string;
    'hub.challenge'?: string;
  }) {
    const result = this.provider.validateWebhook({
      mode: query['hub.mode'],
      verifyToken: query['hub.verify_token'],
      challenge: query['hub.challenge'],
    });

    if (!result.ok) {
      throw new MetaWebhookValidationException();
    }

    return result.challenge || '';
  }

  assertSignature(rawBody: Buffer | string | undefined, signature?: string) {
    if (this.provider.isMock()) {
      return;
    }
    if (
      !this.provider.verifyWebhookSignature ||
      !this.provider.verifyWebhookSignature(rawBody || '', signature)
    ) {
      throw new MetaWebhookValidationException('Invalid webhook signature');
    }
  }

  async handleEvent(payload: Record<string, unknown>) {
    const safePayload = this.encryption.sanitizeForLogs(payload || {});
    this.logger.log(
      `Processing Meta webhook mock=${this.provider.isMock()} keys=${Object.keys(safePayload).join(',')}`,
    );

    const parsed = this.provider.processWebhookEvent(payload || {});
    const inboundResults = [];
    const statusResults = [];

    for (const inbound of parsed.inboundMessages) {
      try {
        const existing = await this.messageModel.findOne({
          wamid: inbound.wamid,
        });
        if (existing) {
          inboundResults.push({
            wamid: inbound.wamid,
            duplicate: true,
          });
          continue;
        }

        const conversation = await this.whatsappService.findOrCreateConversation(
          {
            phoneNumberId: inbound.phoneNumberId,
            customerPhoneNumber: inbound.customerPhoneNumber,
            customerName: inbound.customerName,
          },
        );

        const message = await this.messageModel.create({
          conversationId: conversation._id,
          wamid: inbound.wamid,
          direction: WhatsAppMessageDirection.INBOUND,
          messageType: inbound.messageType,
          text: inbound.text,
          media: inbound.media,
          status: WhatsAppMessageStatus.RECEIVED,
          timestamp: inbound.timestamp,
          phoneNumberId: inbound.phoneNumberId,
          customerPhoneNumber: inbound.customerPhoneNumber,
          rawMetaPayload: inbound.raw,
        });

        conversation.lastMessageAt = message.timestamp;
        conversation.lastMessagePreview = (inbound.text || '[media]').slice(
          0,
          120,
        );
        if (inbound.customerName) {
          conversation.customerName = inbound.customerName;
        }
        await conversation.save();

        inboundResults.push({
          wamid: inbound.wamid,
          duplicate: false,
          message: this.whatsappService.toSafeMessage(message),
        });
      } catch (error: any) {
        if (error?.code === 11000) {
          inboundResults.push({ wamid: inbound.wamid, duplicate: true });
          continue;
        }
        throw error;
      }
    }

    for (const update of parsed.statusUpdates) {
      const message = await this.messageModel.findOne({ wamid: update.wamid });
      if (!message) {
        statusResults.push({
          wamid: update.wamid,
          updated: false,
          reason: 'message_not_found',
        });
        continue;
      }

      message.status = update.status;
      if (update.errors?.length) {
        message.errorCode = String(update.errors[0].code ?? '');
        message.errorMessage =
          update.errors[0].message || update.errors[0].title || 'failed';
      }
      await message.save();

      statusResults.push({
        wamid: update.wamid,
        updated: true,
        status: message.status,
      });
    }

    return {
      ok: true,
      mockMode: this.provider.isMock(),
      inbound: inboundResults,
      statuses: statusResults,
    };
  }

  /**
   * Dev helper: builds a Meta-like webhook payload for mock testing.
   */
  buildMockInboundPayload(input: {
    from?: string;
    text?: string;
    phoneNumberId?: string;
    customerName?: string;
  }) {
    const wamid = `wamid.mock.in.${Date.now()}`;
    return {
      object: 'whatsapp_business_account',
      entry: [
        {
          id: 'mock_waba_2001',
          changes: [
            {
              field: 'messages',
              value: {
                messaging_product: 'whatsapp',
                metadata: {
                  display_phone_number: '9000000001',
                  phone_number_id: input.phoneNumberId || 'mock_phone_3001',
                },
                contacts: [
                  {
                    profile: { name: input.customerName || 'Mock Customer' },
                    wa_id: (input.from || '919876543210').replace(/\D/g, ''),
                  },
                ],
                messages: [
                  {
                    from: (input.from || '919876543210').replace(/\D/g, ''),
                    id: wamid,
                    timestamp: String(Math.floor(Date.now() / 1000)),
                    type: 'text',
                    text: { body: input.text || 'Hello from mock webhook' },
                  },
                ],
              },
            },
          ],
        },
      ],
    };
  }

  buildMockStatusPayload(input: {
    wamid: string;
    status?: string;
    recipientId?: string;
  }) {
    return {
      object: 'whatsapp_business_account',
      entry: [
        {
          id: 'mock_waba_2001',
          changes: [
            {
              field: 'messages',
              value: {
                messaging_product: 'whatsapp',
                metadata: {
                  phone_number_id: 'mock_phone_3001',
                },
                statuses: [
                  {
                    id: input.wamid,
                    status: input.status || 'delivered',
                    timestamp: String(Math.floor(Date.now() / 1000)),
                    recipient_id: input.recipientId || '919876543210',
                  },
                ],
              },
            },
          ],
        },
      ],
    };
  }

  assertNotDuplicateOrThrow(duplicate: boolean) {
    if (duplicate) {
      throw new DuplicateWebhookException();
    }
  }
}
