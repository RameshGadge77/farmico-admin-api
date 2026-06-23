import { NotificationType } from './schemas/notification.schema';

export type NotificationChannel = 'in_app' | 'push' | 'email' | 'sms';

export interface PushNotificationContent {
  title?: string;
  body?: string;
  data?: Record<string, any>;
}

export interface PublishNotificationInput {
  recipientId: string;
  recipientModel: 'User' | 'Admin';
  title: string;
  message: string;
  type?: NotificationType;
  metadata?: Record<string, any>;
  channels?: NotificationChannel[];
  push?: PushNotificationContent;
}

export interface PushNotificationJob {
  notificationId: string;
  recipientId: string;
  recipientModel: 'User' | 'Admin';
  title: string;
  body: string;
  data?: Record<string, any>;
  attemptsMade?: number;
}

export interface NotificationDeliveryJob {
  notificationId: string;
  recipientId: string;
  recipientModel: 'User' | 'Admin';
  title: string;
  message: string;
  sendEmail: boolean;
  sendSms: boolean;
  attemptsMade?: number;
}

export type NotificationQueueJob =
  | { kind: 'push'; job: PushNotificationJob }
  | { kind: 'delivery'; job: NotificationDeliveryJob };
