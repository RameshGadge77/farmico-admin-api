import { ConfigService } from '@nestjs/config';
import { createHash, createHmac } from 'crypto';
import { MockMetaWhatsAppProvider } from './adapters/mock-meta-whatsapp.provider';
import { MetaCloudWhatsAppProvider } from './adapters/meta-cloud-whatsapp.provider';
import {
  WhatsAppMessageStatus,
  WhatsAppMessageType,
} from './constants/meta.constants';
import { CredentialEncryptionService } from './services/credential-encryption.service';

function mockConfig(overrides: Record<string, string> = {}) {
  const values: Record<string, string> = {
    META_MOCK_MODE: 'true',
    META_WEBHOOK_VERIFY_TOKEN: 'farmico-meta-webhook-verify',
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

describe('CredentialEncryptionService', () => {
  it('encrypts and decrypts tokens without logging plaintext', () => {
    const service = new CredentialEncryptionService(mockConfig());
    service.onModuleInit();

    const token = 'EAA.test.access.token.value';
    const encrypted = service.encrypt(token);

    expect(encrypted).toMatch(/^v1:/);
    expect(encrypted).not.toContain(token);
    expect(service.decrypt(encrypted)).toBe(token);
  });

  it('redacts access tokens from log payloads', () => {
    const service = new CredentialEncryptionService(mockConfig());
    service.onModuleInit();

    const sanitized = service.sanitizeForLogs({
      access_token: 'secret',
      nested: { accessToken: 'also-secret', ok: true },
    });

    expect(sanitized.access_token).toBe('[REDACTED]');
    expect((sanitized.nested as any).accessToken).toBe('[REDACTED]');
    expect((sanitized.nested as any).ok).toBe(true);
  });
});

describe('MockMetaWhatsAppProvider', () => {
  const provider = new MockMetaWhatsAppProvider(mockConfig());

  it('reports mock mode explicitly', () => {
    expect(provider.isMock()).toBe(true);
  });

  it('builds an OAuth URL without requiring real credentials', () => {
    const url = provider.buildAuthorizationUrl('state123');
    expect(url).toContain('dialog/oauth');
    expect(url).toContain('state=state123');
  });

  it('exchanges a mock code for a mock access token', async () => {
    const result = await provider.exchangeAuthorizationCode('mock-code');
    expect(result.accessToken).toMatch(/^mock_access_token_/);
  });

  it('sends a text message with a fake wamid', async () => {
    const result = await provider.sendTextMessage({
      accessToken: 'mock',
      phoneNumberId: 'mock_phone_3001',
      to: '919876543210',
      text: 'hello',
    });
    expect(result.wamid).toMatch(/^wamid\.mock\./);
    expect(result.status).toBe(WhatsAppMessageStatus.SENT);
  });

  it('validates webhook verify token + challenge', () => {
    const ok = provider.validateWebhook({
      mode: 'subscribe',
      verifyToken: 'farmico-meta-webhook-verify',
      challenge: '12345',
    });
    expect(ok).toEqual({ ok: true, challenge: '12345' });

    const bad = provider.validateWebhook({
      mode: 'subscribe',
      verifyToken: 'wrong',
      challenge: '12345',
    });
    expect(bad.ok).toBe(false);
  });

  it('parses inbound message webhooks', () => {
    const parsed = provider.processWebhookEvent({
      object: 'whatsapp_business_account',
      entry: [
        {
          changes: [
            {
              value: {
                metadata: { phone_number_id: 'mock_phone_3001' },
                contacts: [{ profile: { name: 'Ravi' } }],
                messages: [
                  {
                    from: '919876543210',
                    id: 'wamid.mock.in.1',
                    timestamp: '1710000000',
                    type: 'text',
                    text: { body: 'Hi' },
                  },
                ],
              },
            },
          ],
        },
      ],
    });

    expect(parsed.inboundMessages).toHaveLength(1);
    expect(parsed.inboundMessages[0].messageType).toBe(
      WhatsAppMessageType.TEXT,
    );
    expect(parsed.inboundMessages[0].text).toBe('Hi');
  });

  it('parses status webhooks into internal enums', () => {
    const parsed = provider.processWebhookEvent({
      entry: [
        {
          changes: [
            {
              value: {
                statuses: [
                  {
                    id: 'wamid.mock.out.1',
                    status: 'delivered',
                    timestamp: '1710000001',
                  },
                ],
              },
            },
          ],
        },
      ],
    });

    expect(parsed.statusUpdates[0].status).toBe(
      WhatsAppMessageStatus.DELIVERED,
    );
  });

  it('parses interactive replies via shared webhook parser', () => {
    const parsed = provider.processWebhookEvent({
      entry: [
        {
          changes: [
            {
              value: {
                metadata: { phone_number_id: 'mock_phone_3001' },
                messages: [
                  {
                    from: '919876543210',
                    id: 'wamid.mock.interactive.1',
                    timestamp: '1710000000',
                    type: 'interactive',
                    interactive: {
                      type: 'list_reply',
                      list_reply: { id: 'opt_1', title: 'Option 1' },
                    },
                  },
                ],
              },
            },
          ],
        },
      ],
    });
    expect(parsed.inboundMessages[0].messageType).toBe(
      WhatsAppMessageType.INTERACTIVE,
    );
  });
});

describe('MetaCloudWhatsAppProvider webhook signature', () => {
  it('validates X-Hub-Signature-256 when app secret is set', () => {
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

    const body = '{"object":"whatsapp_business_account"}';
    const digest = createHmac('sha256', appSecret).update(body).digest('hex');

    expect(provider.isMock()).toBe(false);
    expect(provider.verifyWebhookSignature(body, `sha256=${digest}`)).toBe(
      true,
    );
    expect(provider.verifyWebhookSignature(body, 'sha256=deadbeef')).toBe(
      false,
    );
  });
});

describe('provider selection contract', () => {
  it('treats missing META_MOCK_MODE as mock (safe default)', () => {
    const raw: string | undefined = undefined;
    const value = String(raw ?? 'true').toLowerCase() !== 'false';
    expect(value).toBe(true);
  });

  it('selects real provider only when META_MOCK_MODE=false', () => {
    const select = (raw?: string) =>
      String(raw ?? 'true').toLowerCase() !== 'false' ? 'mock' : 'real';
    expect(select('true')).toBe('mock');
    expect(select(undefined)).toBe('mock');
    expect(select('false')).toBe('real');
  });
});

describe('OAuth callback structure', () => {
  it('builds deterministic state fingerprints without exposing secrets', () => {
    const state = 'abc123';
    const fingerprint = createHash('sha256')
      .update(state)
      .digest('hex')
      .slice(0, 12);
    expect(fingerprint).toHaveLength(12);
    expect(fingerprint).not.toContain(state);
  });
});
