import {
  META_MESSAGE_STATUS_MAP,
  WhatsAppMessageStatus,
  WhatsAppMessageType,
} from '../constants/meta.constants';
import {
  MetaParsedInboundMessage,
  MetaParsedStatusUpdate,
  MetaWebhookProcessResult,
} from '../interfaces/meta-whatsapp.provider';

type SanitizeFn = (value: Record<string, unknown>) => Record<string, unknown>;

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function mapMessageType(type: string): WhatsAppMessageType {
  switch (type) {
    case 'text':
      return WhatsAppMessageType.TEXT;
    case 'image':
      return WhatsAppMessageType.IMAGE;
    case 'document':
      return WhatsAppMessageType.DOCUMENT;
    case 'audio':
      return WhatsAppMessageType.AUDIO;
    case 'video':
      return WhatsAppMessageType.VIDEO;
    case 'sticker':
      return WhatsAppMessageType.STICKER;
    case 'location':
      return WhatsAppMessageType.LOCATION;
    case 'contacts':
      return WhatsAppMessageType.CONTACTS;
    case 'interactive':
    case 'button':
      return WhatsAppMessageType.INTERACTIVE;
    default:
      return WhatsAppMessageType.UNKNOWN;
  }
}

function extractMedia(
  msg: Record<string, unknown>,
  type: string,
): MetaParsedInboundMessage['media'] | undefined {
  const mediaKeys = ['image', 'document', 'audio', 'video', 'sticker'] as const;
  const key = mediaKeys.find((k) => k === type || msg[k]);
  if (!key) return undefined;
  const media = asRecord(msg[key]);
  if (!Object.keys(media).length) return undefined;
  return {
    id: media.id ? String(media.id) : undefined,
    mimeType: media.mime_type ? String(media.mime_type) : undefined,
    sha256: media.sha256 ? String(media.sha256) : undefined,
    caption: media.caption ? String(media.caption) : undefined,
    filename: media.filename ? String(media.filename) : undefined,
  };
}

function extractText(
  msg: Record<string, unknown>,
  type: string,
): string | undefined {
  const textBody = asRecord(msg.text).body;
  if (textBody) return String(textBody);

  if (type === 'interactive' || type === 'button') {
    const interactive = asRecord(msg.interactive);
    const buttonReply = asRecord(interactive.button_reply);
    const listReply = asRecord(interactive.list_reply);
    const legacyButton = asRecord(msg.button);
    const title =
      buttonReply.title ||
      listReply.title ||
      legacyButton.text ||
      legacyButton.payload;
    const id = buttonReply.id || listReply.id || legacyButton.payload;
    if (title && id) return `${String(title)} (${String(id)})`;
    if (title) return String(title);
    if (id) return String(id);
  }

  if (type === 'location') {
    const location = asRecord(msg.location);
    const name = location.name ? String(location.name) : '';
    const address = location.address ? String(location.address) : '';
    const lat = location.latitude;
    const lng = location.longitude;
    if (name || address) return [name, address].filter(Boolean).join(' — ');
    if (lat !== undefined && lng !== undefined) {
      return `${lat},${lng}`;
    }
  }

  if (type === 'contacts') {
    const contacts = Array.isArray(msg.contacts) ? msg.contacts : [];
    const names = contacts
      .map((c) => {
        const formatted = asRecord(asRecord(c).name).formatted_name;
        return formatted ? String(formatted) : '';
      })
      .filter(Boolean);
    if (names.length) return names.join(', ');
  }

  const caption = extractMedia(msg, type)?.caption;
  return caption;
}

function extractInteractive(msg: Record<string, unknown>) {
  const interactive = asRecord(msg.interactive);
  const buttonReplyRaw = asRecord(interactive.button_reply);
  const listReplyRaw = asRecord(interactive.list_reply);
  const legacyButton = asRecord(msg.button);

  const buttonReply = Object.keys(buttonReplyRaw).length
    ? buttonReplyRaw
    : Object.keys(legacyButton).length
      ? {
          id: legacyButton.payload,
          title: legacyButton.text || legacyButton.payload,
        }
      : {};
  const listReply = listReplyRaw;

  if (!Object.keys(buttonReply).length && !Object.keys(listReply).length) {
    return undefined;
  }

  return {
    type: String(
      interactive.type || (Object.keys(legacyButton).length ? 'button_reply' : 'unknown'),
    ),
    buttonReply: Object.keys(buttonReply).length
      ? {
          id: buttonReply.id ? String(buttonReply.id) : undefined,
          title: buttonReply.title ? String(buttonReply.title) : undefined,
        }
      : undefined,
    listReply: Object.keys(listReply).length
      ? {
          id: listReply.id ? String(listReply.id) : undefined,
          title: listReply.title ? String(listReply.title) : undefined,
          description: listReply.description
            ? String(listReply.description)
            : undefined,
        }
      : undefined,
  };
}

