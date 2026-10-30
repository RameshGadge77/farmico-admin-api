import { HttpService } from '@nestjs/axios';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, timingSafeEqual } from 'crypto';
import { firstValueFrom } from 'rxjs';
import {
  META_GRAPH_API_BASE,
  WhatsAppMessageStatus,
  WhatsAppTemplateStatus,
} from '../constants/meta.constants';
import {
  MetaApiFailureException,
  MetaInvalidCredentialsException,
  MetaRateLimitException,
  MetaWebhookValidationException,
} from '../exceptions/meta.exceptions';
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
import {
  resolveAppId,
  resolveAppSecret,
  resolveGraphApiVersion,
  resolveWebhookVerifyToken,
} from '../utils/meta-config.util';
import { parseWhatsAppWebhookPayload } from '../utils/webhook-payload.parser';
import { CredentialEncryptionService } from '../services/credential-encryption.service';

/**
 * Real Meta Graph / WhatsApp Cloud API provider.
 * Requires META_APP_ID, META_APP_SECRET, and related env when mock mode is off.
 */
@Injectable()
export class MetaCloudWhatsAppProvider implements MetaWhatsAppProvider {
  private readonly logger = new Logger(MetaCloudWhatsAppProvider.name);

  constructor(
    private readonly configService: ConfigService,
    private readonly httpService: HttpService,
    private readonly encryption: CredentialEncryptionService,
  ) {}

  isMock(): boolean {
    return false;
  }

  private get graphVersion() {
    return resolveGraphApiVersion(this.configService);
  }

  private get baseUrl() {
    return `${META_GRAPH_API_BASE}/${this.graphVersion}`;
  }

  private requireAppCredentials() {
    const appId = resolveAppId(this.configService);
    const appSecret = resolveAppSecret(this.configService);
    if (!appId || !appSecret) {
      throw new MetaInvalidCredentialsException(
        'META_APP_ID and META_APP_SECRET are required when WHATSAPP_PROVIDER=meta (or META_MOCK_MODE=false)',
      );
    }
    return { appId, appSecret };
  }

