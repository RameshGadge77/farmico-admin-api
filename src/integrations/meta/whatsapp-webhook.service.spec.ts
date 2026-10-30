import { ConfigService } from '@nestjs/config';
import { createHmac } from 'crypto';
import { MockMetaWhatsAppProvider } from './adapters/mock-meta-whatsapp.provider';
import { MetaCloudWhatsAppProvider } from './adapters/meta-cloud-whatsapp.provider';
import {
  WhatsAppMessageStatus,
  WhatsAppMessageType,
} from './constants/meta.constants';
import { MetaWebhookValidationException } from './exceptions/meta.exceptions';
import { CredentialEncryptionService } from './services/credential-encryption.service';
import { WhatsAppWebhookService } from './services/whatsapp-webhook.service';
import { shouldApplyMessageStatus } from './utils/message-status.util';
import { parseWhatsAppWebhookPayload } from './utils/webhook-payload.parser';
import {
  resolveWhatsAppProviderMode,
  shouldEnforceWebhookSignature,
} from './utils/meta-config.util';

function mockConfig(overrides: Record<string, string> = {}) {
  const values: Record<string, string> = {
    META_MOCK_MODE: 'true',
    META_WEBHOOK_VERIFY_TOKEN: 'farmico-meta-webhook-verify',
    WHATSAPP_WEBHOOK_VERIFY_TOKEN: 'farmico-meta-webhook-verify',
    META_REDIRECT_URI: 'http://localhost:3000/integrations/meta/callback',
    META_APP_ID: 'mock-app',
    META_GRAPH_API_VERSION: 'v21.0',
    JWT_SECRET: 'test-jwt-secret-for-encryption-unit-tests',
    ...overrides,
  };
  return {
    get: (key: string) => values[key],
  } as ConfigService;
}

describe('WhatsAppWebhookService persistence helpers', () => {
  const makeService = () => {
    const saved: any[] = [];
    const messageModel: any = {
      findOne: jest.fn(async ({ wamid }) =>
        saved.find((m) => m.wamid === wamid) || null,
      ),
      create: jest.fn(async (doc) => {
        if (saved.some((m) => m.wamid === doc.wamid)) {
          const err: any = new Error('duplicate');
          err.code = 11000;
          throw err;
        }
        const row = {
          ...doc,
          statusHistory: doc.statusHistory || [],
          _id: { toString: () => 'msg1' },
          save: jest.fn(async function (this: any) {
            return this;
          }),
        };
        saved.push(row);
        return row;
      }),
    };

    const conversation = {
      _id: { toString: () => 'conv1' },
      lastMessageAt: null as Date | null,
      lastMessagePreview: '',
      unreadCount: 0,
      customerName: undefined as string | undefined,
      save: jest.fn(async function (this: any) {
        return this;
      }),
    };

    const whatsappService: any = {
      findOrCreateConversation: jest.fn(async () => conversation),
      toSafeMessage: jest.fn((m) => ({ wamid: m.wamid, status: m.status })),
    };

    const provider: any = {
      isMock: () => true,
      processWebhookEvent: jest.fn((payload) => {
        const mock = new MockMetaWhatsAppProvider(mockConfig());
        return mock.processWebhookEvent(payload);
      }),
      validateWebhook: jest.fn((input) => {
        const mock = new MockMetaWhatsAppProvider(mockConfig());
        return mock.validateWebhook(input);
      }),
      verifyWebhookSignature: jest.fn(() => true),
    };

    const encryption: any = {
      sanitizeForLogs: (v: any) => v,
    };

    const service = new WhatsAppWebhookService(
      provider,
      whatsappService,
      encryption,
      mockConfig(),
      messageModel,
    );

    return { service, saved, messageModel, conversation, provider };
  };

  it('persists inbound messages and is idempotent on duplicate wamid', async () => {
    const { service, saved, conversation } = makeService();
    const payload = service.buildMockInboundPayload({
      from: '919876543210',
      text: 'Hello',
    });

    const first = await service.handleEvent(payload);
    expect(first.inbound[0].duplicate).toBe(false);
    expect(saved).toHaveLength(1);
    expect(saved[0].status).toBe(WhatsAppMessageStatus.RECEIVED);
    expect(conversation.unreadCount).toBe(1);

    const second = await service.handleEvent(payload);
    expect(second.inbound[0].duplicate).toBe(true);
    expect(saved).toHaveLength(1);
    expect(conversation.unreadCount).toBe(1);
  });

  it('updates status for existing outbound messages without creating duplicates', async () => {
    const { service, saved, messageModel } = makeService();
    saved.push({
      wamid: 'wamid.mock.out.99',
      status: WhatsAppMessageStatus.SENT,
      statusHistory: [],
      save: jest.fn(async function (this: any) {
        return this;
      }),
    });

    messageModel.findOne = jest.fn(async ({ wamid }) =>
      saved.find((m) => m.wamid === wamid),
    );

    const payload = service.buildMockStatusPayload({
      wamid: 'wamid.mock.out.99',
      status: 'read',
    });

    const result = await service.handleEvent(payload);
    expect(result.statuses[0].updated).toBe(true);
    expect(result.statuses[0].status).toBe(WhatsAppMessageStatus.READ);
    expect(saved).toHaveLength(1);
  });

  it('ignores out-of-order status downgrades', async () => {
    const { service, saved, messageModel } = makeService();
    saved.push({
      wamid: 'wamid.mock.out.100',
      status: WhatsAppMessageStatus.READ,
      statusHistory: [{ status: WhatsAppMessageStatus.READ, at: new Date() }],
      save: jest.fn(async function (this: any) {
        return this;
      }),
    });
    messageModel.findOne = jest.fn(async ({ wamid }) =>
      saved.find((m) => m.wamid === wamid),
    );

    const payload = service.buildMockStatusPayload({
      wamid: 'wamid.mock.out.100',
      status: 'delivered',
    });
    const result = await service.handleEvent(payload);
    expect(result.statuses[0].updated).toBe(false);
    expect(result.statuses[0].reason).toBe('out_of_order');
    expect(saved[0].status).toBe(WhatsAppMessageStatus.READ);
  });

  it('verifies subscription challenge and rejects bad tokens', () => {
    const { service } = makeService();
    expect(
      service.verifySubscription({
        'hub.mode': 'subscribe',
        'hub.verify_token': 'farmico-meta-webhook-verify',
        'hub.challenge': 'challenge-123',
      }),
    ).toBe('challenge-123');

    expect(() =>
      service.verifySubscription({
        'hub.mode': 'subscribe',
        'hub.verify_token': 'wrong',
        'hub.challenge': 'challenge-123',
      }),
    ).toThrow(MetaWebhookValidationException);
  });
});

