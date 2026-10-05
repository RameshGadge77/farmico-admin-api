import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';
import { WhatsAppTemplateStatus } from '../constants/meta.constants';

export type WhatsAppTemplateDocument = WhatsAppTemplate & Document;

@Schema({ timestamps: true, collection: 'whatsapp_templates' })
export class WhatsAppTemplate {
  @Prop({ type: Types.ObjectId, ref: 'WhatsAppBusinessAccount' })
  wabaRef?: Types.ObjectId;

  @Prop({ type: String, required: true, index: true })
  wabaId: string;

  @Prop({ type: String, required: true })
  templateId: string;

  @Prop({ type: String, required: true })
  name: string;

  @Prop({ type: String, required: true })
  language: string;

  @Prop({ type: String })
  category?: string;

  @Prop({
    type: String,
    enum: Object.values(WhatsAppTemplateStatus),
    default: WhatsAppTemplateStatus.UNKNOWN,
  })
  status: WhatsAppTemplateStatus;

  @Prop({ type: [Object], default: [] })
  components: Record<string, unknown>[];

  @Prop({ type: String })
  namespace?: string;
}

export const WhatsAppTemplateSchema =
  SchemaFactory.createForClass(WhatsAppTemplate);

WhatsAppTemplateSchema.index({ wabaId: 1, name: 1, language: 1 }, { unique: true });
WhatsAppTemplateSchema.index({ templateId: 1 });
