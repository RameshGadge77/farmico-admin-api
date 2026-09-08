import {
  Controller,
  Get,
  Post,
  Patch,
  Body,
  Param,
  Query,
  UseGuards,
  UseInterceptors,
  UploadedFiles,
  BadRequestException,
  Request,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { SupportService } from './support.service';
import { ListSupportTicketsDto } from './dto/list-support-tickets.dto';
import { UpdateSupportTicketDto } from './dto/update-support-ticket.dto';
import { JwtUserAuthGuard, JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../common/roles.decorator';
import { Role } from '../common/roles.enum';
import { RolesGuard } from '../common/roles.guard';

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
    FilesInterceptor('images', MAX_IMAGES, {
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
    @Request() req: { user: { _id: string } },
    @Body('query') query: string,
    @UploadedFiles() images: Express.Multer.File[],
  ) {
    const trimmed = String(query ?? '').trim();
    if (!trimmed) {
      throw new BadRequestException('Query is required');
    }
    if (trimmed.length > 2000) {
      throw new BadRequestException('Query must not exceed 2000 characters');
    }
    if (images?.length > MAX_IMAGES) {
      throw new BadRequestException(`Maximum ${MAX_IMAGES} images allowed.`);
    }
    return this.supportService.createTicket(
      req.user._id as any,
      trimmed,
      images ?? [],
    );
  }

  @Get('my-tickets')
  @UseGuards(JwtUserAuthGuard)
  getMyTickets(@Request() req: { user: { _id: string } }) {
    return this.supportService.getMyTickets(req.user._id as any);
  }

  @Get('admin/tickets')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  listTicketsForAdmin(@Query() query: ListSupportTicketsDto) {
    return this.supportService.listTicketsForAdmin(query);
  }

  @Patch('admin/tickets/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  updateTicketStatus(
    @Param('id') id: string,
    @Body() payload: UpdateSupportTicketDto,
  ) {
    return this.supportService.updateTicketStatusForAdmin(id, payload);
  }
}
