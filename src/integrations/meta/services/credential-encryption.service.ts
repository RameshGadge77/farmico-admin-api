import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from 'crypto';

/**
 * AES-256-GCM encryption for sensitive Meta credentials.
 * Key is derived from META_TOKEN_ENCRYPTION_KEY or JWT_SECRET.
 * Encrypted format: v1:<iv_b64>:<tag_b64>:<ciphertext_b64>
 */
@Injectable()
export class CredentialEncryptionService implements OnModuleInit {
  private readonly logger = new Logger(CredentialEncryptionService.name);
  private key: Buffer | null = null;

  constructor(private readonly configService: ConfigService) {}

  onModuleInit() {
    const raw =
      this.configService.get<string>('META_TOKEN_ENCRYPTION_KEY') ||
      this.configService.get<string>('JWT_SECRET') ||
      '';

    if (!raw) {
      this.logger.warn(
        'No META_TOKEN_ENCRYPTION_KEY or JWT_SECRET set — Meta tokens cannot be encrypted until configured.',
      );
      return;
    }

    this.key = createHash('sha256').update(raw).digest();
  }

  encrypt(plaintext: string): string {
    if (!plaintext) return plaintext;
    if (!this.key) {
      throw new Error(
        'Credential encryption key is not configured (set META_TOKEN_ENCRYPTION_KEY or JWT_SECRET)',
      );
    }

    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv);
    const encrypted = Buffer.concat([
      cipher.update(plaintext, 'utf8'),
      cipher.final(),
    ]);
    const tag = cipher.getAuthTag();

    return `v1:${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
  }

  decrypt(payload: string): string {
    if (!payload) return payload;
    if (!this.key) {
      throw new Error(
        'Credential encryption key is not configured (set META_TOKEN_ENCRYPTION_KEY or JWT_SECRET)',
      );
    }

    if (!payload.startsWith('v1:')) {
      throw new Error('Unsupported encrypted credential format');
    }

    const [, ivB64, tagB64, dataB64] = payload.split(':');
    const iv = Buffer.from(ivB64, 'base64');
    const tag = Buffer.from(tagB64, 'base64');
    const data = Buffer.from(dataB64, 'base64');

    const decipher = createDecipheriv('aes-256-gcm', this.key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
    return decrypted.toString('utf8');
  }

  /** Redact any token-like values from objects before logging. */
  sanitizeForLogs<T extends Record<string, unknown>>(value: T): T {
    const clone = JSON.parse(JSON.stringify(value ?? {})) as T;
    const redactKeys = [
      'access_token',
      'accessToken',
      'token',
      'app_secret',
      'appSecret',
      'authorization',
    ];

    const walk = (node: any) => {
      if (!node || typeof node !== 'object') return;
      for (const key of Object.keys(node)) {
        if (redactKeys.some((k) => k.toLowerCase() === key.toLowerCase())) {
          node[key] = '[REDACTED]';
        } else if (typeof node[key] === 'object') {
          walk(node[key]);
        }
      }
    };

    walk(clone);
    return clone;
  }
}
