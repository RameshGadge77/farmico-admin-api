import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { NotificationsService } from './notifications.service';
import { NotificationsController } from './notifications.controller';
import {
  Notification,
  NotificationSchema,
} from './schemas/notification.schema';
import { UserDevice, UserDeviceSchema } from './schemas/user-device.schema';
import { DevicesController } from './devices.controller';
import { DeviceTokensService } from './device-tokens.service';
import { NotificationQueueService } from './notification-queue.service';
import { ExpoPushService } from './expo-push.service';
import { NotificationWorkerService } from './notification-worker.service';
import { User, UserSchema } from '../users/user.schema';
import { Admin, AdminSchema } from '../auth/admin.schema';
import { NotificationDeliveryService } from './notification-delivery.service';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Notification.name, schema: NotificationSchema },
      { name: UserDevice.name, schema: UserDeviceSchema },
      { name: User.name, schema: UserSchema },
      { name: Admin.name, schema: AdminSchema },
    ]),
  ],
  controllers: [NotificationsController, DevicesController],
  providers: [
    NotificationsService,
    DeviceTokensService,
    NotificationQueueService,
    ExpoPushService,
    NotificationWorkerService,
    NotificationDeliveryService,
  ],
  exports: [NotificationsService, DeviceTokensService],
})
export class NotificationsModule {}
