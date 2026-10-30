import {
  WhatsAppMessageStatus,
  WhatsAppMessageType,
  WhatsAppTemplateStatus,
} from '../constants/meta.constants';

export type MetaOAuthExchangeResult = {
  accessToken: string;
  tokenType?: string;
  expiresIn?: number;
  scopes?: string[];
};

export type MetaBusinessInfo = {
  businessId: string;
  businessName: string;
};

export type MetaWabaInfo = {
  wabaId: string;
  name: string;
  currency?: string;
  timezone?: string;
  messageTemplateNamespace?: string;
};

export type MetaPhoneNumberInfo = {
  phoneNumberId: string;
  displayPhoneNumber: string;
  verifiedName?: string;
  qualityRating?: string;
  codeVerificationStatus?: string;
  platformType?: string;
};

export type MetaSendTextResult = {
  wamid: string;
  status: WhatsAppMessageStatus;
};

export type MetaSendTemplateResult = {
  wamid: string;
  status: WhatsAppMessageStatus;
};

export type MetaTemplateInfo = {
  templateId: string;
  name: string;
  language: string;
  category?: string;
  status: WhatsAppTemplateStatus;
  components?: Record<string, unknown>[];
  namespace?: string;
};

export type MetaWebhookVerificationInput = {
  mode?: string;
  verifyToken?: string;
  challenge?: string;
};

export type MetaWebhookVerificationResult = {
  ok: boolean;
  challenge?: string;
};

export type MetaParsedInboundMessage = {
  wamid: string;
  phoneNumberId: string;
  customerPhoneNumber: string;
  customerName?: string;
  messageType: WhatsAppMessageType;
  text?: string;
  timestamp: Date;
  media?: {
    id?: string;
    mimeType?: string;
    sha256?: string;
    caption?: string;
    filename?: string;
  };
  location?: {
    latitude: number;
    longitude: number;
    name?: string;
    address?: string;
  };
  contacts?: Record<string, unknown>[];
  interactive?: {
    type?: string;
    buttonReply?: { id?: string; title?: string };
    listReply?: { id?: string; title?: string; description?: string };
  };
  raw?: Record<string, unknown>;
};

export type MetaParsedStatusUpdate = {
  wamid: string;
  status: WhatsAppMessageStatus;
  timestamp: Date;
  recipientId?: string;
  errors?: Array<{ code?: string | number; title?: string; message?: string }>;
  raw?: Record<string, unknown>;
};

export type MetaWebhookProcessResult = {
  inboundMessages: MetaParsedInboundMessage[];
  statusUpdates: MetaParsedStatusUpdate[];
};

export interface MetaWhatsAppProvider {
  isMock(): boolean;

  buildAuthorizationUrl(state: string): string;

  exchangeAuthorizationCode(code: string): Promise<MetaOAuthExchangeResult>;

  getBusinessInformation(
    accessToken: string,
  ): Promise<MetaBusinessInfo | null>;

  getWhatsAppBusinessAccounts(
    accessToken: string,
    businessId?: string,
  ): Promise<MetaWabaInfo[]>;

  getPhoneNumbers(
    accessToken: string,
    wabaId: string,
  ): Promise<MetaPhoneNumberInfo[]>;

  sendTextMessage(input: {
    accessToken: string;
    phoneNumberId: string;
    to: string;
    text: string;
  }): Promise<MetaSendTextResult>;

  sendTemplateMessage(input: {
    accessToken: string;
    phoneNumberId: string;
    to: string;
    templateName: string;
    languageCode: string;
    components?: Record<string, unknown>[];
  }): Promise<MetaSendTemplateResult>;

  getTemplates(
    accessToken: string,
    wabaId: string,
  ): Promise<MetaTemplateInfo[]>;

  validateWebhook(
    input: MetaWebhookVerificationInput,
  ): MetaWebhookVerificationResult;

  verifyWebhookSignature?(
    rawBody: Buffer | string,
    signatureHeader?: string,
  ): boolean;

  processWebhookEvent(payload: Record<string, unknown>): MetaWebhookProcessResult;

  markMessageAsRead?(input: {
    accessToken: string;
    phoneNumberId: string;
    messageId: string;
  }): Promise<boolean>;
}
