import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { createHash, randomBytes } from 'crypto';
import { Model, Types } from 'mongoose';
import {
  META_WHATSAPP_PROVIDER,
  MetaConnectionStatus,
  WhatsAppEntityStatus,
} from '../constants/meta.constants';
import {
  MetaConnectionMissingException,
  MetaInvalidCredentialsException,
  MetaTokenExpiredException,
} from '../exceptions/meta.exceptions';
import { MetaWhatsAppProvider } from '../interfaces/meta-whatsapp.provider';
import {
  MetaConnection,
  MetaConnectionDocument,
} from '../schemas/meta-connection.schema';
import {
  WhatsAppBusinessAccount,
  WhatsAppBusinessAccountDocument,
} from '../schemas/whatsapp-business-account.schema';
import {
  WhatsAppPhoneNumber,
  WhatsAppPhoneNumberDocument,
} from '../schemas/whatsapp-phone-number.schema';
import {
  resolveConfiguredAccessToken,
  resolveConfiguredPhoneNumberId,
  resolveConfiguredWabaId,
} from '../utils/meta-config.util';
import { CredentialEncryptionService } from './credential-encryption.service';

type OwnerContext = {
  ownerId: string;
  ownerModel: 'User' | 'Admin';
};

@Injectable()
export class MetaOAuthService {
  private readonly logger = new Logger(MetaOAuthService.name);
  private readonly pendingStates = new Map<
    string,
    { owner: OwnerContext; expiresAt: number }
  >();

  constructor(
    @Inject(META_WHATSAPP_PROVIDER)
    private readonly provider: MetaWhatsAppProvider,
    @InjectModel(MetaConnection.name)
    private readonly connectionModel: Model<MetaConnectionDocument>,
    @InjectModel(WhatsAppBusinessAccount.name)
    private readonly wabaModel: Model<WhatsAppBusinessAccountDocument>,
    @InjectModel(WhatsAppPhoneNumber.name)
    private readonly phoneModel: Model<WhatsAppPhoneNumberDocument>,
    private readonly encryption: CredentialEncryptionService,
    private readonly configService: ConfigService,
  ) {}

  isMockMode() {
    return this.provider.isMock();
  }

  buildConnectUrl(owner: OwnerContext) {
    const state = randomBytes(24).toString('hex');
    this.pendingStates.set(state, {
      owner,
      expiresAt: Date.now() + 10 * 60 * 1000,
    });

    return {
      authorizationUrl: this.provider.buildAuthorizationUrl(state),
      state,
      mockMode: this.provider.isMock(),
      note: this.provider.isMock()
        ? 'Mock mode: authorization URL is for architecture/testing. Use POST /integrations/whatsapp/connect with mockConnect=true to seed a simulated connection without real Meta OAuth.'
        : 'Open authorizationUrl in a browser to complete Meta OAuth.',
    };
  }

  private consumeState(state?: string): OwnerContext | null {
    if (!state) return null;
    const entry = this.pendingStates.get(state);
    this.pendingStates.delete(state);
    if (!entry || entry.expiresAt < Date.now()) return null;
    return entry.owner;
  }

  async handleCallback(query: {
    code?: string;
    state?: string;
    error?: string;
    error_description?: string;
  }) {
    if (query.error) {
      throw new MetaInvalidCredentialsException(
        query.error_description || query.error,
      );
    }

    if (!query.code) {
      throw new MetaInvalidCredentialsException(
        'Authorization code missing from Meta callback',
      );
    }

    const owner = this.consumeState(query.state) || {
      ownerId: '000000000000000000000000',
      ownerModel: 'Admin' as const,
    };

    return this.persistConnectionFromCode(query.code, owner);
  }

  /**
   * Mock-friendly connect that seeds a simulated Meta + WABA + phone number
   * without pretending a real Meta OAuth completed.
   */
  async mockConnect(owner: OwnerContext) {
    if (!this.provider.isMock()) {
      throw new MetaInvalidCredentialsException(
        'mockConnect is only available when META_MOCK_MODE=true',
      );
    }

    const tokenResult = await this.provider.exchangeAuthorizationCode(
      `mock_code_${randomBytes(8).toString('hex')}`,
    );
    return this.saveConnectionArtifacts(tokenResult.accessToken, {
      owner,
      scopes: tokenResult.scopes || [],
      expiresIn: tokenResult.expiresIn,
      simulated: true,
    });
  }

  async persistConnectionFromCode(code: string, owner: OwnerContext) {
    const tokenResult = await this.provider.exchangeAuthorizationCode(code);
    return this.saveConnectionArtifacts(tokenResult.accessToken, {
      owner,
      scopes: tokenResult.scopes || [],
      expiresIn: tokenResult.expiresIn,
      simulated: this.provider.isMock(),
    });
  }

