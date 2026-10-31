import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  META_WHATSAPP_PROVIDER,
  WhatsAppConversationStatus,
  WhatsAppEntityStatus,
  WhatsAppMessageDirection,
  WhatsAppMessageStatus,
  WhatsAppMessageType,
} from '../constants/meta.constants';
import {
  InvalidWhatsAppMessageException,
  MetaConnectionMissingException,
  WhatsAppPhoneNumberMissingException,
} from '../exceptions/meta.exceptions';
import { MetaWhatsAppProvider } from '../interfaces/meta-whatsapp.provider';
import {
  WhatsAppConversation,
  WhatsAppConversationDocument,
} from '../schemas/whatsapp-conversation.schema';
import {
  WhatsAppMessage,
  WhatsAppMessageDocument,
} from '../schemas/whatsapp-message.schema';
import {
  WhatsAppPhoneNumber,
  WhatsAppPhoneNumberDocument,
} from '../schemas/whatsapp-phone-number.schema';
import {
  resolveConfiguredPhoneNumberId,
  resolveConfiguredWabaId,
} from '../utils/meta-config.util';
import { MetaOAuthService } from './meta-oauth.service';

@Injectable()
export class WhatsAppService {
  private readonly logger = new Logger(WhatsAppService.name);

  constructor(
    @Inject(META_WHATSAPP_PROVIDER)
    private readonly provider: MetaWhatsAppProvider,
    private readonly oauthService: MetaOAuthService,
    private readonly configService: ConfigService,
    @InjectModel(WhatsAppPhoneNumber.name)
    private readonly phoneModel: Model<WhatsAppPhoneNumberDocument>,
    @InjectModel(WhatsAppConversation.name)
    private readonly conversationModel: Model<WhatsAppConversationDocument>,
    @InjectModel(WhatsAppMessage.name)
    private readonly messageModel: Model<WhatsAppMessageDocument>,
  ) {}

  async getStatus(owner?: { ownerId: string; ownerModel: 'User' | 'Admin' }) {
    return this.oauthService.getStatus(owner);
  }

  async listBusinessAccounts(owner?: {
    ownerId: string;
    ownerModel: 'User' | 'Admin';
  }) {
    const status = await this.oauthService.getStatus(owner);
    return status.businessAccounts;
  }

  async listPhoneNumbers(owner?: {
    ownerId: string;
    ownerModel: 'User' | 'Admin';
  }) {
    const status = await this.oauthService.getStatus(owner);
    return status.phoneNumbers;
  }

  async sendTextMessage(input: {
    to: string;
    text: string;
    phoneNumberId?: string;
    owner?: { ownerId: string; ownerModel: 'User' | 'Admin' };
  }) {
    if (!input.to?.trim() || !input.text?.trim()) {
      throw new InvalidWhatsAppMessageException('to and text are required');
    }

    const connection = await this.oauthService.getActiveConnection(input.owner);
    if (!connection) {
      throw new MetaConnectionMissingException();
    }

    const phone = await this.resolvePhoneNumber(input.phoneNumberId);
    const accessToken = await this.oauthService.resolveAccessToken(connection);

    const result = await this.provider.sendTextMessage({
      accessToken,
      phoneNumberId: phone.phoneNumberId,
      to: input.to,
      text: input.text,
    });

    const conversation = await this.findOrCreateConversation({
      phoneNumberId: phone.phoneNumberId,
      customerPhoneNumber: this.normalizePhone(input.to),
    });

    const message = await this.messageModel.create({
      conversationId: conversation._id,
      wamid: result.wamid,
      direction: WhatsAppMessageDirection.OUTBOUND,
      messageType: WhatsAppMessageType.TEXT,
      text: input.text,
      status: result.status || WhatsAppMessageStatus.SENT,
      timestamp: new Date(),
      phoneNumberId: phone.phoneNumberId,
      customerPhoneNumber: this.normalizePhone(input.to),
    });

    conversation.lastMessageAt = message.timestamp;
    conversation.lastMessagePreview = input.text.slice(0, 120);
    conversation.status = WhatsAppConversationStatus.OPEN;
    await conversation.save();

    this.logger.log(
      `WhatsApp outbound text saved wamid=${message.wamid} mock=${this.provider.isMock()}`,
    );

    return this.toSafeMessage(message);
  }