describe('parseWhatsAppWebhookPayload', () => {
  it('parses text, image, document, interactive, location, contacts and unknown types', () => {
    const parsed = parseWhatsAppWebhookPayload({
      object: 'whatsapp_business_account',
      entry: [
        {
          changes: [
            {
              field: 'messages',
              value: {
                metadata: { phone_number_id: 'phone_1' },
                contacts: [{ profile: { name: 'Buyer' }, wa_id: '15550001111' }],
                messages: [
                  {
                    from: '15550001111',
                    id: 'wamid.text.1',
                    timestamp: '1710000000',
                    type: 'text',
                    text: { body: 'Hello' },
                  },
                  {
                    from: '15550001111',
                    id: 'wamid.image.1',
                    timestamp: '1710000001',
                    type: 'image',
                    image: {
                      id: 'media_1',
                      mime_type: 'image/jpeg',
                      caption: 'Lot photo',
                    },
                  },
                  {
                    from: '15550001111',
                    id: 'wamid.doc.1',
                    timestamp: '1710000002',
                    type: 'document',
                    document: {
                      id: 'media_2',
                      mime_type: 'application/pdf',
                      filename: 'invoice.pdf',
                    },
                  },
                  {
                    from: '15550001111',
                    id: 'wamid.interactive.1',
                    timestamp: '1710000003',
                    type: 'interactive',
                    interactive: {
                      type: 'button_reply',
                      button_reply: { id: 'btn_yes', title: 'Yes' },
                    },
                  },
                  {
                    from: '15550001111',
                    id: 'wamid.location.1',
                    timestamp: '1710000004',
                    type: 'location',
                    location: {
                      latitude: 28.61,
                      longitude: 77.2,
                      name: 'Warehouse',
                    },
                  },
                  {
                    from: '15550001111',
                    id: 'wamid.contacts.1',
                    timestamp: '1710000005',
                    type: 'contacts',
                    contacts: [
                      { name: { formatted_name: 'Broker Desk' } },
                    ],
                  },
                  {
                    from: '15550001111',
                    id: 'wamid.unknown.1',
                    timestamp: '1710000006',
                    type: 'reaction',
                    reaction: { emoji: '👍' },
                  },
                ],
              },
            },
          ],
        },
      ],
    });

    expect(parsed.inboundMessages).toHaveLength(7);
    expect(parsed.inboundMessages[0].messageType).toBe(WhatsAppMessageType.TEXT);
    expect(parsed.inboundMessages[1].messageType).toBe(WhatsAppMessageType.IMAGE);
    expect(parsed.inboundMessages[2].messageType).toBe(
      WhatsAppMessageType.DOCUMENT,
    );
    expect(parsed.inboundMessages[3].messageType).toBe(
      WhatsAppMessageType.INTERACTIVE,
    );
    expect(parsed.inboundMessages[3].interactive?.buttonReply?.id).toBe(
      'btn_yes',
    );
    expect(parsed.inboundMessages[4].messageType).toBe(
      WhatsAppMessageType.LOCATION,
    );
    expect(parsed.inboundMessages[5].messageType).toBe(
      WhatsAppMessageType.CONTACTS,
    );
    expect(parsed.inboundMessages[6].messageType).toBe(
      WhatsAppMessageType.UNKNOWN,
    );
  });

  it('parses multiple status events including failed', () => {
    const parsed = parseWhatsAppWebhookPayload({
      entry: [
        {
          changes: [
            {
              field: 'messages',
              value: {
                statuses: [
                  { id: 'w1', status: 'sent', timestamp: '1' },
                  { id: 'w2', status: 'delivered', timestamp: '2' },
                  { id: 'w3', status: 'read', timestamp: '3' },
                  {
                    id: 'w4',
                    status: 'failed',
                    timestamp: '4',
                    errors: [{ code: 131026, title: 'Message undeliverable' }],
                  },
                ],
              },
            },
          ],
        },
      ],
    });

    expect(parsed.statusUpdates.map((s) => s.status)).toEqual([
      WhatsAppMessageStatus.SENT,
      WhatsAppMessageStatus.DELIVERED,
      WhatsAppMessageStatus.READ,
      WhatsAppMessageStatus.FAILED,
    ]);
    expect(parsed.statusUpdates[3].errors?.[0].code).toBe(131026);
  });
});

