import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../../../auth/jwt-auth.guard';
import { Roles } from '../../../common/roles.decorator';
import { Role } from '../../../common/roles.enum';
import { RolesGuard } from '../../../common/roles.guard';
import {
  ConnectWhatsAppDto,
  SendWhatsAppTemplateMessageDto,
  SendWhatsAppTextMessageDto,
} from '../dto/whatsapp.dto';
import { MetaOAuthService } from '../services/meta-oauth.service';
import { WhatsAppService } from '../services/whatsapp.service';
import { WhatsAppTemplateService } from '../services/whatsapp-template.service';

@Controller('integrations/whatsapp')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN, Role.SUPER_ADMIN)
export class WhatsAppController {
  constructor(
    private readonly whatsappService: WhatsAppService,
    private readonly oauthService: MetaOAuthService,
    private readonly templateService: WhatsAppTemplateService,
  ) {}

  private ownerFromReq(req: any) {
    return {
      ownerId: String(req.user?._id || req.user?.id || req.user?.sub),
      ownerModel: 'Admin' as const,
    };
  }

  @Get('status')
  getStatus(@Req() req: any) {
    return this.whatsappService.getStatus(this.ownerFromReq(req));
  }

  @Post('connect')
  async connect(@Body() body: ConnectWhatsAppDto, @Req() req: any) {
    const owner = this.ownerFromReq(req);

    if (body.useEnvToken) {
      return this.oauthService.connectFromConfiguredToken(owner);
    }

    if (body.mockConnect || (!body.code && this.oauthService.isMockMode())) {
      return this.oauthService.mockConnect(owner);
    }

    if (!body.code) {
      return this.oauthService.buildConnectUrl(owner);
    }

    return this.oauthService.persistConnectionFromCode(body.code, owner);
  }

  @Post('disconnect')
  disconnect(@Req() req: any) {
    return this.oauthService.disconnect(this.ownerFromReq(req));
  }

  @Get('business-accounts')
  listBusinessAccounts(@Req() req: any) {
    return this.whatsappService.listBusinessAccounts(this.ownerFromReq(req));
  }

  @Get('phone-numbers')
  listPhoneNumbers(@Req() req: any) {
    return this.whatsappService.listPhoneNumbers(this.ownerFromReq(req));
  }

  @Get('templates')
  async listTemplates(
    @Req() req: any,
    @Query('sync') sync?: string,
    @Query('wabaId') wabaId?: string,
  ) {
    if (sync === 'true' || sync === '1') {
      return this.templateService.syncTemplates(this.ownerFromReq(req));
    }
    return this.templateService.listStoredTemplates(wabaId);
  }

  @Post('templates/sync')
  syncTemplates(@Req() req: any) {
    return this.templateService.syncTemplates(this.ownerFromReq(req));
  }

  @Post('messages')
  sendText(@Body() body: SendWhatsAppTextMessageDto, @Req() req: any) {
    return this.whatsappService.sendTextMessage({
      ...body,
      owner: this.ownerFromReq(req),
    });
  }

  @Post('messages/template')
  sendTemplate(
    @Body() body: SendWhatsAppTemplateMessageDto,
    @Req() req: any,
  ) {
    return this.whatsappService.sendTemplateMessage({
      ...body,
      owner: this.ownerFromReq(req),
    });
  }

  @Get('conversations')
  listConversations(@Query('limit') limit?: string) {
    return this.whatsappService.listConversations(
      limit ? Number(limit) : 50,
    );
  }

  @Get('conversations/:id/messages')
  listMessages(@Param('id') id: string, @Query('limit') limit?: string) {
    return this.whatsappService.listMessages(
      id,
      limit ? Number(limit) : 100,
    );
  }
}
