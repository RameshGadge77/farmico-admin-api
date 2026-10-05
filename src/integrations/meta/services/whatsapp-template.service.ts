import { Inject, Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { META_WHATSAPP_PROVIDER } from '../constants/meta.constants';
import {
  MetaConnectionMissingException,
  WhatsAppBusinessAccountMissingException,
  WhatsAppTemplateNotFoundException,
} from '../exceptions/meta.exceptions';
import { MetaWhatsAppProvider } from '../interfaces/meta-whatsapp.provider';
import {
  WhatsAppBusinessAccount,
  WhatsAppBusinessAccountDocument,
} from '../schemas/whatsapp-business-account.schema';
import {
  WhatsAppTemplate,
  WhatsAppTemplateDocument,
} from '../schemas/whatsapp-template.schema';
import { MetaOAuthService } from './meta-oauth.service';

@Injectable()
export class WhatsAppTemplateService {
  private readonly logger = new Logger(WhatsAppTemplateService.name);

  constructor(
    @Inject(META_WHATSAPP_PROVIDER)
    private readonly provider: MetaWhatsAppProvider,
    private readonly oauthService: MetaOAuthService,
    @InjectModel(WhatsAppBusinessAccount.name)
    private readonly wabaModel: Model<WhatsAppBusinessAccountDocument>,
    @InjectModel(WhatsAppTemplate.name)
    private readonly templateModel: Model<WhatsAppTemplateDocument>,
  ) {}

  async listStoredTemplates(wabaId?: string) {
    const query = wabaId ? { wabaId } : {};
    const templates = await this.templateModel.find(query).sort({ name: 1 }).lean();
    return templates.map((t) => this.toSafeTemplate(t));
  }

  async syncTemplates(owner?: {
    ownerId: string;
    ownerModel: 'User' | 'Admin';
  }) {
    const connection = await this.oauthService.getActiveConnection(owner);
    if (!connection) {
      throw new MetaConnectionMissingException();
    }

    const accessToken = await this.oauthService.resolveAccessToken(connection);
    const wabas = await this.wabaModel.find({ connectionId: connection._id });
    if (!wabas.length) {
      throw new WhatsAppBusinessAccountMissingException();
    }

    const synced = [];
    for (const waba of wabas) {
      const remote = await this.provider.getTemplates(accessToken, waba.wabaId);
      for (const tpl of remote) {
        const doc = await this.templateModel.findOneAndUpdate(
          {
            wabaId: waba.wabaId,
            name: tpl.name,
            language: tpl.language,
          },
          {
            $set: {
              wabaRef: waba._id,
              templateId: tpl.templateId,
              category: tpl.category,
              status: tpl.status,
              components: tpl.components || [],
              namespace: tpl.namespace || waba.messageTemplateNamespace,
            },
          },
          { upsert: true, new: true },
        );
        synced.push(this.toSafeTemplate(doc));
      }
    }

    this.logger.log(
      `Synced ${synced.length} WhatsApp templates mock=${this.provider.isMock()}`,
    );
    return synced;
  }

  async findTemplate(name: string, language: string, wabaId?: string) {
    const query: Record<string, unknown> = { name, language };
    if (wabaId) query.wabaId = wabaId;
    const template = await this.templateModel.findOne(query);
    if (!template) {
      throw new WhatsAppTemplateNotFoundException(
        `Template ${name}/${language} not found`,
      );
    }
    return this.toSafeTemplate(template);
  }

  private toSafeTemplate(template: any) {
    return {
      id: template._id?.toString?.(),
      wabaId: template.wabaId,
      templateId: template.templateId,
      name: template.name,
      language: template.language,
      category: template.category,
      status: template.status,
      components: template.components || [],
      namespace: template.namespace,
      createdAt: template.createdAt,
      updatedAt: template.updatedAt,
    };
  }
}
