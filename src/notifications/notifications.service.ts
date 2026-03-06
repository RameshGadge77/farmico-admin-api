import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  Notification,
  NotificationType,
} from './schemas/notification.schema';
import {
  CreateNotificationDto,
  NotificationFilterDto,
} from './dto/notification.dto';

@Injectable()
export class NotificationsService {
  constructor(
    @InjectModel(Notification.name)
    private notificationModel: Model<Notification>,
  ) {}

  async create(createDto: CreateNotificationDto, adminId: string) {
    const notification = await this.notificationModel.create(
      this.buildNotificationPayload(createDto, adminId),
    );

    return {
      success: true,
      message: 'Notification created successfully',
      data: notification,
    };
  }

  async createSystem(createDto: CreateNotificationDto) {
    const notification = await this.notificationModel.create(
      this.buildNotificationPayload(createDto),
    );

    return {
      success: true,
      message: 'Notification created successfully',
      data: notification,
    };
  }

  async getMyNotifications(
    userId: string,
    userModel: 'User' | 'Admin',
    filters: NotificationFilterDto,
  ) {
    const { page = 1, limit = 10, isRead, type } = filters;
    const query: any = {
      recipientId: new Types.ObjectId(userId),
      recipientModel: userModel,
    };

    if (typeof isRead === 'boolean') query.isRead = isRead;
    if (type) query.type = type;

    const skip = (page - 1) * limit;

    const [notifications, total] = await Promise.all([
      this.notificationModel
        .find(query)
        .populate('createdBy', 'name email')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      this.notificationModel.countDocuments(query),
    ]);

    return {
      success: true,
      data: notifications,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async markAsRead(
    notificationId: string,
    userId: string,
    userModel: 'User' | 'Admin',
  ) {
    const updated = await this.notificationModel.findOneAndUpdate(
      {
        _id: new Types.ObjectId(notificationId),
        recipientId: new Types.ObjectId(userId),
        recipientModel: userModel,
      },
      {
        $set: {
          isRead: true,
          readAt: new Date(),
        },
      },
      { new: true },
    );

    if (!updated) {
      throw new NotFoundException('Notification not found');
    }

    return {
      success: true,
      message: 'Notification marked as read',
      data: updated,
    };
  }

  async markAllAsRead(userId: string, userModel: 'User' | 'Admin') {
    const result = await this.notificationModel.updateMany(
      {
        recipientId: new Types.ObjectId(userId),
        recipientModel: userModel,
        isRead: false,
      },
      {
        $set: {
          isRead: true,
          readAt: new Date(),
        },
      },
    );

    return {
      success: true,
      message: 'All notifications marked as read',
      updatedCount: result.modifiedCount,
    };
  }

  async getUnreadCount(userId: string, userModel: 'User' | 'Admin') {
    const count = await this.notificationModel.countDocuments({
      recipientId: new Types.ObjectId(userId),
      recipientModel: userModel,
      isRead: false,
    });

    return {
      success: true,
      unreadCount: count,
    };
  }

  private buildNotificationPayload(
    createDto: CreateNotificationDto,
    adminId?: string,
  ) {
    const payload: any = {
      recipientId: new Types.ObjectId(createDto.recipientId),
      recipientModel: createDto.recipientModel,
      title: createDto.title,
      message: createDto.message,
      type: createDto.type || NotificationType.INFO,
      metadata: createDto.metadata,
    };

    if (adminId) {
      payload.createdBy = new Types.ObjectId(adminId);
    }

    return payload;
  }
}
