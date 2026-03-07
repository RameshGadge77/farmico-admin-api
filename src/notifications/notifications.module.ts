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

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Notification.name, schema: NotificationSchema },
      { name: UserDevice.name, schema: UserDeviceSchema },
    ]),
  ],
  controllers: [NotificationsController, DevicesController],
  providers: [
    NotificationsService,
    DeviceTokensService,
    NotificationQueueService,
    ExpoPushService,
    NotificationWorkerService,
  ],
  exports: [NotificationsService, DeviceTokensService],
})
export class NotificationsModule {}
