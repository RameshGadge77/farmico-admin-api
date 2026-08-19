import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { VersionCheckQueryDto } from './dto/version-check-query.dto';
import { UpdateAppVersionsDto } from './dto/update-app-versions.dto';
import {
  APP_VERSION_CONFIG_KEY,
  AppVersionConfig,
  AppVersionConfigDocument,
  ResolvedAppVersionConfig,
} from './schemas/app-version-config.schema';
import { StoreVersionService } from './store-version.service';

type DistributionChannel = 'production' | 'testflight' | 'development';

function parseSemver(version: string): [number, number, number] {
  const parts = version.split('.').map((part) => Number.parseInt(part, 10) || 0);
  return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0];
}

function compareSemver(left: string, right: string): number {
  const [leftMajor, leftMinor, leftPatch] = parseSemver(left);
  const [rightMajor, rightMinor, rightPatch] = parseSemver(right);

  if (leftMajor !== rightMajor) return leftMajor - rightMajor;
  if (leftMinor !== rightMinor) return leftMinor - rightMinor;
  return leftPatch - rightPatch;
}

@Injectable()
export class AppConfigService {
  constructor(
    private readonly configService: ConfigService,
    private readonly storeVersionService: StoreVersionService,
    @InjectModel(AppVersionConfig.name)
    private readonly appVersionConfigModel: Model<AppVersionConfigDocument>,
  ) {}

  async checkVersion(query: VersionCheckQueryDto) {
    const channel: DistributionChannel = query.channel ?? 'production';
    const config = await this.resolveEffectiveConfig();

    const storeLatest = await this.storeVersionService.fetchLatestStoreVersion({
      platform: query.platform,
      channel,
    });
    const fallbackLatest = this.getConfiguredLatestVersion(
      config,
      query.platform,
      channel,
    );
    const latestVersion = storeLatest ?? fallbackLatest;
    const latestVersionSource = storeLatest ? 'store' : 'admin';

    const minimumVersion = this.getMinimumVersion(config, query.platform, channel);
    const belowLatest = compareSemver(query.version, latestVersion) < 0;
    const belowMinimum = compareSemver(query.version, minimumVersion) < 0;
    const forceUpdate = belowLatest || belowMinimum;

    return {
      forceUpdate,
      minimumVersion,
      latestVersion,
      latestVersionSource,
      currentVersion: query.version,
      platform: query.platform,
      channel,
      storeUrl: this.getStoreUrl(config, query.platform, channel),
      message:
        'A new version of FARMICO World is available. Please update the app to continue securely and access the latest features.',
    };
  }

  async getAdminVersionConfig(): Promise<ResolvedAppVersionConfig> {
    const document = await this.getOrCreateConfigDocument();
    return this.toResolvedConfig(document);
  }

  async updateAdminVersionConfig(
    payload: UpdateAppVersionsDto,
    adminId?: string,
  ): Promise<ResolvedAppVersionConfig> {
    const document = await this.getOrCreateConfigDocument();
    const updates = Object.fromEntries(
      Object.entries(payload).filter(([, value]) => value !== undefined),
    ) as Partial<AppVersionConfig>;

    Object.assign(document, updates);

    if (adminId && Types.ObjectId.isValid(adminId)) {
      document.updatedBy = new Types.ObjectId(adminId);
    }

    await document.save();
    return this.toResolvedConfig(document);
  }

  private async getOrCreateConfigDocument(): Promise<AppVersionConfigDocument> {
    const existing = await this.appVersionConfigModel.findOne({
      key: APP_VERSION_CONFIG_KEY,
    });

    if (existing) {
      return existing;
    }

    const envDefaults = this.resolveConfigFromEnv();
    return this.appVersionConfigModel.create({
      key: APP_VERSION_CONFIG_KEY,
      iosMinVersion: envDefaults.iosMinVersion,
      iosLatestVersion: envDefaults.iosLatestVersion,
      iosStoreUrl: envDefaults.iosStoreUrl,
      iosTestflightMinVersion: envDefaults.iosTestflightMinVersion,
      iosTestflightLatestVersion: envDefaults.iosTestflightLatestVersion,
      iosTestflightUrl: envDefaults.iosTestflightUrl,
      androidMinVersion: envDefaults.androidMinVersion,
      androidLatestVersion: envDefaults.androidLatestVersion,
      androidStoreUrl: envDefaults.androidStoreUrl,
      androidInternalMinVersion: envDefaults.androidInternalMinVersion,
      androidInternalLatestVersion: envDefaults.androidInternalLatestVersion,
    });
  }

  private async resolveEffectiveConfig(): Promise<ResolvedAppVersionConfig> {
    const document = await this.getOrCreateConfigDocument();
    return this.toResolvedConfig(document);
  }

