import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Request,
  UseGuards,
} from '@nestjs/common';
import { NotificationsService } from './notifications.service';
import {
  CreateNotificationDto,
  NotificationFilterDto,
} from './dto/notification.dto';
import { JwtAuthGuard, JwtUserAuthGuard } from 'src/auth/jwt-auth.guard';
import { RolesGuard } from 'src/common/roles.guard';
import { Roles } from 'src/common/roles.decorator';
import { Role } from 'src/common/roles.enum';

@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  create(@Body() createDto: CreateNotificationDto, @Request() req: any) {
    return this.notificationsService.create(createDto, req.user._id);
  }

  @Get('my')
  @UseGuards(JwtUserAuthGuard)
  getMy(@Request() req: any, @Query() filters: NotificationFilterDto) {
    return this.notificationsService.getMyNotifications(
      req.user._id,
      'User',
      filters,
    );
  }

  @Get('admin/my')
  @UseGuards(JwtAuthGuard)
  getAdminMy(@Request() req: any, @Query() filters: NotificationFilterDto) {
    return this.notificationsService.getMyNotifications(
      req.user._id,
      'Admin',
      filters,
    );
  }

  @Get('my/unread-count')
  @UseGuards(JwtUserAuthGuard)
  getMyUnreadCount(@Request() req: any) {
    return this.notificationsService.getUnreadCount(req.user._id, 'User');
  }

  @Get('admin/my/unread-count')
  @UseGuards(JwtAuthGuard)
  getAdminUnreadCount(@Request() req: any) {
    return this.notificationsService.getUnreadCount(req.user._id, 'Admin');
  }

  @Patch('my/:id/read')
  @UseGuards(JwtUserAuthGuard)
  markMyAsRead(@Param('id') id: string, @Request() req: any) {
    return this.notificationsService.markAsRead(id, req.user._id, 'User');
  }

  @Patch('admin/my/:id/read')
  @UseGuards(JwtAuthGuard)
  markAdminAsRead(@Param('id') id: string, @Request() req: any) {
    return this.notificationsService.markAsRead(id, req.user._id, 'Admin');
  }

  @Patch('my/read-all')
  @UseGuards(JwtUserAuthGuard)
  markMyAllAsRead(@Request() req: any) {
    return this.notificationsService.markAllAsRead(req.user._id, 'User');
  }

  @Patch('admin/my/read-all')
  @UseGuards(JwtAuthGuard)
  markAdminAllAsRead(@Request() req: any) {
    return this.notificationsService.markAllAsRead(req.user._id, 'Admin');
  }
}
