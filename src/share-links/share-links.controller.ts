import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { ShareLinksService } from './share-links.service';
import { CreateShareLinkDto } from './dto/create-share-link.dto';

@Controller('share-links')
export class ShareLinksController {
  constructor(private readonly shareLinksService: ShareLinksService) {}

  @Post()
  createShareLink(@Body() dto: CreateShareLinkDto) {
    return this.shareLinksService.createShareLink(dto);
  }

  @Get(':code')
  resolveShareLink(@Param('code') code: string) {
    return this.shareLinksService.resolveShareLink(code);
  }
}