  async sendTemplateMessage(input: {
    to: string;
    templateName: string;
    languageCode: string;
    phoneNumberId?: string;
    components?: Record<string, unknown>[];
    owner?: { ownerId: string; ownerModel: 'User' | 'Admin' };
  }) {
    const connection = await this.oauthService.getActiveConnection(input.owner);
    if (!connection) {
      throw new MetaConnectionMissingException();
    }

    const phone = await this.resolvePhoneNumber(input.phoneNumberId);
    const accessToken = await this.oauthService.resolveAccessToken(connection);

    const result = await this.provider.sendTemplateMessage({
      accessToken,
      phoneNumberId: phone.phoneNumberId,
      to: input.to,
      templateName: input.templateName,
      languageCode: input.languageCode,
      components: input.components,
    });

    const conversation = await this.findOrCreateConversation({
      phoneNumberId: phone.phoneNumberId,
      customerPhoneNumber: this.normalizePhone(input.to),
    });

    const message = await this.messageModel.create({
      conversationId: conversation._id,
      wamid: result.wamid,
      direction: WhatsAppMessageDirection.OUTBOUND,
      messageType: WhatsAppMessageType.TEMPLATE,
      text: `template:${input.templateName}`,
      status: result.status || WhatsAppMessageStatus.SENT,
      timestamp: new Date(),
      phoneNumberId: phone.phoneNumberId,
      customerPhoneNumber: this.normalizePhone(input.to),
    });

    conversation.lastMessageAt = message.timestamp;
    conversation.lastMessagePreview = `Template: ${input.templateName}`;
    await conversation.save();

    return this.toSafeMessage(message);
  }

  async listConversations(limit = 50) {
    const conversations = await this.conversationModel
      .find()
      .sort({ lastMessageAt: -1 })
      .limit(Math.min(limit, 100))
      .lean();

    return conversations.map((c) => ({
      id: c._id.toString(),
      phoneNumberId: c.phoneNumberId,
      customerPhoneNumber: c.customerPhoneNumber,
      customerName: c.customerName,
      status: c.status,
      lastMessageAt: c.lastMessageAt,
      lastMessagePreview: c.lastMessagePreview,
    }));
  }

  async listMessages(conversationId: string, limit = 100) {
    if (!Types.ObjectId.isValid(conversationId)) {
      throw new InvalidWhatsAppMessageException('Invalid conversation id');
    }

    const messages = await this.messageModel
      .find({ conversationId: new Types.ObjectId(conversationId) })
      .sort({ timestamp: 1 })
      .limit(Math.min(limit, 200))
      .lean();

    return messages.map((m) => this.toSafeMessage(m));
  }

  async findOrCreateConversation(input: {
    phoneNumberId: string;
    customerPhoneNumber: string;
    customerName?: string;
  }) {
    const customerPhoneNumber = this.normalizePhone(input.customerPhoneNumber);
    let conversation = await this.conversationModel.findOne({
      phoneNumberId: input.phoneNumberId,
      customerPhoneNumber,
    });

    if (!conversation) {
      conversation = await this.conversationModel.create({
        phoneNumberId: input.phoneNumberId,
        customerPhoneNumber,
        customerName: input.customerName,
        status: WhatsAppConversationStatus.OPEN,
      });
    } else if (input.customerName && !conversation.customerName) {
      conversation.customerName = input.customerName;
      await conversation.save();
    }

    return conversation;
  }

  private async resolvePhoneNumber(phoneNumberId?: string) {
    const configuredPhoneNumberId = resolveConfiguredPhoneNumberId(
      this.configService,
    );
    const targetId = phoneNumberId || configuredPhoneNumberId;

    let phone = targetId
      ? await this.phoneModel.findOne({ phoneNumberId: targetId })
      : (await this.phoneModel.findOne({ isDefault: true })) ||
        (await this.phoneModel.findOne().sort({ createdAt: 1 }));

    if (!phone && configuredPhoneNumberId) {
      phone = await this.phoneModel.findOneAndUpdate(
        { phoneNumberId: configuredPhoneNumberId },
        {
          $set: {
            wabaId: resolveConfiguredWabaId(this.configService) || 'env',
            displayPhoneNumber: configuredPhoneNumberId,
            verifiedName: 'Configured phone',
            status: WhatsAppEntityStatus.ACTIVE,
            isDefault: true,
          },
        },
        { upsert: true, new: true },
      );
    }

    if (!phone) {
      throw new WhatsAppPhoneNumberMissingException(
        'No WhatsApp phone number found. Set WHATSAPP_PHONE_NUMBER_ID or connect Meta first.',
      );
    }
    return phone;
  }

  normalizePhone(value: string) {
    return String(value || '').replace(/[^\d+]/g, '');
  }

  toSafeMessage(message: any) {
    return {
      id: message._id?.toString?.() || message.id,
      conversationId: message.conversationId?.toString?.(),
      wamid: message.wamid,
      direction: message.direction,
      messageType: message.messageType,
      text: message.text,
      media: message.media,
      status: message.status,
      timestamp: message.timestamp,
      phoneNumberId: message.phoneNumberId,
      customerPhoneNumber: message.customerPhoneNumber,
      errorCode: message.errorCode,
      errorMessage: message.errorMessage,
      createdAt: message.createdAt,
      updatedAt: message.updatedAt,
    };
  }
}
