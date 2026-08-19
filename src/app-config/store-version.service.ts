import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios from 'axios';

type StoreLookupParams = {
  platform: 'ios' | 'android';
  channel: 'production' | 'testflight' | 'development';
};

type CachedVersion = {
  version: string;
  fetchedAt: number;
};

const CACHE_TTL_MS = 15 * 60 * 1000;

@Injectable()
export class StoreVersionService {
  private readonly logger = new Logger(StoreVersionService.name);
  private readonly cache = new Map<string, CachedVersion>();

  constructor(private readonly configService: ConfigService) {}

  async fetchLatestStoreVersion(
    params: StoreLookupParams,
  ): Promise<string | null> {
    const cacheKey = `${params.platform}:${params.channel}`;
    const cached = this.cache.get(cacheKey);
    if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
      return cached.version;
    }

    let version: string | null = null;

    if (params.platform === 'ios') {
      version = await this.fetchIosVersion(params.channel);
    } else {
      version = await this.fetchAndroidVersion(params.channel);
    }

    if (version) {
      this.cache.set(cacheKey, { version, fetchedAt: Date.now() });
    }

    return version;
  }

  private async fetchIosVersion(
    channel: StoreLookupParams['channel'],
  ): Promise<string | null> {
    if (channel === 'testflight') {
      return this.fetchLatestTestFlightBuildVersion();
    }

    return this.fetchIosAppStoreVersion();
  }

  private async fetchIosAppStoreVersion(): Promise<string | null> {
    const bundleId =
      this.configService.get<string>('APP_IOS_BUNDLE_ID') ??
      'com.yash10052.FarmicoXExpo';
    const appStoreId = this.configService.get<string>('APP_IOS_APP_STORE_ID');

    try {
      if (appStoreId) {
        const byId = await this.lookupItunes(`id${appStoreId}`);
        if (byId) return byId;
      }

      return await this.lookupItunes(`bundleId=${encodeURIComponent(bundleId)}`);
    } catch (error) {
      this.logger.warn(`iOS App Store lookup failed: ${String(error)}`);
      return null;
    }
  }

  private async lookupItunes(query: string): Promise<string | null> {
    const url = `https://itunes.apple.com/lookup?${query}&country=us`;
    const { data } = await axios.get(url, { timeout: 10_000 });
    const result = data?.results?.[0];
    const version = typeof result?.version === 'string' ? result.version : null;
    return this.normalizeVersion(version);
  }

  private async fetchLatestTestFlightBuildVersion(): Promise<string | null> {
    const issuerId = this.configService.get<string>(
      'APP_STORE_CONNECT_ISSUER_ID',
    );
    const keyId = this.configService.get<string>('APP_STORE_CONNECT_KEY_ID');
    const privateKey = this.configService.get<string>(
      'APP_STORE_CONNECT_PRIVATE_KEY',
    );
    const appId = this.configService.get<string>('APP_STORE_CONNECT_APP_ID');

    if (!issuerId || !keyId || !privateKey || !appId) {
      return null;
    }

    try {
      const token = await this.createAppStoreConnectToken(
        issuerId,
        keyId,
        privateKey,
      );
      const url =
        'https://api.appstoreconnect.apple.com/v1/builds?include=preReleaseVersion&sort=-uploadedDate&limit=20&fields[builds]=processingState,expired&fields[preReleaseVersions]=version';
      const { data } = await axios.get(url, {
        timeout: 15_000,
        headers: { Authorization: `Bearer ${token}` },
        params: {
          'filter[app]': appId,
        },
      });

      const included = Array.isArray(data?.included) ? data.included : [];
      const preReleaseVersions = new Map<string, string>();
      for (const item of included) {
        if (
          item?.type === 'preReleaseVersions' &&
          typeof item?.attributes?.version === 'string'
        ) {
          preReleaseVersions.set(item.id, item.attributes.version);
        }
      }

      const builds = Array.isArray(data?.data) ? data.data : [];
      for (const build of builds) {
        const processingState = build?.attributes?.processingState;
        const expired = build?.attributes?.expired;
        if (processingState !== 'VALID' || expired === true) {
          continue;
        }

        const preReleaseVersionId =
          build?.relationships?.preReleaseVersion?.data?.id;
        const marketingVersion = preReleaseVersionId
          ? preReleaseVersions.get(preReleaseVersionId)
          : null;

        const normalized = this.normalizeVersion(marketingVersion);
        if (normalized) {
          return normalized;
        }
      }

      return null;
    } catch (error) {
      this.logger.warn(
        `App Store Connect TestFlight lookup failed: ${String(error)}`,
      );
      return null;
    }
  }

  private async createAppStoreConnectToken(
    issuerId: string,
    keyId: string,
    privateKeyRaw: string,
  ): Promise<string> {
    const privateKey = privateKeyRaw.replace(/\\n/g, '\n');
    const header = {
      alg: 'ES256',
      kid: keyId,
      typ: 'JWT',
    };
    const now = Math.floor(Date.now() / 1000);
    const payload = {
      iss: issuerId,
      iat: now,
      exp: now + 20 * 60,
      aud: 'appstoreconnect-v1',
    };

    const encodedHeader = this.base64Url(JSON.stringify(header));
    const encodedPayload = this.base64Url(JSON.stringify(payload));
    const signingInput = `${encodedHeader}.${encodedPayload}`;

    const crypto = await import('crypto');
    const signer = crypto.createSign('SHA256');
    signer.update(signingInput);
    signer.end();
    const signature = signer.sign({
      key: privateKey,
      dsaEncoding: 'ieee-p1363',
    });

    return `${signingInput}.${this.base64Url(signature)}`;
  }

  private base64Url(input: string | Buffer): string {
    const buffer = Buffer.isBuffer(input) ? input : Buffer.from(input);
    return buffer
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/g, '');
  }

  private async fetchAndroidVersion(
    channel: StoreLookupParams['channel'],
  ): Promise<string | null> {
    const packageName =
      this.configService.get<string>('APP_ANDROID_PACKAGE') ??
      'com.farmico.world';

    try {
      const url = `https://play.google.com/store/apps/details?id=${encodeURIComponent(packageName)}&hl=en&gl=us`;
      const { data } = await axios.get<string>(url, {
        timeout: 10_000,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          'Accept-Language': 'en-US,en;q=0.9',
        },
      });

      const softwareVersionMatch = data.match(
        /itemprop="softwareVersion"[^>]*>\s*([^<\s]+)\s*</i,
      );
      if (softwareVersionMatch?.[1]) {
        return this.normalizeVersion(softwareVersionMatch[1]);
      }

      const bracketMatch = data.match(/\[\[\["([\d.]+?)"\]\],/);
      if (bracketMatch?.[1]) {
        return this.normalizeVersion(bracketMatch[1]);
      }

      if (channel !== 'production') {
        return null;
      }

      return null;
    } catch (error) {
      this.logger.warn(`Google Play lookup failed: ${String(error)}`);
      return null;
    }
  }

  private normalizeVersion(version?: string | null): string | null {
    if (!version) return null;
    const trimmed = version.trim();
    const parts = trimmed.split('.').map((part) => Number.parseInt(part, 10) || 0);
    if (parts.length < 2 || parts.some((part) => Number.isNaN(part))) {
      return null;
    }
    return `${parts[0] ?? 0}.${parts[1] ?? 0}.${parts[2] ?? 0}`;
  }
}
