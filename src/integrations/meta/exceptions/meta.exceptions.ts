import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  HttpException,
  HttpStatus,
  NotFoundException,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';

export class MetaConnectionMissingException extends NotFoundException {
  constructor(message = 'Meta connection is missing') {
    super({ code: 'META_CONNECTION_MISSING', message });
  }
}

export class WhatsAppBusinessAccountMissingException extends NotFoundException {
  constructor(message = 'WhatsApp Business Account is missing') {
    super({ code: 'WABA_MISSING', message });
  }
}

export class WhatsAppPhoneNumberMissingException extends NotFoundException {
  constructor(message = 'WhatsApp phone number is missing') {
    super({ code: 'PHONE_NUMBER_MISSING', message });
  }
}

export class MetaInvalidCredentialsException extends UnauthorizedException {
  constructor(message = 'Invalid Meta credentials') {
    super({ code: 'META_INVALID_CREDENTIALS', message });
  }
}

export class MetaTokenExpiredException extends GoneException {
  constructor(message = 'Meta access token has expired') {
    super({ code: 'META_TOKEN_EXPIRED', message });
  }
}

export class MetaApiFailureException extends BadGatewayException {
  constructor(message = 'Meta API request failed', details?: unknown) {
    super({ code: 'META_API_FAILURE', message, details });
  }
}

export class MetaWebhookValidationException extends ForbiddenException {
  constructor(message = 'Meta webhook validation failed') {
    super({ code: 'META_WEBHOOK_VALIDATION_FAILED', message });
  }
}

export class InvalidWhatsAppMessageException extends BadRequestException {
  constructor(message = 'Invalid WhatsApp message payload') {
    super({ code: 'INVALID_WHATSAPP_MESSAGE', message });
  }
}

export class UnsupportedWhatsAppMessageTypeException extends UnprocessableEntityException {
  constructor(message = 'Unsupported WhatsApp message type') {
    super({ code: 'UNSUPPORTED_MESSAGE_TYPE', message });
  }
}

export class MetaRateLimitException extends HttpException {
  constructor(message = 'Meta API rate limit exceeded') {
    super({ code: 'META_RATE_LIMIT', message }, HttpStatus.TOO_MANY_REQUESTS);
  }
}

export class DuplicateWebhookException extends ConflictException {
  constructor(message = 'Duplicate webhook event ignored') {
    super({ code: 'DUPLICATE_WEBHOOK', message });
  }
}

export class WhatsAppTemplateNotFoundException extends NotFoundException {
  constructor(message = 'WhatsApp template not found') {
    super({ code: 'TEMPLATE_NOT_FOUND', message });
  }
}
