import { ConfigService } from '@nestjs/config';
import { DEFAULT_META_GRAPH_API_VERSION } from '../constants/meta.constants';

/**
 * Resolve Meta/WhatsApp config with WHATSAPP_* aliases preferred over META_* legacy keys.
 */
export function metaConfigGet(
  config: ConfigService,
  keys: string[],
  fallback?: string,
): string | undefined {
  for (const key of keys) {
    const value = config.get<string>(key);
    if (value !== undefined && value !== null && String(value).length > 0) {
      return String(value);
    }
  }
  return fallback;
}

export function resolveWhatsAppProviderMode(
  config: ConfigService,
): 'mock' | 'meta' {
  const explicit = String(
    config.get<string>('WHATSAPP_PROVIDER') || '',
  ).toLowerCase();
  if (explicit === 'meta' || explicit === 'cloud' || explicit === 'real') {
    return 'meta';
  }
  if (explicit === 'mock') {
    return 'mock';
  }

  const mockMode =
    String(config.get('META_MOCK_MODE') ?? 'true').toLowerCase() !== 'false';
  return mockMode ? 'mock' : 'meta';
}

export function resolveGraphApiVersion(config: ConfigService): string {
  return (
    metaConfigGet(config, ['WHATSAPP_API_VERSION', 'META_GRAPH_API_VERSION']) ||
    DEFAULT_META_GRAPH_API_VERSION
  );
}

export function resolveWebhookVerifyToken(config: ConfigService): string | undefined {
  return metaConfigGet(config, [
    'WHATSAPP_WEBHOOK_VERIFY_TOKEN',
    'META_WEBHOOK_VERIFY_TOKEN',
  ]);
}

export function resolveAppSecret(config: ConfigService): string | undefined {
  return metaConfigGet(config, ['META_APP_SECRET', 'WHATSAPP_APP_SECRET']);
}

export function resolveAppId(config: ConfigService): string | undefined {
  return metaConfigGet(config, ['META_APP_ID', 'WHATSAPP_APP_ID']);
}

export function resolveConfiguredAccessToken(
  config: ConfigService,
): string | undefined {
  return metaConfigGet(config, ['WHATSAPP_ACCESS_TOKEN', 'META_ACCESS_TOKEN']);
}

export function resolveConfiguredPhoneNumberId(
  config: ConfigService,
): string | undefined {
  return metaConfigGet(config, ['WHATSAPP_PHONE_NUMBER_ID']);
}

export function resolveConfiguredWabaId(
  config: ConfigService,
): string | undefined {
  return metaConfigGet(config, ['WHATSAPP_BUSINESS_ACCOUNT_ID']);
}

/**
 * Signature validation:
 * - mock provider: never required
 * - production: always required for real provider
 * - otherwise: WHATSAPP_WEBHOOK_SIGNATURE_VALIDATION (default true for real mode)
 */
export function shouldEnforceWebhookSignature(
  config: ConfigService,
  isMock: boolean,
): boolean {
  if (isMock) return false;

  const nodeEnv = String(config.get('NODE_ENV') || process.env.NODE_ENV || '')
    .toLowerCase();
  if (nodeEnv === 'production') return true;

  const flag = config.get<string>('WHATSAPP_WEBHOOK_SIGNATURE_VALIDATION');
  if (flag === undefined || flag === null || flag === '') return true;
  return String(flag).toLowerCase() !== 'false';
}
