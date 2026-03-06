import {
  Controller,
  Get,
  Post,
  Body,
  UseGuards,
  UseInterceptors,
  UploadedFiles,
  BadRequestException,
  Request,
} from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import { SupportService } from './support.service';
import { CreateSupportTicketDto } from './dto/create-support-ticket.dto';
import { JwtUserAuthGuard } from '../auth/jwt-auth.guard';

const MAX_IMAGE_SIZE = 2 * 1024 * 1024; // 2MB
const MAX_IMAGES = 4;

@Controller('support')
export class SupportController {
  constructor(private readonly supportService: SupportService) {}

  @Get('contact')
  getContactInfo() {
    return this.supportService.getContactInfo();
  }

  @Post()
  @UseGuards(JwtUserAuthGuard)
  @UseInterceptors(
    FileFieldsInterceptor([{ name: 'images', maxCount: MAX_IMAGES }], {
      fileFilter: (_req, file, callback) => {
        const allowedTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
        if (!allowedTypes.includes(file.mimetype)) {
          return callback(
            new BadRequestException(
              'Only JPEG, PNG, WebP, or GIF images are allowed.',
            ),
            false,
          );
        }
        callback(null, true);
      },
      limits: {
        fileSize: MAX_IMAGE_SIZE,
      },
    }),
  )
  async submitQuery(
    @Body() dto: CreateSupportTicketDto,
    @UploadedFiles() files: { images?: Express.Multer.File[] },
    @Request() req: { user: { _id: string } },
  ) {
    if (files?.images && files.images.length > MAX_IMAGES) {
      throw new BadRequestException(`Maximum ${MAX_IMAGES} images allowed.`);
    }
    return this.supportService.createTicket(
      req.user._id as any,
      dto.query,
      files?.images,
    );
  }

  @Get('my-tickets')
  @UseGuards(JwtUserAuthGuard)
  getMyTickets(@Request() req: { user: { _id: string } }) {
    return this.supportService.getMyTickets(req.user._id as any);
  }
}