  buildAuthorizationUrl(state: string): string {
    const { appId } = this.requireAppCredentials();
    const redirectUri = this.configService.get<string>('META_REDIRECT_URI');
    if (!redirectUri) {
      throw new MetaInvalidCredentialsException(
        'META_REDIRECT_URI is required for OAuth',
      );
    }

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
    });

    return `https://www.facebook.com/${this.graphVersion}/dialog/oauth?${params.toString()}`;
  }

  async exchangeAuthorizationCode(
    code: string,
  ): Promise<MetaOAuthExchangeResult> {
    const { appId, appSecret } = this.requireAppCredentials();
    const redirectUri = this.configService.get<string>('META_REDIRECT_URI');

    try {
      const { data } = await firstValueFrom(
        this.httpService.get(`${this.baseUrl}/oauth/access_token`, {
          params: {
            client_id: appId,
            client_secret: appSecret,
            redirect_uri: redirectUri,
            code,
          },
        }),
      );

      return {
        accessToken: data.access_token,
        tokenType: data.token_type,
        expiresIn: data.expires_in,
      };
    } catch (error: any) {
      this.handleAxiosError(error, 'Failed to exchange Meta authorization code');
    }
  }

  async getBusinessInformation(
    accessToken: string,
  ): Promise<MetaBusinessInfo | null> {
    try {
      const { data } = await firstValueFrom(
        this.httpService.get(`${this.baseUrl}/me/businesses`, {
          params: { access_token: accessToken, fields: 'id,name' },
        }),
      );
      const first = Array.isArray(data?.data) ? data.data[0] : null;
      if (!first) return null;
      return {
        businessId: String(first.id),
        businessName: String(first.name || 'Business'),
      };
    } catch (error: any) {
      this.handleAxiosError(error, 'Failed to fetch Meta business information');
    }
  }

  async getWhatsAppBusinessAccounts(
    accessToken: string,
    businessId?: string,
  ): Promise<MetaWabaInfo[]> {
    if (!businessId) return [];
    try {
      const { data } = await firstValueFrom(
        this.httpService.get(
          `${this.baseUrl}/${businessId}/owned_whatsapp_business_accounts`,
          {
            params: {
              access_token: accessToken,
              fields:
                'id,name,currency,timezone_id,message_template_namespace',
            },
          },
        ),
      );

      return (data?.data || []).map((item: any) => ({
        wabaId: String(item.id),
        name: String(item.name || item.id),
        currency: item.currency,
        timezone: item.timezone_id,
        messageTemplateNamespace: item.message_template_namespace,
      }));
    } catch (error: any) {
      this.handleAxiosError(error, 'Failed to fetch WhatsApp Business Accounts');
    }
  }

  async getPhoneNumbers(
    accessToken: string,
    wabaId: string,
  ): Promise<MetaPhoneNumberInfo[]> {
    try {
      const { data } = await firstValueFrom(
        this.httpService.get(`${this.baseUrl}/${wabaId}/phone_numbers`, {
          params: {
            access_token: accessToken,
            fields:
              'id,display_phone_number,verified_name,quality_rating,code_verification_status,platform_type',
          },
        }),
      );

      return (data?.data || []).map((item: any) => ({
        phoneNumberId: String(item.id),
        displayPhoneNumber: String(item.display_phone_number || ''),
        verifiedName: item.verified_name,
        qualityRating: item.quality_rating,
        codeVerificationStatus: item.code_verification_status,
        platformType: item.platform_type,
      }));
    } catch (error: any) {
      this.handleAxiosError(error, 'Failed to fetch WhatsApp phone numbers');
    }
  }

  async sendTextMessage(input: {
    accessToken: string;
    phoneNumberId: string;
    to: string;
    text: string;
  }): Promise<MetaSendTextResult> {
    try {
      const { data } = await firstValueFrom(
        this.httpService.post(
          `${this.baseUrl}/${input.phoneNumberId}/messages`,
          {
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            to: input.to.replace(/\D/g, ''),
            type: 'text',
            text: { preview_url: false, body: input.text },
          },
          {
            headers: { Authorization: `Bearer ${input.accessToken}` },
            timeout: 25_000,
          },
        ),
      );

      const wamid = data?.messages?.[0]?.id;
      if (!wamid) {
        throw new MetaApiFailureException('Meta did not return a message id');
      }

      return { wamid: String(wamid), status: WhatsAppMessageStatus.SENT };
    } catch (error: any) {
      this.handleAxiosError(error, 'Failed to send WhatsApp text message');
    }
  }

  async sendTemplateMessage(input: {
    accessToken: string;
    phoneNumberId: string;
    to: string;
    templateName: string;
    languageCode: string;
    components?: Record<string, unknown>[];
  }): Promise<MetaSendTemplateResult> {
    try {
      const { data } = await firstValueFrom(
        this.httpService.post(
          `${this.baseUrl}/${input.phoneNumberId}/messages`,
          {
            messaging_product: 'whatsapp',
            to: input.to.replace(/\D/g, ''),
            type: 'template',
            template: {
              name: input.templateName,
              language: { code: input.languageCode },
              components: input.components || [],
            },
          },
          {
            headers: { Authorization: `Bearer ${input.accessToken}` },
            timeout: 25_000,
          },
        ),
      );

      const wamid = data?.messages?.[0]?.id;
      if (!wamid) {
        throw new MetaApiFailureException('Meta did not return a message id');
      }

      return { wamid: String(wamid), status: WhatsAppMessageStatus.SENT };
    } catch (error: any) {
      this.handleAxiosError(error, 'Failed to send WhatsApp template message');
    }
  }

  async getTemplates(
    accessToken: string,
    wabaId: string,
  ): Promise<MetaTemplateInfo[]> {
    try {
      const { data } = await firstValueFrom(
        this.httpService.get(
          `${this.baseUrl}/${wabaId}/message_templates`,
          {
            params: {
              access_token: accessToken,
              fields: 'id,name,language,status,category,components',
              limit: 100,
            },
          },
        ),
      );

      return (data?.data || []).map((item: any) => ({
        templateId: String(item.id),
        name: String(item.name),
        language: String(item.language || 'en'),
        category: item.category,
        status: this.mapTemplateStatus(item.status),
        components: item.components || [],
      }));
    } catch (error: any) {
      this.handleAxiosError(error, 'Failed to fetch WhatsApp templates');
    }
  }

  validateWebhook(
    input: MetaWebhookVerificationInput,
  ): MetaWebhookVerificationResult {
    const expected = resolveWebhookVerifyToken(this.configService);
    if (!expected) {
      throw new MetaWebhookValidationException(
        'WHATSAPP_WEBHOOK_VERIFY_TOKEN (or META_WEBHOOK_VERIFY_TOKEN) is not configured',
      );
    }

    if (input.mode === 'subscribe' && input.verifyToken === expected) {
      return { ok: true, challenge: input.challenge };
    }

    return { ok: false };
  }

  verifyWebhookSignature(
    rawBody: Buffer | string,
    signatureHeader?: string,
  ): boolean {
    const appSecret = resolveAppSecret(this.configService);
    if (!appSecret) {
      this.logger.warn('App secret missing — webhook signature rejected');
      return false;
    }
    if (!signatureHeader?.startsWith('sha256=')) return false;

    const expected = createHmac('sha256', appSecret)
      .update(rawBody)
      .digest('hex');
    const provided = signatureHeader.slice('sha256='.length);

    try {
      const a = Buffer.from(expected, 'utf8');
      const b = Buffer.from(provided, 'utf8');
      return a.length === b.length && timingSafeEqual(a, b);
    } catch {
      return false;
    }
  }

  processWebhookEvent(payload: Record<string, unknown>): MetaWebhookProcessResult {
    return parseWhatsAppWebhookPayload(payload, {
      sanitize: (value) => this.encryption.sanitizeForLogs(value),
    });
  }

  async markMessageAsRead(input: {
    accessToken: string;
    phoneNumberId: string;
    messageId: string;
  }): Promise<boolean> {
    try {
      await firstValueFrom(
        this.httpService.post(
          `${this.baseUrl}/${input.phoneNumberId}/messages`,
          {
            messaging_product: 'whatsapp',
            status: 'read',
            message_id: input.messageId,
          },
          {
            headers: { Authorization: `Bearer ${input.accessToken}` },
          },
        ),
      );
      return true;
    } catch (error: any) {
      this.handleAxiosError(error, 'Failed to mark WhatsApp message as read');
    }
  }

  private mapTemplateStatus(status?: string): WhatsAppTemplateStatus {
    const normalized = String(status || '').toUpperCase();
    if (
      Object.values(WhatsAppTemplateStatus).includes(
        normalized as WhatsAppTemplateStatus,
      )
    ) {
      return normalized as WhatsAppTemplateStatus;
    }
    return WhatsAppTemplateStatus.UNKNOWN;
  }

  private handleAxiosError(error: any, fallbackMessage: string): never {
    const status = error?.response?.status;
    const data = error?.response?.data;
    const safe = this.encryption.sanitizeForLogs(
      (data && typeof data === 'object' ? data : { message: fallbackMessage }) as Record<
        string,
        unknown
      >,
    );
    this.logger.error(`${fallbackMessage}: ${JSON.stringify(safe)}`);

    if (status === 401 || status === 403) {
      throw new MetaInvalidCredentialsException(fallbackMessage);
    }
    if (status === 429) {
      throw new MetaRateLimitException(fallbackMessage);
    }
    throw new MetaApiFailureException(fallbackMessage, safe);
  }
}