  private toResolvedConfig(
    document: AppVersionConfigDocument,
  ): ResolvedAppVersionConfig {
    const envDefaults = this.resolveConfigFromEnv();

    return {
      iosMinVersion: document.iosMinVersion || envDefaults.iosMinVersion,
      iosLatestVersion: document.iosLatestVersion || envDefaults.iosLatestVersion,
      iosStoreUrl: document.iosStoreUrl || envDefaults.iosStoreUrl,
      iosTestflightMinVersion:
        document.iosTestflightMinVersion || envDefaults.iosTestflightMinVersion,
      iosTestflightLatestVersion:
        document.iosTestflightLatestVersion ||
        envDefaults.iosTestflightLatestVersion,
      iosTestflightUrl: document.iosTestflightUrl || envDefaults.iosTestflightUrl,
      androidMinVersion:
        document.androidMinVersion || envDefaults.androidMinVersion,
      androidLatestVersion:
        document.androidLatestVersion || envDefaults.androidLatestVersion,
      androidStoreUrl: document.androidStoreUrl || envDefaults.androidStoreUrl,
      androidInternalMinVersion:
        document.androidInternalMinVersion ||
        envDefaults.androidInternalMinVersion,
      androidInternalLatestVersion:
        document.androidInternalLatestVersion ||
        envDefaults.androidInternalLatestVersion,
      updatedAt: document.updatedAt,
      updatedBy: document.updatedBy?.toString(),
    };
  }

  private resolveConfigFromEnv(): ResolvedAppVersionConfig {
    return {
      iosMinVersion: this.configService.get<string>('APP_IOS_MIN_VERSION', '0.0.0'),
      iosLatestVersion: this.configService.get<string>(
        'APP_IOS_LATEST_VERSION',
        '0.0.0',
      ),
      iosStoreUrl:
        this.configService.get<string>('APP_IOS_STORE_URL') ??
        'https://apps.apple.com/search?term=Farmico%20World',
      iosTestflightMinVersion: this.configService.get<string>(
        'APP_IOS_TESTFLIGHT_MIN_VERSION',
        '0.0.0',
      ),
      iosTestflightLatestVersion: this.configService.get<string>(
        'APP_IOS_TESTFLIGHT_LATEST_VERSION',
        this.configService.get<string>('APP_IOS_LATEST_VERSION', '0.0.0') ??
          '0.0.0',
      ),
      iosTestflightUrl:
        this.configService.get<string>('APP_IOS_TESTFLIGHT_URL') ??
        this.configService.get<string>('APP_IOS_STORE_URL') ??
        'https://apps.apple.com/search?term=Farmico%20World',
      androidMinVersion: this.configService.get<string>(
        'APP_ANDROID_MIN_VERSION',
        '0.0.0',
      ),
      androidLatestVersion: this.configService.get<string>(
        'APP_ANDROID_LATEST_VERSION',
        '0.0.0',
      ),
      androidStoreUrl:
        this.configService.get<string>('APP_ANDROID_STORE_URL') ??
        'https://play.google.com/store/apps/details?id=com.farmico.world',
      androidInternalMinVersion: this.configService.get<string>(
        'APP_ANDROID_INTERNAL_MIN_VERSION',
        '0.0.0',
      ),
      androidInternalLatestVersion: this.configService.get<string>(
        'APP_ANDROID_INTERNAL_LATEST_VERSION',
        this.configService.get<string>('APP_ANDROID_LATEST_VERSION', '0.0.0') ??
          '0.0.0',
      ),
    };
  }

  private getMinimumVersion(
    config: ResolvedAppVersionConfig,
    platform: 'ios' | 'android',
    channel: DistributionChannel,
  ): string {
    if (platform === 'ios') {
      if (channel === 'testflight') return config.iosTestflightMinVersion;
      if (channel === 'development') {
        return this.configService.get<string>(
          'APP_IOS_DEVELOPMENT_MIN_VERSION',
          '0.0.0',
        );
      }
      return config.iosMinVersion;
    }

    if (channel === 'testflight' || channel === 'development') {
      return config.androidInternalMinVersion;
    }

    return config.androidMinVersion;
  }

  private getConfiguredLatestVersion(
    config: ResolvedAppVersionConfig,
    platform: 'ios' | 'android',
    channel: DistributionChannel,
  ): string {
    if (platform === 'ios') {
      if (channel === 'testflight') return config.iosTestflightLatestVersion;
      return config.iosLatestVersion;
    }

    if (channel === 'testflight' || channel === 'development') {
      return config.androidInternalLatestVersion;
    }

    return config.androidLatestVersion;
  }

  private getStoreUrl(
    config: ResolvedAppVersionConfig,
    platform: 'ios' | 'android',
    channel: DistributionChannel,
  ): string {
    if (platform === 'ios') {
      if (channel === 'testflight') {
        return config.iosTestflightUrl || config.iosStoreUrl;
      }
      return config.iosStoreUrl;
    }

    return config.androidStoreUrl;
  }
}