  /**
   * Real Meta testing path: use WHATSAPP_ACCESS_TOKEN / META_ACCESS_TOKEN from env
   * (typically a System User / permanent token) and sync WABA + phones.
   */
  async connectFromConfiguredToken(owner: OwnerContext) {
    if (this.provider.isMock()) {
      throw new MetaInvalidCredentialsException(
        'useEnvToken requires WHATSAPP_PROVIDER=meta (real mode)',
      );
    }

    const accessToken = resolveConfiguredAccessToken(this.configService);
    if (!accessToken) {
      throw new MetaInvalidCredentialsException(
        'Set WHATSAPP_ACCESS_TOKEN (or META_ACCESS_TOKEN) in the environment first',
      );
    }

    return this.saveConnectionArtifacts(accessToken, {
      owner,
      scopes: ['whatsapp_business_messaging', 'whatsapp_business_management'],
      simulated: false,
    });
  }

  private async saveConnectionArtifacts(
    accessToken: string,
    opts: {
      owner: OwnerContext;
      scopes: string[];
      expiresIn?: number;
      simulated?: boolean;
    },
  ) {
    let business = await this.provider.getBusinessInformation(accessToken);
    const configuredWabaId = resolveConfiguredWabaId(this.configService);
    if (!business && configuredWabaId) {
      business = {
        businessId: configuredWabaId,
        businessName: 'Configured WhatsApp Business Account',
      };
    }

    const encrypted = this.encryption.encrypt(accessToken);

    const connection = await this.connectionModel.findOneAndUpdate(
      {
        ownerId: new Types.ObjectId(opts.owner.ownerId),
        ownerModel: opts.owner.ownerModel,
      },
      {
        $set: {
          businessId: business?.businessId,
          businessName: business?.businessName,
          metaAppId: this.configService.get<string>('META_APP_ID') || undefined,
          accessTokenEncrypted: encrypted,
          tokenExpiresAt: opts.expiresIn
            ? new Date(Date.now() + opts.expiresIn * 1000)
            : undefined,
          connectionStatus: MetaConnectionStatus.CONNECTED,
          scopes: opts.scopes,
          isActive: true,
          lastError: undefined,
        },
      },
      { upsert: true, new: true },
    );

    let wabas = business?.businessId
      ? await this.provider.getWhatsAppBusinessAccounts(
          accessToken,
          business.businessId,
        )
      : [];

    if (!wabas.length && configuredWabaId) {
      wabas = [
        {
          wabaId: configuredWabaId,
          name: 'Configured WABA',
        },
      ];
    }

    const syncedWabas = [];
    const syncedPhones = [];
    const configuredPhoneNumberId = resolveConfiguredPhoneNumberId(
      this.configService,
    );

    for (const waba of wabas) {
      const wabaDoc = await this.wabaModel.findOneAndUpdate(
        { wabaId: waba.wabaId },
        {
          $set: {
            connectionId: connection._id,
            name: waba.name,
            currency: waba.currency,
            timezone: waba.timezone,
            messageTemplateNamespace: waba.messageTemplateNamespace,
            status: WhatsAppEntityStatus.ACTIVE,
          },
        },
        { upsert: true, new: true },
      );
      syncedWabas.push(wabaDoc);

      let phones = await this.provider.getPhoneNumbers(
        accessToken,
        waba.wabaId,
      );
      if (!phones.length && configuredPhoneNumberId) {
        phones = [
          {
            phoneNumberId: configuredPhoneNumberId,
            displayPhoneNumber: configuredPhoneNumberId,
            verifiedName: 'Configured phone',
          },
        ];
      }

      for (const [index, phone] of phones.entries()) {
        const phoneDoc = await this.phoneModel.findOneAndUpdate(
          { phoneNumberId: phone.phoneNumberId },
          {
            $set: {
              wabaRef: wabaDoc._id,
              wabaId: waba.wabaId,
              displayPhoneNumber: phone.displayPhoneNumber,
              verifiedName: phone.verifiedName,
              qualityRating: phone.qualityRating,
              codeVerificationStatus: phone.codeVerificationStatus,
              platformType: phone.platformType,
              status: WhatsAppEntityStatus.ACTIVE,
              isDefault:
                index === 0 ||
                phone.phoneNumberId === configuredPhoneNumberId,
            },
          },
          { upsert: true, new: true },
        );
        syncedPhones.push(phoneDoc);
      }
    }

    if (!syncedPhones.length && configuredPhoneNumberId) {
      const phoneDoc = await this.phoneModel.findOneAndUpdate(
        { phoneNumberId: configuredPhoneNumberId },
        {
          $set: {
            wabaId: configuredWabaId || 'env',
            displayPhoneNumber: configuredPhoneNumberId,
            verifiedName: 'Configured phone',
            status: WhatsAppEntityStatus.ACTIVE,
            isDefault: true,
          },
        },
        { upsert: true, new: true },
      );
      syncedPhones.push(phoneDoc);
    }

    this.logger.log(
      `Meta connection saved for owner=${opts.owner.ownerId} mock=${!!opts.simulated} wabas=${syncedWabas.length} phones=${syncedPhones.length}`,
    );

    return this.toSafeConnectionStatus(connection, syncedWabas, syncedPhones, {
      simulated: !!opts.simulated,
    });
  }

