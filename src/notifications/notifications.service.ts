import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Notification, NotificationType } from './schemas/notification.schema';
import {
  CreateNotificationDto,
  NotificationFilterDto,
} from './dto/notification.dto';
import {
  PublishNotificationInput,
  PushNotificationJob,
} from './notifications.types';
import { NotificationQueueService } from './notification-queue.service';
import { NotificationDeliveryService } from './notification-delivery.service';

@Injectable()
export class NotificationsService {
  constructor(
    @InjectModel(Notification.name)
    private notificationModel: Model<Notification>,
    private readonly notificationQueueService: NotificationQueueService,
    private readonly notificationDeliveryService: NotificationDeliveryService,
  ) {}

  async create(createDto: CreateNotificationDto, adminId: string) {
    const notification = await this.notificationModel.create({
      ...this.buildNotificationPayload(createDto),
      createdBy: new Types.ObjectId(adminId),
    });

    return {
      success: true,
      message: 'Notification created successfully',
      data: notification,
    };
  }

  async createSystem(createDto: CreateNotificationDto) {
    const result = await this.publish({
      ...createDto,
      channels: ['in_app'],
    });

    return {
      success: true,
      message: 'Notification created successfully',
      data: result.notification,
    };
  }

  async createSystemSafe(createDto: CreateNotificationDto) {
    try {
      return await this.createSystem(createDto);
    } catch (error) {
      console.error('Failed to create system notification:', error?.message);
      return null;
    }
  }

  async createBulkSystemSafe(createDtos: CreateNotificationDto[]) {
    return Promise.all(
      createDtos.map((createDto) => this.createSystemSafe(createDto)),
    );
  }

  async publish(input: PublishNotificationInput) {
    const channels = input.channels?.length ? input.channels : ['in_app'];
    const notification = await this.notificationModel.create(
      this.buildNotificationPayload(input),
    );

    const notificationTitle = this.resolveNotificationTitle(input);

    if (channels.includes('push')) {
      const pushJob: PushNotificationJob = {
        notificationId: notification._id.toString(),
        recipientId: input.recipientId,
        recipientModel: input.recipientModel,
        title: notificationTitle,
        body: input.push?.body || input.message,
        data: {
          notificationId: notification._id.toString(),
          type: input.type || NotificationType.INFO,
          ...input.metadata,
          ...input.push?.data,
        },
        attemptsMade: 0,
      };

      try {
        await this.notificationQueueService.enqueuePush(pushJob);
      } catch (error) {
        console.error('Failed to enqueue push notification:', error?.message);
      }
    }

    const shouldSendEmail =
      channels.includes('email') || channels.includes('push');
    const shouldSendSms = channels.includes('sms') || channels.includes('push');

    if (shouldSendEmail || shouldSendSms) {
      const deliveryInput = {
        recipientId: input.recipientId,
        recipientModel: input.recipientModel,
        title: notificationTitle,
        message: input.push?.body || input.message,
      };

      await Promise.all([
        shouldSendEmail
          ? this.notificationDeliveryService.sendEmailSafe(deliveryInput)
          : Promise.resolve(),
        shouldSendSms
          ? this.notificationDeliveryService.sendSmsSafe(deliveryInput)
          : Promise.resolve(),
      ]);
    }

    return {
      success: true,
      notification,
    };
  }

  async publishSafe(input: PublishNotificationInput) {
    try {
      return await this.publish(input);
    } catch (error) {
      console.error('Failed to publish notification:', error?.message);
      return null;
    }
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
    createDto: CreateNotificationDto | PublishNotificationInput,
  ) {
    return {
      recipientId: new Types.ObjectId(createDto.recipientId),
      recipientModel: createDto.recipientModel,
      title: createDto.title,
      message: createDto.message,
      type: createDto.type || NotificationType.INFO,
      metadata: createDto.metadata,
    };
  }

  private resolveNotificationTitle(input: PublishNotificationInput) {
    const event = this.normalizeNotificationEvent(
      input.push?.data?.event ?? input.metadata?.event,
    );
    const mappedTitle = this.getShortNotificationTitleForEvent(event);

    if (mappedTitle) {
      return mappedTitle;
    }

    return this.shortenNotificationTitle(input.push?.title || input.title);
  }

  private normalizeNotificationEvent(value: unknown) {
    if (typeof value !== 'string') return undefined;

    const normalized = value.trim().toLowerCase();
    return normalized || undefined;
  }

  private getShortNotificationTitleForEvent(event?: string) {
    if (!event) return undefined;

    const titles: Record<string, string> = {
      order_placed: 'Order placed',
      order_matched: 'Order matched',
      price_dropped: 'Price alert',
      inventory_added: 'Inventory added',
      broker_order_assigned: 'Broker request',
      broker_order_accepted: 'Broker accepted',
      broker_order_rejected: 'Broker rejected',
      broker_order_expired: 'Broker invite expired',
      broker_deal_invited: 'Broker invite',
      broker_deal_removed: 'Broker removed',
      broker_deal_accepted: 'Broker accepted',
      broker_deal_rejected: 'Broker rejected',
      broker_deal_expired: 'Broker invite expired',
      broker_commission_paid: 'Commission paid',
      broker_commission_review: 'Commission review',
      broker_commission_pending: 'Commission pending',
      broker_coordination_complete: 'Coordination done',
      broker_banned: 'Broker suspended',
      broker_unbanned: 'Broker restored',
      broker_profile_updated: 'Profile updated',
      broker_profile_complete: 'Profile complete',
      profile_pending_approval: 'Profile pending',
      profile_approved: 'Profile approved',
      profile_rejected: 'Profile rejected',
      deal_checkpoint_updated: 'Deal update',
      balance_topup_requested: 'Top-up requested',
      balance_topup_approved: 'Top-up approved',
      balance_topup_rejected: 'Top-up rejected',
      funds_added: 'Funds added',
      listing_stage1_submitted: 'Listing submitted',
      listing_stage1_approved: 'Listing approved',
      listing_stage1_rejected: 'Listing rejected',
      listing_stage2_approved: 'Listing live',
      listing_stage2_rejected: 'Listing rejected',
    };

    return titles[event];
  }

  private shortenNotificationTitle(title: string) {
    const cleanedTitle = title.trim() || 'Farmico update';
    const lowerTitle = cleanedTitle.toLowerCase();

    if (lowerTitle.includes('matched')) return 'Order matched';
    if (lowerTitle.includes('placed')) return 'Order placed';
    if (lowerTitle.includes('price')) return 'Price alert';
    if (lowerTitle.includes('inventory')) return 'Inventory added';
    if (lowerTitle.includes('broker') && lowerTitle.includes('accepted')) {
      return 'Broker accepted';
    }
    if (lowerTitle.includes('broker') && lowerTitle.includes('rejected')) {
      return 'Broker rejected';
    }
    if (lowerTitle.includes('commission') && lowerTitle.includes('paid')) {
      return 'Commission paid';
    }
    if (lowerTitle.includes('commission')) return 'Commission update';
    if (lowerTitle.includes('coordination')) return 'Coordination update';
    if (lowerTitle.includes('top-up') && lowerTitle.includes('requested')) {
      return 'Top-up requested';
    }
    if (lowerTitle.includes('top-up') && lowerTitle.includes('approved')) {
      return 'Top-up approved';
    }

    return cleanedTitle.length <= 28
      ? cleanedTitle
      : `${cleanedTitle.slice(0, 25).trimEnd()}...`;
  }
}
