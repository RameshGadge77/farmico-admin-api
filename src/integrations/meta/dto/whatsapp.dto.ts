import {
  IsArray,
  IsBoolean,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { Transform } from 'class-transformer';

export class SendWhatsAppTextMessageDto {
  @IsString()
  @IsNotEmpty()
  @MinLength(8)
  @MaxLength(20)
  to: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(4096)
  text: string;

  @IsOptional()
  @IsString()
  phoneNumberId?: string;
}

export class SendWhatsAppTemplateMessageDto {
  @IsString()
  @IsNotEmpty()
  to: string;

  @IsString()
  @IsNotEmpty()
  templateName: string;

  @IsString()
  @IsNotEmpty()
  languageCode: string;

  @IsOptional()
  @IsString()
  phoneNumberId?: string;

  @IsOptional()
  @IsArray()
  components?: Record<string, unknown>[];
}

export class ConnectWhatsAppDto {
  @IsOptional()
  @IsString()
  code?: string;

  /** Mock-only: skip OAuth and seed a simulated connection. */
  @IsOptional()
  @IsBoolean()
  @Transform(({ value }) => value === true || value === 'true' || value === 1)
  mockConnect?: boolean;

  /**
   * Real mode: persist WHATSAPP_ACCESS_TOKEN / META_ACCESS_TOKEN from env,
   * sync WABA + phone numbers from Meta Graph, and mark connection active.
   */
  @IsOptional()
  @IsBoolean()
  @Transform(({ value }) => value === true || value === 'true' || value === 1)
  useEnvToken?: boolean;
}

export class SimulateIncomingWebhookDto {
  @IsOptional()
  @IsString()
  from?: string;

  @IsOptional()
  @IsString()
  text?: string;

  @IsOptional()
  @IsString()
  phoneNumberId?: string;

  @IsOptional()
  @IsString()
  customerName?: string;

  /** If set, emit a status update for an existing outbound wamid instead. */
  @IsOptional()
  @IsString()
  statusWamid?: string;

  @IsOptional()
  @IsString()
  status?: string;
}

export class MetaOAuthCallbackQueryDto {
  @IsOptional()
  @IsString()
  code?: string;

  @IsOptional()
  @IsString()
  state?: string;

  @IsOptional()
  @IsString()
  error?: string;

  @IsOptional()
  @IsString()
  error_reason?: string;

  @IsOptional()
  @IsString()
  error_description?: string;
}
