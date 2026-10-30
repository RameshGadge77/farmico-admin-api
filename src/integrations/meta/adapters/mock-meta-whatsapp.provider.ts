import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomBytes, randomUUID } from 'crypto';
import {
  WhatsAppMessageStatus,
  WhatsAppTemplateStatus,
} from '../constants/meta.constants';
import {
  MetaBusinessInfo,
  MetaOAuthExchangeResult,
  MetaPhoneNumberInfo,
  MetaSendTemplateResult,
  MetaSendTextResult,
  MetaTemplateInfo,
  MetaWabaInfo,
  MetaWebhookProcessResult,
  MetaWebhookVerificationInput,
  MetaWebhookVerificationResult,
  MetaWhatsAppProvider,
} from '../interfaces/meta-whatsapp.provider';
import { resolveWebhookVerifyToken } from '../utils/meta-config.util';
import { parseWhatsAppWebhookPayload } from '../utils/webhook-payload.parser';

/**
 * Simulated Meta WhatsApp Cloud API for local/dev use.
 * Explicitly mock — does not claim to be a real Meta connection.
 */
@Injectable()
export class MockMetaWhatsAppProvider implements MetaWhatsAppProvider {
  constructor(private readonly configService: ConfigService) {}

  isMock(): boolean {
    return true;
  }

  buildAuthorizationUrl(state: string): string {
    const redirectUri =
      this.configService.get<string>('META_REDIRECT_URI') ||
      'http://localhost:3000/integrations/meta/callback';
    const appId =
      this.configService.get<string>('META_APP_ID') || 'mock-meta-app-id';

    const params = new URLSearchParams({
      client_id: appId,
      redirect_uri: redirectUri,
      state,
      response_type: 'code',
      scope: [
        'whatsapp_business_management',
        'whatsapp_business_messaging',
        'business_management',
      ].join(','),
      mock: 'true',
    });

    // Mock authorize endpoint — not a real Meta URL when credentials are absent.
    return `https://www.facebook.com/v21.0/dialog/oauth?${params.toString()}`;
  }

  async exchangeAuthorizationCode(
    code: string,
  ): Promise<MetaOAuthExchangeResult> {
    if (!code) {
      throw new Error('Authorization code is required');
    }

    return {
      accessToken: `mock_access_token_${randomBytes(12).toString('hex')}`,
      tokenType: 'bearer',
      expiresIn: 60 * 60 * 24 * 60,
      scopes: [
        'whatsapp_business_management',
        'whatsapp_business_messaging',
        'business_management',
      ],
    };
  }

  async getBusinessInformation(
    _accessToken: string,
  ): Promise<MetaBusinessInfo | null> {
    return {
      businessId: 'mock_business_1001',
      businessName: 'Farmico Mock Business',
    };
  }

  async getWhatsAppBusinessAccounts(
    _accessToken: string,
    _businessId?: string,
  ): Promise<MetaWabaInfo[]> {
    return [
      {
        wabaId: 'mock_waba_2001',
        name: 'Farmico Mock WABA',
        currency: 'INR',
        timezone: 'Asia/Kolkata',
        messageTemplateNamespace: 'farmico_mock_ns',
      },
    ];
  }

  async getPhoneNumbers(
    _accessToken: string,
    wabaId: string,
  ): Promise<MetaPhoneNumberInfo[]> {
    return [
      {
        phoneNumberId: 'mock_phone_3001',
        displayPhoneNumber: '+91 90000 00001',
        verifiedName: 'Farmico World',
        qualityRating: 'GREEN',
        codeVerificationStatus: 'VERIFIED',
        platformType: 'CLOUD_API',
      },
    ].map((p) => ({ ...p, /* retain waba context in caller */ }));
  }

  async sendTextMessage(input: {
    accessToken: string;
    phoneNumberId: string;
    to: string;
    text: string;
  }): Promise<MetaSendTextResult> {
    if (!input.to || !input.text) {
      throw new Error('to and text are required');
    }

    return {
      wamid: `wamid.mock.${randomUUID()}`,
      status: WhatsAppMessageStatus.SENT,
    };
  }

  async sendTemplateMessage(input: {
    accessToken: string;
    phoneNumberId: string;
    to: string;
    templateName: string;
    languageCode: string;
  }): Promise<MetaSendTemplateResult> {
    if (!input.templateName) {
      throw new Error('templateName is required');
    }

    return {
      wamid: `wamid.mock.tpl.${randomUUID()}`,
      status: WhatsAppMessageStatus.SENT,
    };
  }

  async getTemplates(
    _accessToken: string,
    _wabaId: string,
  ): Promise<MetaTemplateInfo[]> {
    return [
      {
        templateId: 'mock_tpl_hello',
        name: 'hello_world',
        language: 'en_US',
        category: 'UTILITY',
        status: WhatsAppTemplateStatus.APPROVED,
        components: [
          {
            type: 'BODY',
            text: 'Hello {{1}}, welcome to Farmico World.',
          },
        ],
        namespace: 'farmico_mock_ns',
      },
      {
        templateId: 'mock_tpl_order',
        name: 'order_update',
        language: 'en',
        category: 'UTILITY',
        status: WhatsAppTemplateStatus.APPROVED,
        components: [
          {
            type: 'BODY',
            text: 'Your order {{1}} is now {{2}}.',
          },
        ],
        namespace: 'farmico_mock_ns',
      },
    ];
  }

  validateWebhook(
    input: MetaWebhookVerificationInput,
  ): MetaWebhookVerificationResult {
    const expected =
      resolveWebhookVerifyToken(this.configService) ||
      'farmico-meta-webhook-verify';

    if (input.mode === 'subscribe' && input.verifyToken === expected) {
      return { ok: true, challenge: input.challenge };
    }

    return { ok: false };
  }

  verifyWebhookSignature(
    _rawBody: Buffer | string,
    _signatureHeader?: string,
  ): boolean {
    // Mock mode accepts webhook posts without Meta signatures.
    return true;
  }

  processWebhookEvent(payload: Record<string, unknown>): MetaWebhookProcessResult {
    return parseWhatsAppWebhookPayload(payload, {
      defaultPhoneNumberId: 'mock_phone_3001',
    });
  }

  async markMessageAsRead(): Promise<boolean> {
    return true;
  }
}