  async getActiveConnection(owner?: OwnerContext) {
    const query: Record<string, unknown> = {
      isActive: true,
      connectionStatus: MetaConnectionStatus.CONNECTED,
    };
    if (owner?.ownerId) {
      query.ownerId = new Types.ObjectId(owner.ownerId);
      query.ownerModel = owner.ownerModel;
    }

    return this.connectionModel
      .findOne(query)
      .select('+accessTokenEncrypted')
      .sort({ updatedAt: -1 })
      .exec();
  }

  async resolveAccessToken(connection: MetaConnectionDocument) {
    if (connection.accessTokenEncrypted) {
      if (
        connection.tokenExpiresAt &&
        connection.tokenExpiresAt.getTime() < Date.now()
      ) {
        const envToken = resolveConfiguredAccessToken(this.configService);
        if (envToken) return envToken;
        connection.connectionStatus = MetaConnectionStatus.EXPIRED;
        await connection.save();
        throw new MetaTokenExpiredException();
      }
      return this.encryption.decrypt(connection.accessTokenEncrypted);
    }

    const envToken = resolveConfiguredAccessToken(this.configService);
    if (envToken) return envToken;

    throw new MetaConnectionMissingException('Encrypted access token missing');
  }

  async disconnect(owner: OwnerContext) {
    const connection = await this.connectionModel.findOne({
      ownerId: new Types.ObjectId(owner.ownerId),
      ownerModel: owner.ownerModel,
    });
    if (!connection) {
      throw new MetaConnectionMissingException();
    }

    connection.connectionStatus = MetaConnectionStatus.DISCONNECTED;
    connection.isActive = false;
    connection.accessTokenEncrypted = undefined;
    connection.lastError = undefined;
    await connection.save();

    return { success: true, message: 'Meta / WhatsApp connection disconnected' };
  }

  async getStatus(owner?: OwnerContext) {
    const connection = await this.getActiveConnection(owner);
    if (!connection) {
      return {
        connected: false,
        mockMode: this.provider.isMock(),
        connection: null,
        businessAccounts: [],
        phoneNumbers: [],
      };
    }

    const wabas = await this.wabaModel
      .find({ connectionId: connection._id })
      .lean();
    const phones = await this.phoneModel
      .find({ wabaId: { $in: wabas.map((w) => w.wabaId) } })
      .lean();

    return this.toSafeConnectionStatus(connection, wabas, phones, {
      simulated: this.provider.isMock(),
    });
  }

  private toSafeConnectionStatus(
    connection: any,
    wabas: any[],
    phones: any[],
    opts?: { simulated?: boolean },
  ) {
    return {
      connected: connection.connectionStatus === MetaConnectionStatus.CONNECTED,
      mockMode: this.provider.isMock(),
      simulatedConnection: !!opts?.simulated && this.provider.isMock(),
      connection: {
        id: connection._id?.toString?.() || connection.id,
        businessId: connection.businessId,
        businessName: connection.businessName,
        connectionStatus: connection.connectionStatus,
        scopes: connection.scopes || [],
        tokenExpiresAt: connection.tokenExpiresAt,
        // Never include accessToken / accessTokenEncrypted
      },
      businessAccounts: wabas.map((w) => ({
        id: w._id?.toString?.(),
        wabaId: w.wabaId,
        name: w.name,
        currency: w.currency,
        timezone: w.timezone,
        messageTemplateNamespace: w.messageTemplateNamespace,
        status: w.status,
      })),
      phoneNumbers: phones.map((p) => ({
        id: p._id?.toString?.(),
        phoneNumberId: p.phoneNumberId,
        displayPhoneNumber: p.displayPhoneNumber,
        verifiedName: p.verifiedName,
        qualityRating: p.qualityRating,
        status: p.status,
        isDefault: p.isDefault,
        wabaId: p.wabaId,
      })),
    };
  }

  /** Deterministic short hash for state diagnostics (never log tokens). */
  hashState(state: string) {
    return createHash('sha256').update(state).digest('hex').slice(0, 12);
  }
}
