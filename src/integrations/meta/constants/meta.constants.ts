export const META_WHATSAPP_PROVIDER = Symbol('META_WHATSAPP_PROVIDER');

export const META_GRAPH_API_BASE = 'https://graph.facebook.com';

export const DEFAULT_META_GRAPH_API_VERSION = 'v21.0';

export enum MetaConnectionStatus {
  DISCONNECTED = 'DISCONNECTED',
  PENDING = 'PENDING',
  CONNECTED = 'CONNECTED',
  EXPIRED = 'EXPIRED',
  ERROR = 'ERROR',
}

export enum WhatsAppEntityStatus {
  ACTIVE = 'ACTIVE',
  INACTIVE = 'INACTIVE',
  PENDING = 'PENDING',
  ERROR = 'ERROR',
}

export enum WhatsAppConversationStatus {
  OPEN = 'OPEN',
  CLOSED = 'CLOSED',
}

export enum WhatsAppMessageDirection {
  INBOUND = 'INBOUND',
  OUTBOUND = 'OUTBOUND',
}

export enum WhatsAppMessageStatus {
  QUEUED = 'QUEUED',
  SENT = 'SENT',
  DELIVERED = 'DELIVERED',
  READ = 'READ',
  FAILED = 'FAILED',
  RECEIVED = 'RECEIVED',
}

export enum WhatsAppMessageType {
  TEXT = 'TEXT',
  TEMPLATE = 'TEMPLATE',
  IMAGE = 'IMAGE',
  DOCUMENT = 'DOCUMENT',
  AUDIO = 'AUDIO',
  VIDEO = 'VIDEO',
  STICKER = 'STICKER',
  LOCATION = 'LOCATION',
  CONTACTS = 'CONTACTS',
  INTERACTIVE = 'INTERACTIVE',
  UNKNOWN = 'UNKNOWN',
}

export enum WhatsAppTemplateStatus {
  APPROVED = 'APPROVED',
  PENDING = 'PENDING',
  REJECTED = 'REJECTED',
  PAUSED = 'PAUSED',
  DISABLED = 'DISABLED',
  UNKNOWN = 'UNKNOWN',
}

export const META_MESSAGE_STATUS_MAP: Record<string, WhatsAppMessageStatus> = {
  queued: WhatsAppMessageStatus.QUEUED,
  sent: WhatsAppMessageStatus.SENT,
  delivered: WhatsAppMessageStatus.DELIVERED,
  read: WhatsAppMessageStatus.READ,
  failed: WhatsAppMessageStatus.FAILED,
};
