import { WhatsAppMessageStatus } from './constants/meta.constants';
import { WhatsAppWebhookService } from './services/whatsapp-webhook.service';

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
          _id: { toString: () => 'msg1' },
          save: jest.fn(),
        };
        saved.push(row);
        return row;
      }),
    };

    const conversation = {
      _id: { toString: () => 'conv1' },
      lastMessageAt: null as Date | null,
      lastMessagePreview: '',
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
        // reuse mock provider parsing lightly
        const Mock = require('./adapters/mock-meta-whatsapp.provider')
          .MockMetaWhatsAppProvider;
        const mock = new Mock({
          get: () => 'farmico-meta-webhook-verify',
        });
        return mock.processWebhookEvent(payload);
      }),
      validateWebhook: jest.fn(),
      verifyWebhookSignature: jest.fn(() => true),
    };

    const encryption: any = {
      sanitizeForLogs: (v: any) => v,
    };

    const service = new WhatsAppWebhookService(
      provider,
      whatsappService,
      encryption,
      messageModel,
    );

    return { service, saved, messageModel, conversation, provider };
  };

  it('persists inbound messages and is idempotent on duplicate wamid', async () => {
    const { service, saved } = makeService();
    const payload = service.buildMockInboundPayload({
      from: '919876543210',
      text: 'Hello',
    });

    const first = await service.handleEvent(payload);
    expect(first.inbound[0].duplicate).toBe(false);
    expect(saved).toHaveLength(1);
    expect(saved[0].status).toBe(WhatsAppMessageStatus.RECEIVED);

    const second = await service.handleEvent(payload);
    expect(second.inbound[0].duplicate).toBe(true);
    expect(saved).toHaveLength(1);
  });

  it('updates status for existing outbound messages without creating duplicates', async () => {
    const { service, saved, messageModel } = makeService();
    saved.push({
      wamid: 'wamid.mock.out.99',
      status: WhatsAppMessageStatus.SENT,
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
});