function extractLocation(msg: Record<string, unknown>) {
  const location = asRecord(msg.location);
  if (!Object.keys(location).length) return undefined;
  const latitude = Number(location.latitude);
  const longitude = Number(location.longitude);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return undefined;
  return {
    latitude,
    longitude,
    name: location.name ? String(location.name) : undefined,
    address: location.address ? String(location.address) : undefined,
  };
}

/**
 * Parse Meta WhatsApp Cloud API webhook payloads into inbound messages + status updates.
 * Unknown message types are mapped to UNKNOWN without throwing.
 */
export function parseWhatsAppWebhookPayload(
  payload: Record<string, unknown>,
  options?: {
    defaultPhoneNumberId?: string;
    sanitize?: SanitizeFn;
  },
): MetaWebhookProcessResult {
  const inboundMessages: MetaParsedInboundMessage[] = [];
  const statusUpdates: MetaParsedStatusUpdate[] = [];
  const sanitize = options?.sanitize || ((v) => v);

  const entry = Array.isArray(payload.entry) ? payload.entry : [];
  for (const item of entry) {
    const changes = Array.isArray(asRecord(item).changes)
      ? (asRecord(item).changes as unknown[])
      : [];

    for (const change of changes) {
      const changeRecord = asRecord(change);
      if (changeRecord.field && changeRecord.field !== 'messages') continue;

      const value = asRecord(changeRecord.value);
      const metadata = asRecord(value.metadata);
      const phoneNumberId = metadata.phone_number_id
        ? String(metadata.phone_number_id)
        : options?.defaultPhoneNumberId || '';

      const contacts = Array.isArray(value.contacts) ? value.contacts : [];
      const contactName = asRecord(asRecord(contacts[0]).profile).name
        ? String(asRecord(asRecord(contacts[0]).profile).name)
        : undefined;

      for (const rawMsg of Array.isArray(value.messages) ? value.messages : []) {
        try {
          const msg = asRecord(rawMsg);
          if (!msg.id) continue;
          const type = String(msg.type || 'text').toLowerCase();
          inboundMessages.push({
            wamid: String(msg.id),
            phoneNumberId,
            customerPhoneNumber: String(msg.from || ''),
            customerName: contactName,
            messageType: mapMessageType(type),
            text: extractText(msg, type),
            timestamp: new Date(Number(msg.timestamp || Date.now() / 1000) * 1000),
            media: extractMedia(msg, type),
            location: type === 'location' ? extractLocation(msg) : undefined,
            contacts:
              type === 'contacts' && Array.isArray(msg.contacts)
                ? (msg.contacts as Record<string, unknown>[])
                : undefined,
            interactive:
              type === 'interactive' || type === 'button'
                ? extractInteractive(msg)
                : undefined,
            raw: sanitize({
              id: msg.id,
              type: msg.type,
              timestamp: msg.timestamp,
            }),
          });
        } catch {
          // Skip malformed individual messages; continue processing the payload.
        }
      }

      for (const rawStatus of Array.isArray(value.statuses)
        ? value.statuses
        : []) {
        try {
          const st = asRecord(rawStatus);
          if (!st.id) continue;
          const mapped =
            META_MESSAGE_STATUS_MAP[String(st.status || '').toLowerCase()] ||
            WhatsAppMessageStatus.SENT;
          const errors = Array.isArray(st.errors)
            ? st.errors.map((e) => {
                const err = asRecord(e);
                return {
                  code: err.code as string | number | undefined,
                  title: err.title ? String(err.title) : undefined,
                  message: err.message ? String(err.message) : undefined,
                };
              })
            : undefined;

          statusUpdates.push({
            wamid: String(st.id),
            status: mapped,
            timestamp: new Date(
              Number(st.timestamp || Date.now() / 1000) * 1000,
            ),
            recipientId: st.recipient_id
              ? String(st.recipient_id)
              : undefined,
            errors,
            raw: sanitize({
              id: st.id,
              status: st.status,
              timestamp: st.timestamp,
            }),
          });
        } catch {
          // Skip malformed status rows.
        }
      }
    }
  }

  return { inboundMessages, statusUpdates };
}
