import { HttpModule } from '@nestjs/axios';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';
import { MetaCloudWhatsAppProvider } from './adapters/meta-cloud-whatsapp.provider';
import { MockMetaWhatsAppProvider } from './adapters/mock-meta-whatsapp.provider';
import { META_WHATSAPP_PROVIDER } from './constants/meta.constants';
import { MetaOAuthController } from './controllers/meta-oauth.controller';
import { MetaWebhookController } from './controllers/meta-webhook.controller';
import { WhatsAppController } from './controllers/whatsapp.controller';
import { WhatsAppDevController } from './controllers/whatsapp-dev.controller';
import {
  MetaConnection,
  MetaConnectionSchema,
} from './schemas/meta-connection.schema';
import {
  WhatsAppBusinessAccount,
  WhatsAppBusinessAccountSchema,
} from './schemas/whatsapp-business-account.schema';
import {
  WhatsAppConversation,
  WhatsAppConversationSchema,
} from './schemas/whatsapp-conversation.schema';
import {
  WhatsAppMessage,
  WhatsAppMessageSchema,
} from './schemas/whatsapp-message.schema';
import {
  WhatsAppPhoneNumber,
  WhatsAppPhoneNumberSchema,
} from './schemas/whatsapp-phone-number.schema';
import {
  WhatsAppTemplate,
  WhatsAppTemplateSchema,
} from './schemas/whatsapp-template.schema';
import { CredentialEncryptionService } from './services/credential-encryption.service';
import { MetaOAuthService } from './services/meta-oauth.service';
import { WhatsAppService } from './services/whatsapp.service';
import { WhatsAppTemplateService } from './services/whatsapp-template.service';
import { WhatsAppWebhookService } from './services/whatsapp-webhook.service';
import { resolveWhatsAppProviderMode } from './utils/meta-config.util';

@Module({
  imports: [
    ConfigModule,
    HttpModule.register({
      timeout: 25_000,
      maxRedirects: 3,
    }),
    MongooseModule.forFeature([
      { name: MetaConnection.name, schema: MetaConnectionSchema },
      {
        name: WhatsAppBusinessAccount.name,
        schema: WhatsAppBusinessAccountSchema,
      },
      { name: WhatsAppPhoneNumber.name, schema: WhatsAppPhoneNumberSchema },
      { name: WhatsAppConversation.name, schema: WhatsAppConversationSchema },
      { name: WhatsAppMessage.name, schema: WhatsAppMessageSchema },
      { name: WhatsAppTemplate.name, schema: WhatsAppTemplateSchema },
    ]),
  ],
  controllers: [
    MetaOAuthController,
    WhatsAppController,
    MetaWebhookController,
    WhatsAppDevController,
  ],
  providers: [
    CredentialEncryptionService,
    MockMetaWhatsAppProvider,
    MetaCloudWhatsAppProvider,
    {
      provide: META_WHATSAPP_PROVIDER,
      inject: [
        ConfigService,
        MockMetaWhatsAppProvider,
        MetaCloudWhatsAppProvider,
      ],
      useFactory: (
        config: ConfigService,
        mockProvider: MockMetaWhatsAppProvider,
        cloudProvider: MetaCloudWhatsAppProvider,
      ) => {
        return resolveWhatsAppProviderMode(config) === 'meta'
          ? cloudProvider
          : mockProvider;
      },
    },
    MetaOAuthService,
    WhatsAppService,
    WhatsAppWebhookService,
    WhatsAppTemplateService,
  ],
  exports: [
    META_WHATSAPP_PROVIDER,
    MetaOAuthService,
    WhatsAppService,
    WhatsAppWebhookService,
    WhatsAppTemplateService,
    CredentialEncryptionService,
  ],
})
export class MetaModule {}