describe('shouldApplyMessageStatus', () => {
  it('allows progression and rejects downgrades', () => {
    expect(
      shouldApplyMessageStatus(
        WhatsAppMessageStatus.SENT,
        WhatsAppMessageStatus.DELIVERED,
      ),
    ).toBe(true);
    expect(
      shouldApplyMessageStatus(
        WhatsAppMessageStatus.READ,
        WhatsAppMessageStatus.DELIVERED,
      ),
    ).toBe(false);
    expect(
      shouldApplyMessageStatus(
        WhatsAppMessageStatus.SENT,
        WhatsAppMessageStatus.FAILED,
      ),
    ).toBe(true);
    expect(
      shouldApplyMessageStatus(
        WhatsAppMessageStatus.FAILED,
        WhatsAppMessageStatus.DELIVERED,
      ),
    ).toBe(false);
  });
});

describe('MetaCloudWhatsAppProvider webhook signature', () => {
  it('validates X-Hub-Signature-256 against the exact raw body', () => {
    const appSecret = 'meta-app-secret';
    const encryption = new CredentialEncryptionService(mockConfig());
    encryption.onModuleInit();

    const provider = new MetaCloudWhatsAppProvider(
      mockConfig({
        META_MOCK_MODE: 'false',
        META_APP_ID: 'app',
        META_APP_SECRET: appSecret,
      }),
      {} as any,
      encryption,
    );

    const body = Buffer.from('{"object":"whatsapp_business_account"}');
    const digest = createHmac('sha256', appSecret).update(body).digest('hex');

    expect(provider.verifyWebhookSignature(body, `sha256=${digest}`)).toBe(true);
    expect(provider.verifyWebhookSignature(body, 'sha256=deadbeef')).toBe(false);
    expect(provider.verifyWebhookSignature(body, undefined)).toBe(false);

    const tampered = Buffer.from('{"object":"whatsapp_business_account","x":1}');
    expect(provider.verifyWebhookSignature(tampered, `sha256=${digest}`)).toBe(
      false,
    );
  });

  it('rejects signatures when app secret is missing', () => {
    const encryption = new CredentialEncryptionService(mockConfig());
    encryption.onModuleInit();
    const provider = new MetaCloudWhatsAppProvider(
      mockConfig({
        META_MOCK_MODE: 'false',
        META_APP_ID: 'app',
        META_APP_SECRET: '',
      }),
      {} as any,
      encryption,
    );
    expect(
      provider.verifyWebhookSignature('{}', 'sha256=abc'),
    ).toBe(false);
  });
});

describe('provider / signature config', () => {
  it('selects meta provider via WHATSAPP_PROVIDER', () => {
    expect(resolveWhatsAppProviderMode(mockConfig({ WHATSAPP_PROVIDER: 'meta' }))).toBe(
      'meta',
    );
    expect(resolveWhatsAppProviderMode(mockConfig({ WHATSAPP_PROVIDER: 'mock' }))).toBe(
      'mock',
    );
    expect(resolveWhatsAppProviderMode(mockConfig({ META_MOCK_MODE: 'false' }))).toBe(
      'meta',
    );
    expect(resolveWhatsAppProviderMode(mockConfig())).toBe('mock');
  });

  it('enforces signature validation in production for real mode', () => {
    expect(
      shouldEnforceWebhookSignature(
        mockConfig({ NODE_ENV: 'production' }),
        false,
      ),
    ).toBe(true);
    expect(
      shouldEnforceWebhookSignature(
        mockConfig({
          NODE_ENV: 'development',
          WHATSAPP_WEBHOOK_SIGNATURE_VALIDATION: 'false',
        }),
        false,
      ),
    ).toBe(false);
    expect(
      shouldEnforceWebhookSignature(mockConfig({ NODE_ENV: 'production' }), true),
    ).toBe(false);
  });
});
